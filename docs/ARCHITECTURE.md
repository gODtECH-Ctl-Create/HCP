# System Architecture

## 1. Architectural shape

HCP is a web-first monorepo with independently deployable applications and one authoritative backend.

- **apps/patient:** responsive patient-facing web application for the first release.
- **apps/professionals:** separate medical professionals web portal.
- **backend/api:** dedicated TypeScript API shared by both applications and future native clients.

Both applications are browser-based initially. A native Android and iOS patient app is a later phase and will reuse the same backend.
- **backend/api/migrations:** versioned PostgreSQL schema migrations.
- **packages:** shared, framework-agnostic contracts and selectively reusable UI.

Pharmacy, laboratory, and hospital portals are future modules, not first-release dependencies.

## 2. Technology decisions

| Concern | Current choice | State |
| --- | --- | --- |
| Patient app | Next.js responsive web app | First-release direction |
| Professionals portal | Next.js web app | First-release direction |
| Future patient mobile app | Expo + React Native | Later phase; not being built now |
| Monorepo | pnpm workspaces + Turborepo | Scaffolded |
| API | Fastify 5 + TypeScript | Initial scaffold committed on feature branch |
| Database | Neon PostgreSQL 18 | Development branch provisioned |
| Authentication | Provider-neutral identity mapping | Provider not selected or enabled |
| Authorization | Server-side checks + least-privilege database role | Design and implementation pending |
| Chat/realtime | To be selected | Not enabled |
| Video | LiveKit | Not connected |
| Clinical documents | Private object storage with signed access | Provider and policies pending |
| Notifications | Provider to be selected | Not connected |

The database is Neon. Supabase is not the active database or authentication choice for this implementation.

## 3. Runtime boundaries

### Patient application

Owns patient-facing pages, forms, and browser interaction. Build responsive layouts for mobile and desktop browsers. A Progressive Web App (PWA) install experience may be considered, but it is not required for the first release. It must not decide doctor eligibility, matching, appointment acceptance, clinical permissions, or report finalization.

### Professionals portal

Owns doctor-facing workflows. It may access only patient data needed for an assigned or otherwise authorized care relationship. Knowing a patient identifier does not grant access.

### Backend API

The Fastify API is the only application-facing entry point for protected business operations. It is authoritative for:
- identity-to-profile mapping;
- professional verification and scope;
- availability and capacity;
- immediate request matching and offer expiry;
- appointment slot reservation;
- consultation state transitions;
- clinical record ownership and finalization;
- prescription and test-request creation;
- LiveKit token generation;
- audit events and notifications.

Client applications must never receive a privileged database credential or make authoritative writes directly to Neon. Keep API contracts independent of browser-specific mechanics so a future native app can use the same business logic.

## 4. Domain modules

1. Identity and profiles.
2. Professional onboarding and verification.
3. Availability and scheduling.
4. Patient intake and safety screening.
5. Immediate consultation matching.
6. Appointments.
7. Consultations and communications.
8. Clinical encounters and documents.
9. Prescriptions and test requests.
10. Notifications.
11. Audit, consent, and operational controls.

Each module owns its routes, schemas, application services, and repositories. Cross-module work should use explicit service interfaces and database transactions where consistency is required.

## 5. Consult Now matching

The patient submits intake and chooses video or chat. The server checks safety-screening results, then finds professionals who are:
- verified and active;
- authorized for the requested consultation category;
- currently accepting immediate requests;
- within configured working availability;
- below active consultation/request capacity;
- not on break, leave, or otherwise blocked.

The backend creates the request and offers it using a defined policy, such as least-loaded eligible doctor or sequential/batched offers. Acceptance is atomic. Only one doctor can win a request. Offer timeout, decline, cancellation, and no-match states are explicit.

Availability is not the same as capacity. A doctor may have published working hours but be occupied or temporarily unavailable.

Matching routes requests. It does not diagnose, make clinical decisions, or replace professional triage.

## 6. Book Appointment

The patient requests future availability. The server returns bookable slots derived from schedules, exceptions, existing appointments, and capacity rules.

Slot reservation must be protected by database constraints and a transaction. The development schema includes PostgreSQL exclusion constraints to prevent overlapping active bookings for both the professional and patient. Client checks alone cannot prevent double booking.

Store event timestamps in UTC and retain the relevant IANA timezone for display and daylight-saving handling.

## 7. Separate appointment, consultation, and clinical encounter

- **Appointment:** scheduled booking or reserved time.
- **Immediate request:** request to be matched now; not a future slot.
- **Consultation:** communication session between patient and professional.
- **Clinical encounter:** structured clinical record arising from care.
- **Clinical documents:** finalized reports, prescriptions, and test requests.

An ended call does not automatically mean the clinical record is complete.

## 8. Video and chat

For video, the backend verifies consultation membership and issues short-lived LiveKit tokens. API secrets remain server-side. Use distinct rooms or scoped identities per consultation.

For chat, each message belongs to a consultation. Realtime subscriptions and database reads must check that the signed-in user is a participant with current access. Select a chat transport only after access-control and retention requirements are validated.

Do not record video or audio by default. Any future recording feature requires lawful-basis review, informed consent, access controls, retention policy, and visible recording status.

## 9. Shared packages

- **@hcp/shared-types:** domain types and API response contracts.
- **@hcp/validation:** shared validation schemas.
- **@hcp/ui:** reusable components only where design and platform semantics genuinely overlap.
- **@hcp/utilities:** framework-agnostic helpers.

Do not force all UI into a shared package. Keep browser UI in each web application. If a native app is introduced later, share domain contracts and validation rather than forcing browser components into React Native.

## 10. Deployment

Deploy patient web app, professionals portal, and backend independently. Use separate development, staging, and production environments. Keep environment-specific secrets outside GitHub. Review and deploy database migrations through controlled CI/CD. The development API must point only to the Neon development branch.

## 11. Guardrails

- No privileged database key in client code.
- No frontend-only authorization.
- No patient-record access based only on a supplied identifier.
- No client-side matching or slot authority.
- No mock authentication in a live environment.
- No real patient data in development fixtures or public demos.
- No future provider portal required by the first release.
- Web-first must not become web-only backend design.
