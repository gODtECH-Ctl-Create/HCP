import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthPrincipal } from "../auth/types.js";
import type { AppDatabase } from "../database/app-database.js";
import { recordAuditEvent } from "../services/audit-service.js";
import { resolveHcpAccount } from "../services/identity-service.js";

interface ProfessionalManagementOptions {
  database: AppDatabase;
}

const TimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:mm time.");
const DateSchema = z.string().date();
const UuidSchema = z.string().uuid();

const AvailabilityRuleSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  startsAt: TimeSchema,
  endsAt: TimeSchema,
  timezone: z.string().trim().min(1).max(100),
  slotDurationMinutes: z.number().int().min(5).max(240).default(20),
  effectiveFrom: DateSchema,
  effectiveUntil: DateSchema.nullable().optional(),
}).strict().superRefine((rule, context) => {
  if (rule.startsAt >= rule.endsAt) {
    context.addIssue({ code: "custom", path: ["endsAt"], message: "End time must be later than start time. Split overnight hours across weekdays." });
  }
  if (rule.effectiveUntil && rule.effectiveUntil < rule.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveUntil"], message: "End date cannot precede start date." });
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: rule.timezone }).format(new Date());
  } catch {
    context.addIssue({ code: "custom", path: ["timezone"], message: "Provide a valid IANA timezone." });
  }
});

const AvailabilitySchema = z.object({
  rules: z.array(AvailabilityRuleSchema).min(1).max(42),
}).strict().superRefine(({ rules }, context) => {
  if (new Set(rules.map((rule) => rule.timezone)).size > 1) {
    context.addIssue({ code: "custom", path: ["rules"], message: "Use one timezone for the complete weekly schedule." });
  }
  for (let i = 0; i < rules.length; i += 1) {
    for (let j = i + 1; j < rules.length; j += 1) {
      const a = rules[i]!;
      const b = rules[j]!;
      const dateRangesOverlap =
        (a.effectiveUntil === undefined || a.effectiveUntil === null || a.effectiveUntil >= b.effectiveFrom) &&
        (b.effectiveUntil === undefined || b.effectiveUntil === null || b.effectiveUntil >= a.effectiveFrom);
      const timeRangesOverlap = a.startsAt < b.endsAt && b.startsAt < a.endsAt;
      if (a.weekday === b.weekday && dateRangesOverlap && timeRangesOverlap) {
        context.addIssue({ code: "custom", path: ["rules", j], message: "Schedule windows cannot overlap on the same weekday and effective dates." });
      }
    }
  }
});

const ExceptionSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  exceptionType: z.enum(["leave", "break", "extra_availability", "unavailable"]),
  note: z.string().trim().max(240).optional(),
}).strict().superRefine((value, context) => {
  if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
    context.addIssue({ code: "custom", path: ["endsAt"], message: "End timestamp must be later than start timestamp." });
  }
  if (Date.parse(value.endsAt) <= Date.now()) {
    context.addIssue({ code: "custom", path: ["endsAt"], message: "An availability exception must end in the future." });
  }
});

const AcceptingSchema = z.object({ accepting: z.boolean() }).strict();

const ReviewSchema = z.object({
  decision: z.enum(["verified", "rejected"]),
  reviewNote: z.string().trim().min(5).max(500),
}).strict();

function principalOf(request: FastifyRequest): AuthPrincipal {
  if (!request.authPrincipal) throw new Error("Authenticated principal is missing from the request.");
  return request.authPrincipal;
}

function sendError(reply: { code(statusCode: number): { send(payload: unknown): unknown } }, statusCode: number, code: string, message: string) {
  return reply.code(statusCode).send({ error: { code, message } });
}

async function professionalAccount(database: AppDatabase, principal: AuthPrincipal) {
  const account = await resolveHcpAccount(database, principal);
  const result = await database.query<{ practice_status: string; professional_type: string }>(
    "SELECT practice_status, professional_type FROM professional_profiles WHERE user_id = $1",
    [account.id],
  );
  if (!result.rows[0]) return { error: "PROFESSIONAL_PROFILE_NOT_FOUND" as const };
  if (result.rows[0].professional_type !== "general_doctor") return { error: "PROFESSIONAL_SCOPE_NOT_SUPPORTED" as const };
  return { account, profile: result.rows[0] };
}

async function requireReviewer(database: AppDatabase, principal: AuthPrincipal) {
  const account = await resolveHcpAccount(database, principal);
  const role = await database.query(
    `SELECT role FROM admin_user_roles
     WHERE user_id = $1 AND revoked_at IS NULL
       AND role IN ('professional_verifier', 'platform_admin')
     LIMIT 1`,
    [account.id],
  );
  return role.rows[0] ? account : null;
}

