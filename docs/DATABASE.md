# Database Model

The relational model below reflects the current schema and the incremental migrations in backend/api/migrations. The Neon development branch is the only environment receiving schema changes during this phase; production remains untouched. Migration 0004 adds consultation lifecycle timestamps and queue indexes.

## 1. Identity and profiles

**profiles:** one application profile linked to the authenticated identity. Suggested fields: id (same UUID as auth user), display name, phone, email, created_at, updated_at. Never copy passwords or authentication secrets into application tables.

**patient_profiles:** one-to-one extension of a profile. Suggested fields include date of birth, contact details, emergency contact, and patient-entered demographic information. Collect only information needed for care.

**professional_profiles:** one-to-one extension of a profile. Suggested fields include professional category, specialties, biography, verification status, accepting status, and active status.

**professional_credentials:** licensing body, registration identifier, private evidence document reference, verification status, reviewer, review timestamp, and review note. Restrict access to credential details.

**admin_user_roles:** trusted reviewer and platform administrator assignments. Active roles are unique per user and role. No public API can grant or revoke these permissions.

## 2. Availability and matching

**professional_availability:** recurring weekly availability windows, timezone, consultation duration, effective date range, and active/inactive history. Weekly replacement deactivates old rules instead of deleting them.

**availability_exceptions:** one-off closures, leave, breaks, unavailable periods, and additional availability. Exception timestamps are stored as timezone-aware instants.

**professional_capacity:** capacity settings or a derived capacity model. Do not trust a manually toggled available flag without checking active assignments.

**consultation_requests:** immediate requests submitted by patients. Suggested fields: patient, category, requested mode, intake reference, status, created time, expiry time, and matched professional.

**consultation_offers:** tracks each professional offered an immediate request, response, ordering, and expiry. Enforce at most one accepted professional per request.

## 3. Scheduling

**appointments:** future bookings. Suggested fields: patient, professional, start/end timestamps, timezone, mode, appointment status, cancellation metadata, and source request.

Protect against overlapping reservations for the same professional using database-level constraints or transactional locking.

## 4. Consultation and clinical records

**consultations:** communication sessions, including patient, professional, appointment or immediate request, room reference, status, start/end times, and mode.

**consultation_participants:** explicit participant membership and access scope for consultation resources.

**consultation_messages:** appointment-scoped messages, sender, content, message type, sent time, and edit/delete metadata where permitted.

**clinical_encounters:** structured clinical record. Suggested fields: patient, responsible professional, consultation, status, presenting concern, symptoms, relevant findings, assessment, diagnosis, plan, follow-up, signed/finalized timestamps, and amendment linkage.

**clinical_documents:** patient-accessible reports and generated documents. Store private object references, document type, encounter, version, issuer, and publication state. Never store publicly accessible URLs.

**prescriptions and prescription_items:** separate prescription header from medication instructions. Include prescriber, patient, encounter, issue date, status, drug, strength, dosage, route, frequency, duration, quantity, and directions as appropriate. Future pharmacy integration can reference these instructions without being required for MVP.

**test_requests:** professional-issued laboratory or diagnostic requests linked to patient and encounter. Fulfilment and result ingestion belong to later integrations.

## 5. Supporting records

- **notifications:** recipient, type, payload reference, delivery channel, status, retry count, and timestamps.
- **consents:** purpose, notice/version, action, timestamp, and withdrawal where applicable.
- **audit_events:** actor, action, resource type/id, timestamp, request context, and outcome. Avoid duplicating sensitive clinical content in logs.
- **admin_user_roles:** privileged reviewer roles granted only through a trusted operational process.

## 6. Relationship overview

- Auth user 1:1 profile.
- Profile 1:0..1 patient profile.
- Profile 1:0..1 professional profile.
- Professional profile 1:many credentials and availability records.
- Patient profile 1:many immediate requests and appointments.
- Immediate request 1:many offers, with at most one accepted offer.
- Appointment 0..1:1 consultation, depending on cancellation/rescheduling rules.
- Consultation 1:many participants and messages.
- Consultation 0..many clinical encounters only if the workflow explicitly supports multiple records; otherwise use one primary encounter and amendments.
- Clinical encounter 1:many documents, prescriptions, and test requests.

## 7. Modelling rules

1. Never combine appointment, consultation, and clinical encounter into one overloaded row.
2. Preserve finalized record history. Use amendments or addenda, not silent overwrites.
3. Store UTC timestamps and the applicable timezone identifier.
4. Use foreign keys and database constraints for critical relationships.
5. Use database-generated identifiers; do not expose sequential IDs for sensitive resources.
6. Apply archival only where retention rules permit. Confirm legal retention requirements before implementation.
7. Every exposed table needs explicit Row Level Security and unauthorized-access tests.
