import type { AppDatabase } from "../database/app-database.js";

const OFFER_TTL_SECONDS = 90;
const DEFAULT_BATCH_SIZE = 20;

export interface DispatchCycleResult {
  expiredOffers: number;
  expiredRequests: number;
  dispatched: number;
}

interface QueuedRequest {
  id: string;
  patient_user_id: string;
  consultation_mode: "video" | "chat";
}

interface EligibleDoctor {
  user_id: string;
}

type DispatchDatabase = Pick<AppDatabase, "connect">;

/**
 * Process stale offers, expire requests past their overall matching deadline,
 * and offer queued requests to the next eligible doctor.
 *
 * Each request and doctor is locked inside the same transaction as the offer
 * insert. SKIP LOCKED lets multiple worker instances safely share the queue.
 */
export async function runDispatchCycle(
  database: DispatchDatabase,
  batchSize = DEFAULT_BATCH_SIZE,
): Promise<DispatchCycleResult> {
  const cleanup = await database.connect();
  let expiredOffers = 0;
  let expiredRequests = 0;

  try {
    await cleanup.query("BEGIN");
    const stale = await cleanup.query(
      `WITH expired AS (
         UPDATE consultation_offers co
         SET offer_status='expired', responded_at=now()
         FROM consultation_requests cr
         WHERE co.request_id=cr.id
           AND co.offer_status='offered'
           AND cr.request_status='offered'
           AND (co.expires_at<=now() OR cr.expires_at<=now())
         RETURNING co.request_id
       ),
       updated AS (
         UPDATE consultation_requests cr
         SET request_status=CASE WHEN cr.expires_at<=now() THEN 'expired' ELSE 'queued' END,
             assigned_professional_user_id=NULL,
             updated_at=now()
         WHERE cr.id IN (SELECT request_id FROM expired)
           AND cr.request_status='offered'
         RETURNING cr.id, cr.request_status
       )
       SELECT
         (SELECT count(*) FROM expired)::int AS expired_offers,
         (SELECT count(*) FROM updated WHERE request_status='expired')::int AS expired_requests`,
    );
    expiredOffers = Number(stale.rows[0]?.expired_offers ?? 0);

    const timedOut = await cleanup.query(
      `UPDATE consultation_requests
       SET request_status='expired',
           assigned_professional_user_id=NULL,
           updated_at=now()
       WHERE request_status='queued'
         AND expires_at IS NOT NULL
         AND expires_at<=now()
       RETURNING id`,
    );
    expiredRequests = Number(stale.rows[0]?.expired_requests ?? 0) + (timedOut.rowCount ?? 0);
    await cleanup.query("COMMIT");
  } catch (error) {
    await cleanup.query("ROLLBACK");
    throw error;
  } finally {
    cleanup.release();
  }

  let dispatched = 0;
  const skippedRequestIds: string[] = [];

  for (let index = 0; index < batchSize; index += 1) {
    const client = await database.connect();
    try {
      await client.query("BEGIN");
      const queued = await client.query<QueuedRequest>(
        `SELECT id, patient_user_id, consultation_mode
         FROM consultation_requests
         WHERE request_status='queued'
           AND expires_at>now()
           AND NOT (id = ANY($1::uuid[]))
         ORDER BY requested_at, id
         LIMIT 1
         FOR UPDATE SKIP LOCKED`,
        [skippedRequestIds],
      );
      const request = queued.rows[0];

      if (!request) {
        await client.query("COMMIT");
        break;
      }

      const doctor = await client.query<EligibleDoctor>(
        `SELECT pp.user_id
         FROM professional_profiles pp
         WHERE pp.professional_type='general_doctor'
           AND pp.practice_status='verified'
           AND pp.accepting_immediate_requests=true
           AND $1=ANY(pp.consultation_modes)
           AND NOT EXISTS (
             SELECT 1 FROM consultation_offers prior
             WHERE prior.request_id=$2
               AND prior.professional_user_id=pp.user_id
           )
           AND (
             EXISTS (
               SELECT 1 FROM professional_availability pa
               WHERE pa.professional_user_id=pp.user_id
                 AND pa.is_active
                 AND pa.effective_from<=(now() AT TIME ZONE pa.timezone)::date
                 AND (pa.effective_until IS NULL OR pa.effective_until>=(now() AT TIME ZONE pa.timezone)::date)
                 AND pa.weekday=EXTRACT(DOW FROM (now() AT TIME ZONE pa.timezone))::int
                 AND pa.starts_at<=(now() AT TIME ZONE pa.timezone)::time
                 AND pa.ends_at>(now() AT TIME ZONE pa.timezone)::time
             )
             OR EXISTS (
               SELECT 1 FROM availability_exceptions ax
               WHERE ax.professional_user_id=pp.user_id
                 AND ax.exception_type='extra_availability'
                 AND now()>=ax.starts_at AND now()<ax.ends_at
             )
           )
           AND NOT EXISTS (
             SELECT 1 FROM availability_exceptions ax
             WHERE ax.professional_user_id=pp.user_id
               AND ax.exception_type IN('leave','break','unavailable')
               AND now()>=ax.starts_at AND now()<ax.ends_at
           )
           AND (
             (SELECT count(*) FROM consultation_sessions cs
              WHERE cs.professional_user_id=pp.user_id
                AND cs.session_status IN('created','waiting','active'))
             +
             (SELECT count(*) FROM consultation_requests cr
              WHERE cr.assigned_professional_user_id=pp.user_id
                AND cr.request_status='accepted'
                AND NOT EXISTS (
                  SELECT 1 FROM consultation_sessions cs
                  WHERE cs.consultation_request_id=cr.id
                    AND cs.session_status IN('created','waiting','active')
                ))
             +
             (SELECT count(*) FROM consultation_offers co
              JOIN consultation_requests cr ON cr.id=co.request_id
              WHERE co.professional_user_id=pp.user_id
                AND co.offer_status='offered'
                AND co.expires_at>now()
                AND cr.request_status='offered')
           ) < pp.max_concurrent_consultations
         ORDER BY
           (SELECT count(*) FROM consultation_sessions cs
            WHERE cs.professional_user_id=pp.user_id
              AND cs.session_status IN('created','waiting','active')),
           pp.user_id
         LIMIT 1
         FOR UPDATE OF pp SKIP LOCKED`,
        [request.consultation_mode, request.id],
      );

      const selectedDoctor = doctor.rows[0];
      if (!selectedDoctor) {
        skippedRequestIds.push(request.id);
        await client.query("COMMIT");
        continue;
      }

      await client.query(
        `INSERT INTO consultation_offers
           (request_id, professional_user_id, offer_sequence, expires_at)
         SELECT $1, $2, COALESCE(MAX(offer_sequence),0)+1,
                now()+($3::int * interval '1 second')
         FROM consultation_offers
         WHERE request_id=$1`,
        [request.id, selectedDoctor.user_id, OFFER_TTL_SECONDS],
      );

      await client.query(
        `UPDATE consultation_requests
         SET request_status='offered',
             assigned_professional_user_id=$2,
             updated_at=now()
         WHERE id=$1 AND request_status='queued'`,
        [request.id, selectedDoctor.user_id],
      );

      await client.query(
        `INSERT INTO audit_events
           (actor_user_id, subject_user_id, event_type, resource_type, resource_id, metadata)
         VALUES (NULL, $1, 'consultation_offer.dispatched',
                 'consultation_request', $2, $3::jsonb)`,
        [
          request.patient_user_id,
          request.id,
          JSON.stringify({ professionalUserId: selectedDoctor.user_id }),
        ],
      );

      await client.query("COMMIT");
      dispatched += 1;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return { expiredOffers, expiredRequests, dispatched };
}