const professionalManagementRoutes: FastifyPluginAsync<ProfessionalManagementOptions> = async (app, { database }) => {
  app.get("/v1/professional/availability", async (request, reply) => {
    const context = await professionalAccount(database, principalOf(request));
    if ("error" in context) return sendError(reply, 404, context.error, "A supported professional profile was not found.");
    const [rules, exceptions] = await Promise.all([
      database.query(
        `SELECT id, weekday, starts_at, ends_at, timezone, slot_duration_minutes,
                effective_from, effective_until, is_active, created_at
         FROM professional_availability
         WHERE professional_user_id = $1 AND is_active = true
         ORDER BY weekday, starts_at`,
        [context.account.id],
      ),
      database.query(
        `SELECT id, starts_at, ends_at, exception_type, note, created_at
         FROM availability_exceptions
         WHERE professional_user_id = $1 AND ends_at > now()
         ORDER BY starts_at LIMIT 100`,
        [context.account.id],
      ),
    ]);
    return { availability: rules.rows, exceptions: exceptions.rows };
  });

  app.put("/v1/professional/availability", async (request, reply) => {
    const parsed = AvailabilitySchema.safeParse(request.body ?? {});
    if (!parsed.success) return sendError(reply, 400, "VALIDATION_FAILED", "Check the weekly availability rules and try again.");
    const context = await professionalAccount(database, principalOf(request));
    if ("error" in context) return sendError(reply, 404, context.error, "A supported professional profile was not found.");

    const client = await database.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE professional_availability SET is_active = false WHERE professional_user_id = $1 AND is_active = true",
        [context.account.id],
      );
      const saved = [];
      for (const rule of parsed.data.rules) {
        const result = await client.query(
          `INSERT INTO professional_availability
            (professional_user_id, weekday, starts_at, ends_at, timezone,
             slot_duration_minutes, effective_from, effective_until, is_active)
           VALUES ($1, $2, $3::time, $4::time, $5, $6, $7::date, $8::date, true)
           RETURNING id, weekday, starts_at, ends_at, timezone, slot_duration_minutes,
                     effective_from, effective_until, is_active`,
          [
            context.account.id, rule.weekday, rule.startsAt, rule.endsAt, rule.timezone,
            rule.slotDurationMinutes, rule.effectiveFrom, rule.effectiveUntil ?? null,
          ],
        );
        saved.push(result.rows[0]);
      }
      await recordAuditEvent(client, {
        actorUserId: context.account.id,
        subjectUserId: context.account.id,
        eventType: "professional_availability.replaced",
        resourceType: "professional_availability",
        metadata: { ruleCount: saved.length },
      });
      await client.query("COMMIT");
      return { availability: saved };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/v1/professional/availability/exceptions", async (request, reply) => {
    const parsed = ExceptionSchema.safeParse(request.body ?? {});
    if (!parsed.success) return sendError(reply, 400, "VALIDATION_FAILED", "Check the availability exception and try again.");
    const context = await professionalAccount(database, principalOf(request));
    if ("error" in context) return sendError(reply, 404, context.error, "A supported professional profile was not found.");

    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `INSERT INTO availability_exceptions
          (professional_user_id, starts_at, ends_at, exception_type, note)
         VALUES ($1, $2::timestamptz, $3::timestamptz, $4, $5)
         RETURNING id, starts_at, ends_at, exception_type, note, created_at`,
        [context.account.id, parsed.data.startsAt, parsed.data.endsAt, parsed.data.exceptionType, parsed.data.note ?? null],
      );
      await recordAuditEvent(client, {
        actorUserId: context.account.id,
        subjectUserId: context.account.id,
        eventType: "professional_availability.exception_created",
        resourceType: "availability_exception",
        resourceId: result.rows[0].id,
        metadata: { exceptionType: parsed.data.exceptionType },
      });
      await client.query("COMMIT");
      return reply.code(201).send({ exception: result.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete("/v1/professional/availability/exceptions/:exceptionId", async (request, reply) => {
    const params = z.object({ exceptionId: UuidSchema }).safeParse(request.params);
    if (!params.success) return sendError(reply, 400, "VALIDATION_FAILED", "A valid exception identifier is required.");
    const context = await professionalAccount(database, principalOf(request));
    if ("error" in context) return sendError(reply, 404, context.error, "A supported professional profile was not found.");

    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const deleted = await client.query(
        `DELETE FROM availability_exceptions
         WHERE id = $1 AND professional_user_id = $2
         RETURNING id, exception_type`,
        [params.data.exceptionId, context.account.id],
      );
      if (!deleted.rows[0]) {
        await client.query("ROLLBACK");
        return sendError(reply, 404, "AVAILABILITY_EXCEPTION_NOT_FOUND", "The availability exception was not found.");
      }
      await recordAuditEvent(client, {
        actorUserId: context.account.id,
        subjectUserId: context.account.id,
        eventType: "professional_availability.exception_deleted",
        resourceType: "availability_exception",
        resourceId: deleted.rows[0].id,
        metadata: { exceptionType: deleted.rows[0].exception_type },
      });
      await client.query("COMMIT");
      return { status: "deleted" };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.patch("/v1/professional/accepting-status", async (request, reply) => {
    const parsed = AcceptingSchema.safeParse(request.body ?? {});
    if (!parsed.success) return sendError(reply, 400, "VALIDATION_FAILED", "Provide an accepting boolean.");
    const context = await professionalAccount(database, principalOf(request));
    if ("error" in context) return sendError(reply, 404, context.error, "A supported professional profile was not found.");

    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const profile = await client.query<{ practice_status: string; max_concurrent_consultations: number }>(
        "SELECT practice_status, max_concurrent_consultations FROM professional_profiles WHERE user_id = $1 FOR UPDATE",
        [context.account.id],
      );
      if (!profile.rows[0]) {
        await client.query("ROLLBACK");
        return sendError(reply, 404, "PROFESSIONAL_PROFILE_NOT_FOUND", "A professional profile was not found.");
      }
      if (parsed.data.accepting) {
        if (profile.rows[0].practice_status !== "verified") {
          await client.query("ROLLBACK");
          return sendError(reply, 403, "PROFESSIONAL_NOT_VERIFIED", "Only verified doctors can accept immediate consultations.");
        }
        const availability = await client.query<{ is_available: boolean }>(
          `SELECT (
             EXISTS (
               SELECT 1 FROM professional_availability pa
               WHERE pa.professional_user_id = $1 AND pa.is_active
                 AND pa.effective_from <= (now() AT TIME ZONE pa.timezone)::date
                 AND (pa.effective_until IS NULL OR pa.effective_until >= (now() AT TIME ZONE pa.timezone)::date)
                 AND pa.weekday = EXTRACT(DOW FROM (now() AT TIME ZONE pa.timezone))::int
                 AND pa.starts_at <= (now() AT TIME ZONE pa.timezone)::time
                 AND pa.ends_at > (now() AT TIME ZONE pa.timezone)::time
             )
             OR EXISTS (
               SELECT 1 FROM availability_exceptions extra
               WHERE extra.professional_user_id = $1
                 AND extra.exception_type = 'extra_availability'
                 AND now() >= extra.starts_at AND now() < extra.ends_at
             )
           ) AND NOT EXISTS (
             SELECT 1 FROM availability_exceptions blocked
             WHERE blocked.professional_user_id = $1
               AND blocked.exception_type IN ('leave', 'break', 'unavailable')
               AND now() >= blocked.starts_at AND now() < blocked.ends_at
           ) AS is_available`,
          [context.account.id],
        );
        if (!availability.rows[0]?.is_available) {
          await client.query("ROLLBACK");
          return sendError(reply, 409, "OUTSIDE_AVAILABILITY", "Add an active schedule or extra-availability exception covering the current time before accepting immediate requests.");
        }

        const load = await client.query<{ active_count: number }>(
          `SELECT
             (SELECT count(*) FROM consultation_sessions
              WHERE professional_user_id = $1 AND session_status IN ('created', 'waiting', 'active'))
             +
             (SELECT count(*) FROM consultation_requests cr
              WHERE cr.assigned_professional_user_id = $1 AND cr.request_status = 'accepted'
                AND NOT EXISTS (
                  SELECT 1 FROM consultation_sessions cs
                  WHERE cs.consultation_request_id = cr.id
                    AND cs.session_status IN ('created', 'waiting', 'active')
                )) AS active_count`,
          [context.account.id],
        );
        if (Number(load.rows[0]?.active_count ?? 0) >= profile.rows[0].max_concurrent_consultations) {
          await client.query("ROLLBACK");
          return sendError(reply, 409, "PROFESSIONAL_AT_CAPACITY", "You have reached your active consultation capacity.");
        }
      }

      await client.query(
        "UPDATE professional_profiles SET accepting_immediate_requests = $2, updated_at = now() WHERE user_id = $1",
        [context.account.id, parsed.data.accepting],
      );
      await recordAuditEvent(client, {
        actorUserId: context.account.id,
        subjectUserId: context.account.id,
        eventType: "professional.accepting_status_changed",
        resourceType: "professional_profile",
        resourceId: context.account.id,
        metadata: { accepting: parsed.data.accepting },
      });
      await client.query("COMMIT");
      return { accepting: parsed.data.accepting };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/v1/admin/professionals/pending-verification", async (request, reply) => {
    let reviewer;
    try {
      reviewer = await requireReviewer(database, principalOf(request));
    } catch {
      return sendError(reply, 403, "FORBIDDEN", "An authorized professional reviewer role is required.");
    }
    if (!reviewer) return sendError(reply, 403, "FORBIDDEN", "An authorized professional reviewer role is required.");
    const pending = await database.query(
      `SELECT pp.user_id, ua.display_name, pp.registration_body, pp.registration_number,
              pp.practice_status, pc.id AS credential_id, pc.credential_type,
              pc.issuer, pc.credential_reference, pc.document_id,
              pc.verification_status, pc.expires_on, pc.created_at AS submitted_at
       FROM professional_profiles pp
       JOIN user_accounts ua ON ua.id = pp.user_id
       JOIN professional_credentials pc ON pc.professional_user_id = pp.user_id
       WHERE pp.practice_status = 'pending_verification'
         AND pc.verification_status = 'pending'
       ORDER BY pc.created_at ASC
       LIMIT 100`,
    );
    return { applications: pending.rows };
  });

  app.patch("/v1/admin/professionals/:professionalUserId/credentials/:credentialId/review", async (request, reply) => {
    const params = z.object({ professionalUserId: UuidSchema, credentialId: UuidSchema }).safeParse(request.params);
    const parsed = ReviewSchema.safeParse(request.body ?? {});
    if (!params.success || !parsed.success) return sendError(reply, 400, "VALIDATION_FAILED", "Provide valid review identifiers, a decision, and a review note.");

    let reviewer;
    try {
      reviewer = await requireReviewer(database, principalOf(request));
    } catch {
      return sendError(reply, 403, "FORBIDDEN", "An authorized professional reviewer role is required.");
    }
    if (!reviewer) return sendError(reply, 403, "FORBIDDEN", "An authorized professional reviewer role is required.");

    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const credential = await client.query<{
        id: string; professional_user_id: string; verification_status: string;
        document_id: string | null; expires_on: string | null;
      }>(
        `SELECT id, professional_user_id, verification_status, document_id, expires_on
         FROM professional_credentials
         WHERE id = $1 AND professional_user_id = $2
         FOR UPDATE`,
        [params.data.credentialId, params.data.professionalUserId],
      );
      const current = credential.rows[0];
      if (!current || current.verification_status !== "pending") {
        await client.query("ROLLBACK");
        return sendError(reply, 404, "PENDING_CREDENTIAL_NOT_FOUND", "A pending credential for this application was not found.");
      }
      if (parsed.data.decision === "verified") {
        if (!current.document_id) {
          await client.query("ROLLBACK");
          return sendError(reply, 409, "CREDENTIAL_EVIDENCE_REQUIRED", "Credential evidence must be securely uploaded and linked before verification.");
        }
        if (current.expires_on && current.expires_on < new Date().toISOString().slice(0, 10)) {
          await client.query("ROLLBACK");
          return sendError(reply, 409, "CREDENTIAL_EXPIRED", "An expired credential cannot be verified.");
        }
      }

      await client.query(
        `UPDATE professional_credentials
         SET verification_status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4,
             verified_by = CASE WHEN $2 = 'verified' THEN $3 ELSE verified_by END,
             verified_at = CASE WHEN $2 = 'verified' THEN now() ELSE verified_at END
         WHERE id = $1`,
        [current.id, parsed.data.decision, reviewer.id, parsed.data.reviewNote],
      );

      if (parsed.data.decision === "rejected") {
        await client.query(
          "UPDATE professional_profiles SET practice_status = 'rejected', accepting_immediate_requests = false, updated_at = now() WHERE user_id = $1",
          [current.professional_user_id],
        );
      } else {
        const remaining = await client.query(
          `SELECT EXISTS (
             SELECT 1 FROM professional_credentials
             WHERE professional_user_id = $1
               AND (verification_status <> 'verified' OR (expires_on IS NOT NULL AND expires_on < CURRENT_DATE))
           ) AS has_unverified`,
          [current.professional_user_id],
        );
        if (!remaining.rows[0]?.has_unverified) {
          await client.query(
            "UPDATE professional_profiles SET practice_status = 'verified', updated_at = now() WHERE user_id = $1",
            [current.professional_user_id],
          );
        }
      }

      await recordAuditEvent(client, {
        actorUserId: reviewer.id,
        subjectUserId: current.professional_user_id,
        eventType: "professional_credential.reviewed",
        resourceType: "professional_credential",
        resourceId: current.id,
        metadata: { decision: parsed.data.decision },
      });
      await client.query("COMMIT");
      return { status: "reviewed", decision: parsed.data.decision };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
};

export default professionalManagementRoutes;
