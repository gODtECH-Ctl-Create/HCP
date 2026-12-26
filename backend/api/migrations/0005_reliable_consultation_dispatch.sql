-- Reliable Consult Now dispatch.
-- Reconcile request assignment with the single active offer before adding
-- the uniqueness constraint. This migration is transactional in migrate.ts.
--
-- Deterministic policy:
-- 1. Active offers attached to requests that are not in 'offered' state are stale.
-- 2. For each offered request with duplicate active offers, retain the oldest
--    offer (offered_at, then id) and revoke the rest.
-- 3. An offered request is assigned to the retained offer's doctor. If no
--    active offer remains, return the request to the queue and clear assignment.

UPDATE consultation_offers co
SET offer_status = 'revoked',
    responded_at = COALESCE(co.responded_at, now())
FROM consultation_requests cr
WHERE cr.id = co.request_id
  AND co.offer_status = 'offered'
  AND cr.request_status <> 'offered';

WITH ranked_active AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY request_id
           ORDER BY offered_at, id
         ) AS position
  FROM consultation_offers
  WHERE offer_status = 'offered'
)
UPDATE consultation_offers co
SET offer_status = 'revoked',
    responded_at = COALESCE(co.responded_at, now())
FROM ranked_active ranked
WHERE co.id = ranked.id
  AND ranked.position > 1;

UPDATE consultation_requests cr
SET request_status = CASE
      WHEN retained.professional_user_id IS NULL THEN 'queued'
      ELSE 'offered'
    END,
    assigned_professional_user_id = retained.professional_user_id,
    updated_at = now()
FROM (
  SELECT request_row.id,
         (
           SELECT co.professional_user_id
           FROM consultation_offers co
           WHERE co.request_id = request_row.id
             AND co.offer_status = 'offered'
           ORDER BY co.offered_at, co.id
           LIMIT 1
         ) AS professional_user_id
  FROM consultation_requests request_row
  WHERE request_row.request_status = 'offered'
) retained
WHERE cr.id = retained.id;

-- Fail the migration rather than create an index over inconsistent lifecycle
-- state. This also makes the migration's data-repair guarantees explicit.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM consultation_offers co
    JOIN consultation_requests cr ON cr.id = co.request_id
    WHERE co.offer_status = 'offered'
      AND cr.request_status <> 'offered'
  ) THEN
    RAISE EXCEPTION 'Migration 0005 found an active offer for a request that is not offered';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM consultation_requests cr
    WHERE cr.request_status = 'offered'
      AND (
        (SELECT count(*)
         FROM consultation_offers co
         WHERE co.request_id = cr.id
           AND co.offer_status = 'offered') <> 1
        OR cr.assigned_professional_user_id IS DISTINCT FROM (
          SELECT co.professional_user_id
          FROM consultation_offers co
          WHERE co.request_id = cr.id
            AND co.offer_status = 'offered'
          ORDER BY co.offered_at, co.id
          LIMIT 1
        )
      )
  ) THEN
    RAISE EXCEPTION 'Migration 0005 could not reconcile an offered request with exactly one assigned active offer';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS consultation_offers_one_active_per_request
  ON consultation_offers(request_id)
  WHERE offer_status = 'offered';

CREATE INDEX IF NOT EXISTS consultation_requests_dispatch_queue
  ON consultation_requests(requested_at, expires_at)
  WHERE request_status = 'queued';
