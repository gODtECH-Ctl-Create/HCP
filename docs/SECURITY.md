# Security, Privacy, and Clinical Safety Baseline

This is an engineering baseline, not legal advice or a compliance certification. Review implementation against the Nigeria Data Protection Act 2023, applicable health-professional requirements, and contractual obligations before live deployment.

## 1. Data classification

Treat patient identity, contact details, symptoms, medical history, consultation notes, diagnoses, prescriptions, test requests, and reports as sensitive health or personal data requiring strict protection.

Collect only information needed for stated care and operational purposes. Document the purpose and lawful basis for each category of processing.

## 2. Authentication and authorization

- Use a trusted identity provider and verified sessions.
- Derive user identity from the server-validated token.
- Assign patient, professional, and operator roles through trusted workflows.
- Verify credentials before enabling clinical capabilities.
- Enforce professional scope at service and database layers.
- Apply least privilege and deny access by default.
- A hidden button or frontend role check is not authorization.
- Knowing a patient ID does not grant access to their records.

## 3. Database and storage

- Enable Row Level Security on every exposed table.
- Write explicit select, insert, update, and delete policies.
- Test cross-patient and cross-professional access denial.
- Keep service-role and provider secrets server-side only.
- Use private storage buckets and short-lived authorized signed URLs.
- Protect backups, logs, exports, and staging data.
- Never use real patient data in development, demos, or seed files.

## 4. Clinical record integrity

- Record the responsible professional and relevant timestamps.
- Preserve finalized record history.
- Use amendments or addenda instead of silently overwriting finalized notes.
- Record source consultation and patient relationship.
- Separate draft notes from finalized patient-visible documents.
- Audit creation, access, updates, publication, and export of sensitive records.

## 5. Video and chat

- Issue video tokens from trusted server-side code after checking consultation membership.
- Use short-lived, room-scoped permissions.
- Enforce chat membership in database and realtime policies.
- Do not record sessions by default.
- If recording is introduced, implement informed consent, lawful-basis review, visible recording status, restricted access, retention controls, and deletion/hold procedures.

## 6. Intake and emergencies

The intake form collects context; it is not an automated diagnosis. It must not imply that the platform can safely assess every emergency.

Define and clinically review emergency warning questions, clear emergency instructions, escalation pathways, and local contact information before launch. The routine matching queue must not be presented as emergency care.

## 7. Audit and monitoring

Audit at minimum:
- authentication and account-security events;
- professional verification decisions;
- access to patient records;
- appointment and consultation assignment changes;
- creation, amendment, and finalization of clinical records;
- prescription and test-request events;
- document access and export;
- privileged administrative actions.

Logs should identify actor, action, resource, timestamp, and outcome without copying unnecessary clinical content. Protect audit logs from alteration and define retention.

## 8. Operational safeguards

Before production:
- complete a privacy impact assessment where required;
- publish clear privacy notices and consent flows;
- define retention and deletion schedules;
- establish incident response and breach notification procedures;
- assess vendors and data processors;
- configure backups and test restoration;
- perform security and authorization testing;
- establish support and clinical escalation procedures;
- separate development, staging, and production environments.

## 9. Release gate

Do not onboard real patients or process real clinical records until authentication, authorization, credential verification, RLS, audit logs, secure storage, clinical sign-off, privacy documentation, monitoring, and incident response are implemented and tested.
