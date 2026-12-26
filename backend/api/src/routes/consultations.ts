import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthPrincipal } from "../auth/types.js";
import type { AppDatabase } from "../database/app-database.js";
import { recordAuditEvent } from "../services/audit-service.js";
import { resolveHcpAccount } from "../services/identity-service.js";

interface Options { database: AppDatabase }
const Id = z.string().uuid();
const Intake = z.object({
  consultationMode: z.enum(["video", "chat"]),
  reasonForVisit: z.string().trim().min(5).max(1000),
  symptoms: z.array(z.string().trim().min(1).max(160)).min(1).max(20),
  symptomDuration: z.string().trim().max(120).optional(),
  severity: z.enum(["mild", "moderate", "severe", "unsure"]).default("unsure"),
  relevantContext: z.record(z.string(), z.unknown()).default({}),
  safetyScreening: z.record(z.string(), z.unknown()).default({}),
}).strict();
const Booking = z.object({
  professionalUserId: Id,
  consultationMode: z.enum(["video", "chat"]),
  reasonForVisit: z.string().trim().min(5).max(1000),
  intakeData: z.record(z.string(), z.unknown()).default({}),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  displayTimezone: z.string().trim().min(1).max(100),
}).strict().superRefine((v, c) => {
  if (Date.parse(v.endsAt) <= Date.parse(v.startsAt)) c.addIssue({code:"custom",path:["endsAt"],message:"End must follow start."});
  if (Date.parse(v.startsAt) <= Date.now()) c.addIssue({code:"custom",path:["startsAt"],message:"Appointments must be booked in the future."});
  try { new Intl.DateTimeFormat("en", {timeZone:v.displayTimezone}); }
  catch { c.addIssue({code:"custom",path:["displayTimezone"],message:"Use an IANA timezone."}); }
});
function auth(r: FastifyRequest): AuthPrincipal {
  if (!r.authPrincipal) throw new Error("Authenticated principal missing.");
  return r.authPrincipal;
}
function error(reply: any, status: number, code: string, message: string) {
  return reply.code(status).send({error:{code,message}});
}
async function accountFor(database: AppDatabase, p: AuthPrincipal, kind: "patient"|"doctor") {
  const account = await resolveHcpAccount(database,p);
  const sql = kind==="patient"
    ? "SELECT user_id FROM patient_profiles WHERE user_id=$1"
    : "SELECT user_id FROM professional_profiles WHERE user_id=$1 AND professional_type='general_doctor'";
  const profile = await database.query(sql,[account.id]);
  return profile.rows[0] ? account : null;
}
const routes: FastifyPluginAsync<Options> = async (app,{database}) => {
  app.post("/v1/consultation-requests",async(req,reply)=>{
    const body=Intake.safeParse(req.body??{});
    if(!body.success) return error(reply,400,"VALIDATION_FAILED","Check the consultation intake and try again.");
    const patient=await accountFor(database,auth(req),"patient");
    if(!patient) return error(reply,403,"PATIENT_PROFILE_REQUIRED","Complete patient onboarding before requesting a consultation.");
    const c=await database.connect();
    try {
      await c.query("BEGIN");
      const created=await c.query<{id:string}>(
        `INSERT INTO consultation_requests
        (patient_user_id,requested_professional_type,consultation_mode,reason_for_visit,symptoms,
         symptom_duration,severity,relevant_context,safety_screening,request_status,requested_at,
         intake_submitted_at,matching_started_at,expires_at)
        VALUES($1,'general_doctor',$2,$3,$4::jsonb,$5,$6,$7::jsonb,$8::jsonb,'queued',
          now(),now(),now(),now()+interval '10 minutes') RETURNING id`,
        [patient.id,body.data.consultationMode,body.data.reasonForVisit,JSON.stringify(body.data.symptoms),
         body.data.symptomDuration??null,body.data.severity,JSON.stringify(body.data.relevantContext),
         JSON.stringify(body.data.safetyScreening)]);
      const requestId=created.rows[0]!.id;
      const doctor=await c.query<{user_id:string}>(
        `SELECT pp.user_id FROM professional_profiles pp
         WHERE pp.professional_type='general_doctor' AND pp.practice_status='verified'
           AND pp.accepting_immediate_requests=true AND $1=ANY(pp.consultation_modes)
           AND (
             EXISTS(SELECT 1 FROM professional_availability pa WHERE pa.professional_user_id=pp.user_id
               AND pa.is_active AND pa.effective_from<=(now() AT TIME ZONE pa.timezone)::date
               AND (pa.effective_until IS NULL OR pa.effective_until>=(now() AT TIME ZONE pa.timezone)::date)
               AND pa.weekday=EXTRACT(DOW FROM (now() AT TIME ZONE pa.timezone))::int
               AND pa.starts_at<=(now() AT TIME ZONE pa.timezone)::time
               AND pa.ends_at>(now() AT TIME ZONE pa.timezone)::time)
             OR EXISTS(SELECT 1 FROM availability_exceptions ax WHERE ax.professional_user_id=pp.user_id
               AND ax.exception_type='extra_availability' AND now()>=ax.starts_at AND now()<ax.ends_at))
           AND NOT EXISTS(SELECT 1 FROM availability_exceptions ax WHERE ax.professional_user_id=pp.user_id
             AND ax.exception_type IN('leave','break','unavailable') AND now()>=ax.starts_at AND now()<ax.ends_at)
           AND (SELECT count(*) FROM consultation_sessions cs WHERE cs.professional_user_id=pp.user_id
             AND cs.session_status IN('created','waiting','active'))
             +(SELECT count(*) FROM consultation_requests cr WHERE cr.assigned_professional_user_id=pp.user_id
               AND cr.request_status='accepted' AND NOT EXISTS(SELECT 1 FROM consultation_sessions cs
                 WHERE cs.consultation_request_id=cr.id AND cs.session_status IN('created','waiting','active')))
             +(SELECT count(*) FROM consultation_offers co JOIN consultation_requests cr ON cr.id=co.request_id
               WHERE co.professional_user_id=pp.user_id AND co.offer_status='offered'
                 AND co.expires_at>now() AND cr.request_status='offered')
             < pp.max_concurrent_consultations
         ORDER BY pp.user_id LIMIT 1 FOR UPDATE OF pp SKIP LOCKED`,
        [body.data.consultationMode]);
      if(doctor.rows[0]) {
        await c.query("INSERT INTO consultation_offers(request_id,professional_user_id,expires_at) VALUES($1,$2,now()+interval '90 seconds')",
          [requestId,doctor.rows[0].user_id]);
        await c.query("UPDATE consultation_requests SET request_status='offered',assigned_professional_user_id=$2,updated_at=now() WHERE id=$1",
          [requestId,doctor.rows[0].user_id]);
      }
      await recordAuditEvent(c,{actorUserId:patient.id,subjectUserId:patient.id,eventType:"consultation_request.created",
        resourceType:"consultation_request",resourceId:requestId,metadata:{status:doctor.rows[0]?"offered":"queued"}});
      await c.query("COMMIT");
      return reply.code(201).send({request:{id:requestId,status:doctor.rows[0]?"offered":"queued"},
        message:doctor.rows[0]?"Your request has been sent to an available doctor.":"Your request is queued while we look for an available doctor.",
        emergencyGuidance:"If you may be experiencing a medical emergency, do not wait for an online consultation. Contact local emergency services or go to the nearest emergency department."});
    } catch(e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
  });

  app.get("/v1/consultation-requests/:requestId",async(req,reply)=>{
    const p=z.object({requestId:Id}).safeParse(req.params);
    if(!p.success) return error(reply,400,"VALIDATION_FAILED","A valid request identifier is required.");
    const patient=await accountFor(database,auth(req),"patient");
    if(!patient) return error(reply,403,"PATIENT_PROFILE_REQUIRED","Complete patient onboarding first.");
    const result=await database.query(
      "SELECT id,request_status AS status,consultation_mode,requested_at,accepted_at,expires_at FROM consultation_requests WHERE id=$1 AND patient_user_id=$2",
      [p.data.requestId,patient.id]);
    if(!result.rows[0]) return error(reply,404,"CONSULTATION_REQUEST_NOT_FOUND","The consultation request was not found.");
    return {request:result.rows[0]};
  });

  app.get("/v1/professional/requests",async(req,reply)=>{
    const doctor=await accountFor(database,auth(req),"doctor");
    if(!doctor) return error(reply,403,"PROFESSIONAL_PROFILE_REQUIRED","A general-doctor profile is required.");
    const result=await database.query(
      `SELECT co.id AS offer_id,co.request_id,co.offered_at,co.expires_at,cr.consultation_mode,
        cr.reason_for_visit,cr.symptoms,cr.symptom_duration,cr.severity,cr.relevant_context,cr.requested_at
       FROM consultation_offers co JOIN consultation_requests cr ON cr.id=co.request_id
       WHERE co.professional_user_id=$1 AND co.offer_status='offered' AND co.expires_at>now()
         AND cr.request_status='offered' ORDER BY co.offered_at LIMIT 50`,[doctor.id]);
    return {requests:result.rows};
  });

  app.post("/v1/professional/requests/:requestId/accept",async(req,reply)=>{
    const p=z.object({requestId:Id}).safeParse(req.params);
    if(!p.success) return error(reply,400,"VALIDATION_FAILED","A valid request identifier is required.");
    const doctor=await accountFor(database,auth(req),"doctor");
    if(!doctor) return error(reply,403,"PROFESSIONAL_PROFILE_REQUIRED","A general-doctor profile is required.");
    const c=await database.connect();
    try {
      await c.query("BEGIN");
      const offer=await c.query<{id:string;request_id:string;patient_user_id:string;consultation_mode:"video"|"chat"}>(
        `SELECT co.id,co.request_id,cr.patient_user_id,cr.consultation_mode FROM consultation_offers co
         JOIN consultation_requests cr ON cr.id=co.request_id
         WHERE co.request_id=$1 AND co.professional_user_id=$2 AND co.offer_status='offered'
           AND co.expires_at>now() AND cr.request_status='offered' FOR UPDATE OF co,cr`,
        [p.data.requestId,doctor.id]);
      const current=offer.rows[0];
      if(!current){await c.query("ROLLBACK");return error(reply,409,"REQUEST_OFFER_UNAVAILABLE","This request is no longer available to accept.");}
      const prof=await c.query<{practice_status:string;accepting_immediate_requests:boolean;max_concurrent_consultations:number}>(
        "SELECT practice_status,accepting_immediate_requests,max_concurrent_consultations FROM professional_profiles WHERE user_id=$1 FOR UPDATE",[doctor.id]);
      const profile=prof.rows[0];
      if(!profile||profile.practice_status!=="verified"||!profile.accepting_immediate_requests){
        await c.query("ROLLBACK");return error(reply,409,"PROFESSIONAL_UNAVAILABLE","You are not currently eligible to accept immediate consultations.");
      }
      const availability=await c.query<{available:boolean}>(
        `SELECT (EXISTS(SELECT 1 FROM professional_availability pa WHERE pa.professional_user_id=$1
          AND pa.is_active AND pa.effective_from<=(now() AT TIME ZONE pa.timezone)::date
          AND (pa.effective_until IS NULL OR pa.effective_until>=(now() AT TIME ZONE pa.timezone)::date)
          AND pa.weekday=EXTRACT(DOW FROM (now() AT TIME ZONE pa.timezone))::int
          AND pa.starts_at<=(now() AT TIME ZONE pa.timezone)::time AND pa.ends_at>(now() AT TIME ZONE pa.timezone)::time)
          OR EXISTS(SELECT 1 FROM availability_exceptions ax WHERE ax.professional_user_id=$1
            AND ax.exception_type='extra_availability' AND now()>=ax.starts_at AND now()<ax.ends_at))
          AND NOT EXISTS(SELECT 1 FROM availability_exceptions ax WHERE ax.professional_user_id=$1
            AND ax.exception_type IN('leave','break','unavailable') AND now()>=ax.starts_at AND now()<ax.ends_at) AS available`,[doctor.id]);
      const load=await c.query<{active_count:number}>(
        `SELECT (SELECT count(*) FROM consultation_sessions WHERE professional_user_id=$1 AND session_status IN('created','waiting','active'))
         +(SELECT count(*) FROM consultation_requests cr WHERE cr.assigned_professional_user_id=$1 AND cr.request_status='accepted'
           AND NOT EXISTS(SELECT 1 FROM consultation_sessions cs WHERE cs.consultation_request_id=cr.id AND cs.session_status IN('created','waiting','active'))) AS active_count`,[doctor.id]);
      if(!availability.rows[0]?.available||Number(load.rows[0]?.active_count??0)>=profile.max_concurrent_consultations){
        await c.query("ROLLBACK");return error(reply,409,"PROFESSIONAL_UNAVAILABLE","Your availability or consultation capacity has changed.");
      }
      await c.query("UPDATE consultation_offers SET offer_status='accepted',responded_at=now() WHERE id=$1",[current.id]);
      await c.query("UPDATE consultation_offers SET offer_status='revoked',responded_at=now() WHERE request_id=$1 AND id<>$2 AND offer_status='offered'",[current.request_id,current.id]);
      await c.query("UPDATE consultation_requests SET request_status='accepted',assigned_professional_user_id=$2,accepted_at=now(),updated_at=now() WHERE id=$1",[current.request_id,doctor.id]);
      const session=await c.query<{id:string}>(
        `INSERT INTO consultation_sessions(consultation_request_id,patient_user_id,professional_user_id,communication_mode,session_status)
         VALUES($1,$2,$3,$4,'created') RETURNING id`,
        [current.request_id,current.patient_user_id,doctor.id,current.consultation_mode]);
      await recordAuditEvent(c,{actorUserId:doctor.id,subjectUserId:current.patient_user_id,eventType:"consultation_request.accepted",
        resourceType:"consultation_request",resourceId:current.request_id,metadata:{communicationMode:current.consultation_mode}});
      await c.query("COMMIT");
      return {status:"accepted",requestId:current.request_id,sessionId:session.rows[0]!.id};
    } catch(e){await c.query("ROLLBACK");throw e;} finally{c.release();}
  });

  app.post("/v1/professional/requests/:requestId/decline",async(req,reply)=>{
    const p=z.object({requestId:Id}).safeParse(req.params);
    if(!p.success) return error(reply,400,"VALIDATION_FAILED","A valid request identifier is required.");
    const doctor=await accountFor(database,auth(req),"doctor");
    if(!doctor) return error(reply,403,"PROFESSIONAL_PROFILE_REQUIRED","A general-doctor profile is required.");
    const c=await database.connect();
    try{
      await c.query("BEGIN");
      const declined=await c.query(
        `UPDATE consultation_offers SET offer_status='declined',responded_at=now()
         WHERE request_id=$1 AND professional_user_id=$2 AND offer_status='offered' AND expires_at>now() RETURNING request_id`,
        [p.data.requestId,doctor.id]);
      if(!declined.rows[0]){await c.query("ROLLBACK");return error(reply,404,"REQUEST_OFFER_NOT_FOUND","An active offer was not found.");}
      await c.query("UPDATE consultation_requests SET request_status='queued',assigned_professional_user_id=NULL,updated_at=now() WHERE id=$1 AND request_status='offered'",[p.data.requestId]);
      await recordAuditEvent(c,{actorUserId:doctor.id,subjectUserId:doctor.id,eventType:"consultation_offer.declined",
        resourceType:"consultation_offer",metadata:{}});
      await c.query("COMMIT");return {status:"declined",requestId:p.data.requestId};
    }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
  });

  app.get("/v1/doctors",async(req,reply)=>{
    const patient=await accountFor(database,auth(req),"patient");
    if(!patient) return error(reply,403,"PATIENT_PROFILE_REQUIRED","Complete patient onboarding first.");
    const q=z.object({consultationMode:z.enum(["video","chat"]).optional(),limit:z.coerce.number().int().min(1).max(50).default(20)}).safeParse(req.query);
    if(!q.success) return error(reply,400,"VALIDATION_FAILED","Provide valid doctor search filters.");
    const result=await database.query(
      `SELECT pp.user_id,ua.display_name,pp.bio,pp.consultation_modes
       FROM professional_profiles pp JOIN user_accounts ua ON ua.id=pp.user_id
       WHERE pp.professional_type='general_doctor' AND pp.practice_status='verified'
         AND ($1::text IS NULL OR $1=ANY(pp.consultation_modes))
       ORDER BY ua.display_name NULLS LAST LIMIT $2`,
      [q.data.consultationMode??null,q.data.limit]);
    return {doctors:result.rows};
  });

  app.get("/v1/doctors/:professionalUserId/slots",async(req,reply)=>{
    const p=z.object({professionalUserId:Id}).safeParse(req.params);
    const q=z.object({fromDate:z.string().date(),toDate:z.string().date(),consultationMode:z.enum(["video","chat"]).default("video")}).safeParse(req.query);
    if(!p.success||!q.success||q.data.toDate<q.data.fromDate) return error(reply,400,"VALIDATION_FAILED","Provide a valid doctor and date range.");
    const patient=await accountFor(database,auth(req),"patient");
    if(!patient) return error(reply,403,"PATIENT_PROFILE_REQUIRED","Complete patient onboarding first.");
    if((Date.parse(q.data.toDate)-Date.parse(q.data.fromDate))/86400000>30) return error(reply,400,"DATE_RANGE_TOO_LARGE","Search up to 30 days at a time.");
    const result=await database.query(
      `WITH days AS (SELECT d::date AS local_day FROM generate_series($2::date,$3::date,interval '1 day') d),
       slots AS (
         SELECT ((d.local_day+pa.starts_at+(s.n*pa.slot_duration_minutes*interval '1 minute')) AT TIME ZONE pa.timezone) AS starts_at,
                ((d.local_day+pa.starts_at+((s.n+1)*pa.slot_duration_minutes*interval '1 minute')) AT TIME ZONE pa.timezone) AS ends_at,
                pa.timezone
         FROM professional_profiles pp JOIN professional_availability pa ON pa.professional_user_id=pp.user_id AND pa.is_active
         JOIN days d ON pa.weekday=EXTRACT(DOW FROM d.local_day)::int AND pa.effective_from<=d.local_day
           AND (pa.effective_until IS NULL OR pa.effective_until>=d.local_day)
         CROSS JOIN LATERAL generate_series(0,floor(extract(epoch FROM(pa.ends_at-pa.starts_at))/(pa.slot_duration_minutes*60))::int-1) s(n)
         WHERE pp.user_id=$1 AND pp.professional_type='general_doctor' AND pp.practice_status='verified'
           AND $4=ANY(pp.consultation_modes)
       )
       SELECT s.starts_at,s.ends_at,s.timezone FROM slots s
       WHERE s.starts_at>now()
         AND NOT EXISTS(SELECT 1 FROM availability_exceptions ax WHERE ax.professional_user_id=$1
           AND ax.exception_type IN('leave','break','unavailable')
           AND tstzrange(ax.starts_at,ax.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)'))
         AND NOT EXISTS(SELECT 1 FROM appointments a WHERE a.professional_user_id=$1
           AND a.appointment_status IN('booked','confirmed')
           AND tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)'))
         AND NOT EXISTS(SELECT 1 FROM appointments a WHERE a.patient_user_id=$5
           AND a.appointment_status IN('booked','confirmed')
           AND tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)'))
       ORDER BY s.starts_at LIMIT 500`,
      [p.data.professionalUserId,q.data.fromDate,q.data.toDate,q.data.consultationMode,patient.id]);
    return {slots:result.rows};
  });

  app.post("/v1/appointments",async(req,reply)=>{
    const body=Booking.safeParse(req.body??{});
    if(!body.success) return error(reply,400,"VALIDATION_FAILED","Check the appointment details and try again.");
    const patient=await accountFor(database,auth(req),"patient");
    if(!patient) return error(reply,403,"PATIENT_PROFILE_REQUIRED","Complete patient onboarding before booking.");
    const c=await database.connect();
    try{
      await c.query("BEGIN");
      const doctor=await c.query<{timezone:string;slot_duration_minutes:number}>(
        `SELECT pa.timezone,pa.slot_duration_minutes FROM professional_profiles pp
         JOIN professional_availability pa ON pa.professional_user_id=pp.user_id AND pa.is_active
         WHERE pp.user_id=$1 AND pp.professional_type='general_doctor' AND pp.practice_status='verified'
           AND $2=ANY(pp.consultation_modes)
           AND ($3::timestamptz AT TIME ZONE pa.timezone)::date BETWEEN pa.effective_from AND COALESCE(pa.effective_until,'infinity'::date)
           AND pa.weekday=EXTRACT(DOW FROM($3::timestamptz AT TIME ZONE pa.timezone))::int
           AND ($3::timestamptz AT TIME ZONE pa.timezone)::time>=pa.starts_at
           AND ($4::timestamptz AT TIME ZONE pa.timezone)::time<=pa.ends_at
           AND extract(epoch FROM($4::timestamptz-$3::timestamptz))/60=pa.slot_duration_minutes
           AND mod(extract(epoch FROM(($3::timestamptz AT TIME ZONE pa.timezone)::time-pa.starts_at))::int,pa.slot_duration_minutes*60)=0
         LIMIT 1 FOR UPDATE OF pp,pa`,
        [body.data.professionalUserId,body.data.consultationMode,body.data.startsAt,body.data.endsAt]);
      if(!doctor.rows[0]){await c.query("ROLLBACK");return error(reply,409,"SLOT_UNAVAILABLE","The selected time is no longer available.");}
      if(body.data.displayTimezone!==doctor.rows[0].timezone){await c.query("ROLLBACK");return error(reply,400,"TIMEZONE_MISMATCH","Use the doctor's schedule timezone.");}
      const blocked=await c.query(
        `SELECT EXISTS(SELECT 1 FROM availability_exceptions ax WHERE ax.professional_user_id=$1
         AND ax.exception_type IN('leave','break','unavailable')
         AND tstzrange(ax.starts_at,ax.ends_at,'[)') && tstzrange($2::timestamptz,$3::timestamptz,'[)')) AS blocked`,
        [body.data.professionalUserId,body.data.startsAt,body.data.endsAt]);
      if(blocked.rows[0]?.blocked){await c.query("ROLLBACK");return error(reply,409,"SLOT_UNAVAILABLE","The doctor is unavailable during that time.");}
      const inserted=await c.query<{id:string}>(
        `INSERT INTO appointments(patient_user_id,professional_user_id,consultation_mode,reason_for_visit,
          intake_data,starts_at,ends_at,display_timezone,appointment_status)
         VALUES($1,$2,$3,$4,$5::jsonb,$6::timestamptz,$7::timestamptz,$8,'booked') RETURNING id`,
        [patient.id,body.data.professionalUserId,body.data.consultationMode,body.data.reasonForVisit,
         JSON.stringify(body.data.intakeData),body.data.startsAt,body.data.endsAt,body.data.displayTimezone]);
      await recordAuditEvent(c,{actorUserId:patient.id,subjectUserId:patient.id,eventType:"appointment.booked",
        resourceType:"appointment",resourceId:inserted.rows[0]!.id,metadata:{consultationMode:body.data.consultationMode}});
      await c.query("COMMIT");return reply.code(201).send({appointment:{id:inserted.rows[0]!.id,status:"booked"}});
    }catch(e){
      await c.query("ROLLBACK");
      if(typeof e==="object"&&e!==null&&"code" in e&&(e.code==="23P01"||e.code==="23505"))
        return error(reply,409,"SLOT_UNAVAILABLE","That slot was just booked. Choose another time.");
      throw e;
    }finally{c.release();}
  });

  app.get("/v1/professional/appointments",async(req,reply)=>{
    const doctor=await accountFor(database,auth(req),"doctor");
    if(!doctor) return error(reply,403,"PROFESSIONAL_PROFILE_REQUIRED","A general-doctor profile is required.");
    const result=await database.query(
      `SELECT a.id,a.patient_user_id,ua.display_name AS patient_name,a.consultation_mode,
        a.reason_for_visit,a.starts_at,a.ends_at,a.display_timezone,a.appointment_status,a.created_at
       FROM appointments a JOIN user_accounts ua ON ua.id=a.patient_user_id
       WHERE a.professional_user_id=$1 ORDER BY a.starts_at ASC LIMIT 100`,[doctor.id]);
    return {appointments:result.rows};
  });

  app.get("/v1/appointments",async(req,reply)=>{
    const patient=await accountFor(database,auth(req),"patient");
    if(!patient) return error(reply,403,"PATIENT_PROFILE_REQUIRED","Complete patient onboarding first.");
    const result=await database.query(
      `SELECT a.id,a.professional_user_id,ua.display_name AS doctor_name,a.consultation_mode,
        a.reason_for_visit,a.starts_at,a.ends_at,a.display_timezone,a.appointment_status,a.created_at
       FROM appointments a JOIN user_accounts ua ON ua.id=a.professional_user_id
       WHERE a.patient_user_id=$1 ORDER BY a.starts_at DESC LIMIT 100`,[patient.id]);
    return {appointments:result.rows};
  });
};
export default routes;
