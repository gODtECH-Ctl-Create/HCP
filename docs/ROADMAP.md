# Delivery Roadmap

Ship a complete browser-based patient-to-doctor care journey before activating additional provider categories or fulfilment workflows. Every current and future user-facing experience is a web application.

## Phase 0 - Foundation and contracts

- [x] Initialize HCP monorepo documentation.
- [x] Establish workspace and folder boundaries.
- [x] Document product scope and architecture.
- [x] Confirm web-only delivery direction for all first-release user categories.
- [ ] Confirm final framework versions and deployment targets.
- [ ] Define development, staging, and production environments.
- [ ] Agree on review, branching, migration, and release conventions.

**Exit:** repository conventions and technical contracts are approved.

## Phase 1 - Identity and profiles

- [ ] Patient registration, sign-in, and profile in the patient web app.
- [ ] Professional registration and profile in the professionals web app.
- [ ] Credential submission and verification.
- [ ] Server-enforced roles and permissions.
- [ ] Audit event foundation.
- [ ] Row Level Security (RLS) policies and authorization tests.

**Exit:** test patient and verified test doctor can sign in through a browser and access only permitted data.

## Phase 2 - Web application foundations

- [ ] Build responsive, mobile-first patient web shell.
- [ ] Build desktop-first professionals web shell with responsive fallback.
- [ ] Establish shared navigation, session handling, error states, and accessible UI patterns.
- [ ] Connect both applications to the shared backend API.

**Exit:** patient and doctor can sign in to their separate browser applications and reach role-appropriate dashboards.

## Phase 3 - Availability and scheduling

- [x] Recurring doctor availability.
- [x] Breaks, leave, and availability exceptions.
- [x] Live accepting status and active capacity.
- [ ] Patient intake form.
- [x] Consult Now request creation and initial matching.
- [x] Queue retry and offer-expiry dispatch.
- [x] Doctor offer acceptance and decline.
- [x] Future slot search and atomic booking.
- [ ] Appointment notifications and tracking.

**Exit:** immediate requests reach one eligible doctor, and future slots cannot be double-booked.

## Phase 4 - Consultations

- [ ] Consultation room lifecycle.
- [ ] Video token issuance and room access.
- [ ] Appointment-scoped chat.
- [ ] Authorized patient context for doctor.
- [ ] Consultation state and presence updates.
- [ ] Failure, reconnect, cancellation, and timeout handling.

**Exit:** patient and doctor can complete a controlled video or chat session in their web browsers.

## Phase 5 - Clinical documentation

- [ ] Clinical encounter drafts.
- [ ] Structured notes and assessment.
- [ ] Finalization and amendment history.
- [ ] Prescriptions and prescription items.
- [ ] Test requests.
- [ ] Consultation report generation.
- [ ] Patient record and document views.

**Exit:** doctor finalizes a consultation and patient accesses authorized records.

## Phase 6 - Pilot readiness

- [ ] End-to-end tests across both web apps.
- [ ] Security and access-control testing.
- [ ] Clinical workflow review.
- [ ] Privacy and legal review.
- [ ] Monitoring, backups, incident response, and support.
- [ ] Pilot onboarding and operational runbook.

**Exit:** limited pilot is approved. Real patient data may be considered only after all legal and operational approvals.

## Later phases

- Nursing and home-care web experience.
- Therapist and other professional web experiences.
- Pharmacy web portal and prescription fulfilment.
- Laboratory web portal and test fulfilment.
- Hospital web portal and integrations.
- Payments, insurance, and advanced operations as separately scoped products.

Native mobile applications are not on the current delivery roadmap. They can be reconsidered after the web platform is validated and there is a clear product case.
