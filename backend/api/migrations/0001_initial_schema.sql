-- HCP initial relational schema.
-- This baseline matches the initial schema provisioned on the Neon development branch.
-- Keep this migration immutable after it has been recorded in hcp_schema_migrations.

CREATE TABLE IF NOT EXISTS user_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  phone text UNIQUE,
  display_name text,
  account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS patient_profiles (
  user_id uuid PRIMARY KEY REFERENCES user_accounts(id) ON DELETE RESTRICT,
  date_of_birth date,
  sex_at_birth text CHECK (sex_at_birth IN ('female','male','intersex','unknown','not_disclosed')),
  address jsonb NOT NULL DEFAULT '{}'::jsonb,
  emergency_contact jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS professional_profiles (
  user_id uuid PRIMARY KEY REFERENCES user_accounts(id) ON DELETE RESTRICT,
  professional_type text NOT NULL DEFAULT 'general_doctor',
  registration_body text,
  registration_number text,
  practice_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (practice_status IN ('pending_verification','verified','rejected','suspended','inactive')),
  bio text,
  consultation_modes text[] NOT NULL DEFAULT ARRAY['chat']::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS professional_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_user_id uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  credential_type text NOT NULL,
  issuer text,
  credential_reference text,
  issued_on date,
  expires_on date,
  document_id uuid,
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending','verified','rejected','expired')),
  verified_by uuid REFERENCES user_accounts(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS professional_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_user_id uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  timezone text NOT NULL,
  slot_duration_minutes integer NOT NULL DEFAULT 20
    CHECK (slot_duration_minutes BETWEEN 5 AND 240),
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_until date,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (effective_until IS NULL OR effective_until >= effective_from)
);

CREATE TABLE IF NOT EXISTS availability_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_user_id uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  exception_type text NOT NULL
    CHECK (exception_type IN ('leave','break','extra_availability','unavailable')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS consultation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_user_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
  requested_professional_type text NOT NULL DEFAULT 'general_doctor',
  consultation_mode text NOT NULL CHECK (consultation_mode IN ('video','chat')),
  reason_for_visit text NOT NULL,
  symptoms jsonb NOT NULL DEFAULT '[]'::jsonb,
  symptom_duration text,
  severity text CHECK (severity IN ('mild','moderate','severe','unsure')),
  relevant_context jsonb NOT NULL DEFAULT '{}'::jsonb,
  safety_screening jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_status text NOT NULL DEFAULT 'queued'
    CHECK (request_status IN ('queued','offered','accepted','cancelled','expired','completed')),
  assigned_professional_user_id uuid REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  requested_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_user_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
  professional_user_id uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  consultation_mode text NOT NULL CHECK (consultation_mode IN ('video','chat')),
  reason_for_visit text NOT NULL,
  intake_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  appointment_status text NOT NULL DEFAULT 'booked'
    CHECK (appointment_status IN ('booked','confirmed','cancelled','rescheduled','no_show','completed')),
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS consultation_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_request_id uuid REFERENCES consultation_requests(id) ON DELETE RESTRICT,
  appointment_id uuid REFERENCES appointments(id) ON DELETE RESTRICT,
  patient_user_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
  professional_user_id uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  communication_mode text NOT NULL CHECK (communication_mode IN ('video','chat')),
  provider text,
  provider_room_reference text,
  session_status text NOT NULL DEFAULT 'created'
    CHECK (session_status IN ('created','waiting','active','ended','failed','cancelled')),
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(consultation_request_id, appointment_id) = 1),
  CHECK (ended_at IS NULL OR started_at IS NULL OR ended_at >= started_at)
);

CREATE TABLE IF NOT EXISTS clinical_encounters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_user_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
  professional_user_id uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  consultation_request_id uuid UNIQUE REFERENCES consultation_requests(id) ON DELETE RESTRICT,
  appointment_id uuid UNIQUE REFERENCES appointments(id) ON DELETE RESTRICT,
  session_id uuid REFERENCES consultation_sessions(id) ON DELETE RESTRICT,
  encounter_status text NOT NULL DEFAULT 'in_progress'
    CHECK (encounter_status IN ('in_progress','finalized','amended','voided')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(consultation_request_id, appointment_id) <= 1),
  CHECK (
    (encounter_status = 'in_progress' AND finalized_at IS NULL)
    OR (encounter_status <> 'in_progress' AND finalized_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS clinical_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES clinical_encounters(id) ON DELETE RESTRICT,
  author_user_id uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  note_type text NOT NULL DEFAULT 'consultation'
    CHECK (note_type IN ('consultation','assessment','plan','follow_up','amendment')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES clinical_encounters(id) ON DELETE RESTRICT,
  issued_by uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  prescription_status text NOT NULL DEFAULT 'issued'
    CHECK (prescription_status IN ('draft','issued','cancelled','superseded')),
  instructions text,
  issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS prescription_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id uuid NOT NULL REFERENCES prescriptions(id) ON DELETE RESTRICT,
  medication_name text NOT NULL,
  strength text,
  dosage text,
  route text,
  frequency text,
  duration text,
  quantity text,
  additional_instructions text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS test_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES clinical_encounters(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES professional_profiles(user_id) ON DELETE RESTRICT,
  test_name text NOT NULL,
  clinical_reason text,
  priority text NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine','urgent')),
  request_status text NOT NULL DEFAULT 'issued'
    CHECK (request_status IN ('draft','issued','cancelled','fulfilled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clinical_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid REFERENCES clinical_encounters(id) ON DELETE RESTRICT,
  patient_user_id uuid NOT NULL REFERENCES patient_profiles(user_id) ON DELETE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES user_accounts(id) ON DELETE RESTRICT,
  document_type text NOT NULL,
  storage_provider text NOT NULL,
  storage_bucket text NOT NULL,
  storage_key text NOT NULL,
  content_type text,
  byte_size bigint CHECK (byte_size IS NULL OR byte_size >= 0),
  checksum text,
  access_scope text NOT NULL DEFAULT 'private' CHECK (access_scope = 'private'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (storage_provider, storage_bucket, storage_key)
);

CREATE TABLE IF NOT EXISTS user_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE RESTRICT,
  consent_type text NOT NULL,
  policy_version text NOT NULL,
  consent_status text NOT NULL CHECK (consent_status IN ('granted','withdrawn')),
  captured_at timestamptz NOT NULL DEFAULT now(),
  source text
);

CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES user_accounts(id) ON DELETE RESTRICT,
  subject_user_id uuid REFERENCES user_accounts(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES user_accounts(id) ON DELETE RESTRICT,
  notification_type text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('in_app','email','sms','push')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivery_status text NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending','sent','failed','read')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_credentials_professional
  ON professional_credentials(professional_user_id, verification_status);
CREATE INDEX IF NOT EXISTS idx_availability_professional_weekday
  ON professional_availability(professional_user_id, weekday) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_availability_exceptions_window
  ON availability_exceptions(professional_user_id, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_consult_requests_queue
  ON consultation_requests(request_status, requested_at);
CREATE INDEX IF NOT EXISTS idx_consult_requests_assigned
  ON consultation_requests(assigned_professional_user_id, request_status);
CREATE INDEX IF NOT EXISTS idx_appointments_professional_window
  ON appointments(professional_user_id, starts_at, ends_at)
  WHERE appointment_status IN ('booked','confirmed');
CREATE INDEX IF NOT EXISTS idx_appointments_patient_window
  ON appointments(patient_user_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_patient_created
  ON consultation_sessions(patient_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_encounters_patient_started
  ON clinical_encounters(patient_user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_encounter_created
  ON clinical_notes(encounter_id, created_at);
CREATE INDEX IF NOT EXISTS idx_documents_patient_created
  ON clinical_documents(patient_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_subject_occurred
  ON audit_events(subject_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_status
  ON notifications(recipient_user_id, delivery_status, created_at DESC);
