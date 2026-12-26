-- Consult Now and appointment workflow indexes and lifecycle timestamps.
-- Apply to Neon development first; production is a separately approved migration.
ALTER TABLE consultation_requests
  ADD COLUMN IF NOT EXISTS intake_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS matching_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;
CREATE INDEX IF NOT EXISTS consultation_requests_patient_recent
  ON consultation_requests(patient_user_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS consultation_requests_waiting_queue
  ON consultation_requests(requested_at)
  WHERE request_status IN ('queued', 'offered');
CREATE INDEX IF NOT EXISTS consultation_offers_request_status_expiry
  ON consultation_offers(request_id, offer_status, expires_at);
CREATE INDEX IF NOT EXISTS appointments_patient_upcoming
  ON appointments(patient_user_id, starts_at)
  WHERE appointment_status IN ('booked', 'confirmed');
COMMENT ON COLUMN consultation_requests.safety_screening IS
  'Patient-provided screening answers only. Not a diagnosis or automated clinical triage result.';
