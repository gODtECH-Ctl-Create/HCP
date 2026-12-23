# Delivery Roadmap

Ship a complete patient-to-doctor care journey before activating additional provider categories or fulfilment workflows.

## Phase 0 - Foundation and contracts

- [x] Initialize HCP monorepo documentation.
- [x] Establish workspace and folder boundaries.
- [x] Document product scope and architecture.
- [ ] Confirm final framework versions and deployment targets.
- [ ] Define development, staging, and production environments.
- [ ] Agree on review, branching, migration, and release conventions.

**Exit:** repository conventions and technical contracts are approved.

## Phase 1 - Identity and profiles

- [ ] Patient registration, sign-in, and profile.
- [ ] Professional registration and profile.
- [ ] Credential submission and verification.
- [ ] Server-enforced roles and permissions.
- [ ] Audit event foundation.
- [ ] RLS policies and authorization tests.

**Exit:** test patient and verified test doctor can sign in and access only permitted data.

## Phase 2 - Availability and scheduling

- [ ] Recurring doctor availability.
- [ ] Breaks, leave, and availability exceptions.
- [ ] Live accepting status and active capacity.
- [ ] Patient intake form.
- [ ] Consult Now request creation and matching.
- [ ] Doctor offer acceptance and decline.
- [ ] Future slot search and atomic booking.
- [ ] Appointment notifications and tracking.

**Exit:** immediate requests reach one eligible doctor, and future slots cannot be double-booked.

## Phase 3 - Consultations

- [ ] Consultation room lifecycle.
- [ ] Video token issuance and room access.
- [ ] Appointment-scoped chat.
- [ ] Authorized patient context for doctor.
- [ ] Consultation state and presence updates.
- [ ] Failure, reconnect, cancellation, and timeout handling.

**Exit:** patient and doctor can complete a controlled video or chat session.

## Phase 4 - Clinical documentation

- [ ] Clinical encounter drafts.
- [ ] Structured notes and assessment.
- [ ] Finalization and amendment history.
- [ ] Prescriptions and prescription items.
- [ ] Test requests.
- [ ] Consultation report generation.
- [ ] Patient record and document views.

**Exit:** doctor finalizes a consultation and patient accesses authorized records.

## Phase 5 - Pilot readiness

- [ ] End-to-end tests across both apps.
- [ ] Security and access-control testing.
- [ ] Clinical workflow review.
- [ ] Privacy and legal review.
- [ ] Monitoring, backups, incident response, and support.
- [ ] Pilot onboarding and operational runbook.

**Exit:** limited pilot is approved. Real patient data may be considered only after all legal and operational approvals.

## Later phases

- Nursing and home-care workflows.
- Therapist and other professional experiences.
- Pharmacy portal and prescription fulfilment.
- Laboratory portal and test fulfilment.
- Hospital portal and integrations.
- Payments, insurance, and advanced operations as separately scoped products.
