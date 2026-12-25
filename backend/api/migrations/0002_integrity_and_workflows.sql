-- Database safeguards for appointment concurrency and Consult Now assignment.
-- Apply only through the reviewed development migration workflow.

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE professional_profiles
  ADD COLUMN accepting_immediate_requests boolean NOT NULL DEFAULT false;

ALTER TABLE professional_profiles
  ADD COLUMN max_concurrent_consultations integer NOT NULL DEFAULT 1
  CHECK (max_concurrent_consultations BETWEEN 1 AND 20);

ALTER TABLE appointments
  ADD COLUMN display_timezone text NOT NULL DEFAULT 'UTC';

ALTER TABLE appointments
  ADD CONSTRAINT appointments_no_professional_overlap
  EXCLUDE USING gist (
    professional_user_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  )
  WHERE (appointment_status IN ('booked', 'confirmed'));

ALTER TABLE appointments
  ADD CONSTRAINT appointments_no_patient_overlap
  EXCLUDE USING gist (
    patient_user_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  )
  WHERE (appointment_status IN ('booked', 'confirmed'));

CREATE TABLE consultation_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES consultation_requests(id) ON DELETE RESTRICT,
  professional_user_id uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  offer_status text NOT NULL DEFAULT 'offered'
    CHECK (offer_status IN ('offered','accepted','declined','expired','revoked')),
  offer_sequence integer NOT NULL DEFAULT 1 CHECK (offer_sequence > 0),
  offered_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, professional_user_id),
  CHECK (expires_at > offered_at),
  CHECK (
    (offer_status = 'offered' AND responded_at IS NULL)
    OR (offer_status <> 'offered' AND responded_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX consultation_offers_one_acceptance_per_request
  ON consultation_offers(request_id)
  WHERE offer_status = 'accepted';

CREATE INDEX consultation_offers_professional_pending
  ON consultation_offers(professional_user_id, expires_at)
  WHERE offer_status = 'offered';

CREATE TABLE user_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE RESTRICT,
  provider text NOT NULL,
  provider_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  UNIQUE (provider, provider_subject),
  UNIQUE (user_id, provider)
);

CREATE INDEX user_identities_user_id ON user_identities(user_id);

CREATE TABLE idempotency_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE RESTRICT,
  operation text NOT NULL,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  request_hash text NOT NULL CHECK (length(request_hash) = 64),
  response_status integer CHECK (response_status BETWEEN 100 AND 599),
  response_body jsonb,
  completed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (actor_user_id, operation, idempotency_key),
  CHECK (
    (completed_at IS NULL AND response_status IS NULL)
    OR (completed_at IS NOT NULL AND response_status IS NOT NULL)
  )
);

CREATE INDEX idempotency_records_expiry ON idempotency_records(expires_at);
