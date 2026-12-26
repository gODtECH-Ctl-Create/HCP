-- Reliable Consult Now dispatch.
-- Expired offers return requests to the queue; a worker can offer each request
-- to another eligible doctor without re-offering a doctor who already responded.
WITH duplicate_active AS (
  SELECT id,
         row_number() OVER (PARTITION BY request_id ORDER BY offered_at, id) AS position
  FROM consultation_offers
  WHERE offer_status='offered'
)
UPDATE consultation_offers co
SET offer_status='revoked', responded_at=now()
FROM duplicate_active d
WHERE co.id=d.id AND d.position>1;

CREATE UNIQUE INDEX IF NOT EXISTS consultation_offers_one_active_per_request
  ON consultation_offers(request_id)
  WHERE offer_status='offered';

CREATE INDEX IF NOT EXISTS consultation_requests_dispatch_queue
  ON consultation_requests(requested_at, expires_at)
  WHERE request_status='queued';
