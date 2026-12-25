# System Architecture

## 1. Product and delivery model

HCP is a web-only platform for the first release. Every user category accesses HCP through a web application in a browser. There are no native Android/iOS apps in the current delivery scope.

The user experiences are separate applications with layouts optimized for their work:

- **Patient web app:** mobile-first, responsive interface for patients using phones, tablets, or desktops.
- **Medical professionals web app:** desktop-first, wide workspace for doctors managing queues, schedules, consultations, patient context, and clinical documentation. Essential workflows remain usable on tablets and phones.
- **Future provider web apps:** pharmacy, laboratory, hospital, nursing/home-care, and other provider experiences will also be browser-based when those modules are approved.

Each application may be independently deployed, but all use one shared backend and the same authoritative data and authorization rules. A future native app may be considered separately, but it is not an assumption or dependency in the current roadmap.

## 2. Technology decisions

| Concern | Current choice | State |
| --- | --- | --- |
| Patient web app | Next.js responsive web app | First-release direction |
| Professionals web app | Next.js desktop-first responsive web app | First-release direction |
| Future provider experiences | Separate browser-based web apps | Later phases |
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

## 3. Application experience boundaries

### Patient web app

Mobile-first and responsive. It owns patient-facing pages, intake forms, appointment booking, consultation access, and medical-document views. Patients must be able to use it through a browser without installing an application.

### Medical professionals web app

Desktop-first with a wider workspace. Prioritize:
- information-dense but readable patient and appointment views;
- clear consultation queue and status visibility;
- schedule/calendar management;
- consultation workspace with patient context alongside notes where screen width permits;
- structured clinical documentation;
- keyboard-friendly interactions and accessible controls.

Do not make desktop the only usable screen size. Doctors may need to check a request or schedule from a tablet or phone. On narrow screens, simplify the layout and prioritize essential tasks rather than shrinking a desktop dashboard.

### Future provider web apps

Every future provider category gets a role-appropriate web experience, not a shared generic dashboard with unrestricted access. Pharmacy, laboratory, hospital, nursing/home-care, and other modules remain future scope. Their navigation and capabilities depend on verified organization/professional credentials and permitted scope.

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

Client applications must never receive a privileged database credential or make authoritative writes directly to Neon. Keep API contracts independent of browser-specific mechanics.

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

Do not force all UI into a shared package. Keep browser UI in each web application.

## 10. Deployment

Deploy the patient web app, professionals web app, future provider web apps, and backend independently. Use separate development, staging, and production environments. Keep environment-specific secrets outside GitHub. Review and deploy database migrations through controlled CI/CD. The development API must point only to the Neon development branch.

## 11. Guardrails

- All first-release user experiences are web applications.
- No native app or app-store release is a first-release dependency.
- No privileged database key in client code.
- No frontend-only authorization.
- No patient-record access based only on a supplied identifier.
- No client-side matching or slot authority.
- No mock authentication in a live environment.
- No real patient data in development fixtures or public demos.
- Future provider portals are not first-release dependencies.
