# Product Requirements Document

## 1. Product summary

HCP is an unbranded healthcare access platform. The first release connects patients with verified general medical professionals through immediate or scheduled remote consultations.

HCP is web-only for the first release. Every user category accesses its experience through a browser. The first release has two separate web applications:
- **Patient Web Application:** mobile-first, responsive interface for phones, tablets, and desktops.
- **Medical Professionals Web Application:** desktop-first, wide workspace for doctors, with responsive support for essential tasks on smaller screens.

Both use one shared backend and one source of truth. Future pharmacy, laboratory, hospital, nursing/home-care, and other provider experiences will also be web applications when those modules are approved. Native Android and iOS apps are not part of the current roadmap.

## 2. Goals

1. Make the complete first-release experience accessible through a browser without app-store installation.
2. Let a patient request a consultation immediately without selecting a time.
3. Let a patient book a consultation for a future available time.
4. Match immediate requests to eligible doctors who are genuinely available.
5. Support video or chat consultations.
6. Give doctors a desktop-first workspace to review patient context and document care.
7. Return finalized reports, prescriptions, and test requests to patients.
8. Establish secure foundations for later provider web applications.

## 3. First-release exclusions

Native Android/iOS applications and app-store distribution are outside the current scope. No pharmacy ordering or fulfilment, laboratory fulfilment, hospital onboarding or management, nurse home-care bookings, therapist-specific workflows, insurance claims, payment settlement, or complete hospital management system.

Future directories do not imply that those services are in first-release scope.

## 4. Personas and access

**Patient:** uses a browser to manage a profile, submit intake, request or book a consultation, attend sessions, and view records shared with them.

**General doctor:** a verified medical professional who primarily uses a desktop-oriented browser dashboard to manage availability, receive requests, consult patients, document encounters, and issue clinical instructions within verified scope. Essential status and schedule tasks should remain usable on smaller screens.

**Platform operator:** a tightly controlled operational role for support, credential verification, safety escalation, and service administration. Operational access must not imply unrestricted access to clinical content.

## 5. Patient journeys

### 5.1 Consult Now

1. Patient opens the patient web application and chooses **General Doctor**, then **Consult Now**.
2. The app shows a short intake form. Account details already held are prefilled and not requested again.
3. Patient describes the main concern, symptoms, onset, severity, relevant history, allergies, and preferred mode (video or chat).
4. Patient submits the request.
5. The backend checks emergency warning answers. Emergency cases receive clear urgent-care guidance and are not left in the routine queue.
6. Matching identifies eligible doctors who are verified, accepting immediate requests, within capacity, and not already engaged.
7. The request is offered to one doctor or a controlled sequence/batch of eligible doctors. It is not accepted until a doctor accepts it.
8. Patient sees clear states such as submitted, screening, searching, waiting, matched, accepted, expired, or cancelled.
9. After acceptance, patient enters the consultation.

**The patient does not select a date or time in this flow.**

### 5.2 Book Appointment

1. Patient opens the patient web application and chooses **General Doctor**, then **Book Appointment**.
2. Patient completes the same core intake, with any extra scheduling details required.
3. Patient browses future availability and selects a published slot.
4. Backend atomically reserves the slot and prevents double booking.
5. Patient and doctor receive confirmation and reminders.
6. Appointment can be rescheduled or cancelled under the configured policy.
7. At the appointed time, both participants enter the consultation.

**The patient chooses a future time only in this flow.**

### 5.3 After consultation

Patient can access the finalized report, prescription, test request, follow-up plan, and consultation history. A document is not considered finalized until the responsible professional has reviewed and submitted it.

## 6. Doctor journeys

**Availability:** doctor sets working days, time windows, consultation duration, breaks, exceptions, leave, and whether they are accepting immediate requests. Published availability is distinct from live capacity.

**Incoming requests:** doctor views request context, accepts or declines, and sees queue or response deadlines. Acceptance is concurrency-safe.

**Consultation workspace:** doctor views permitted patient context, communicates by video or chat, records notes, adds an assessment, and creates prescriptions or test requests within authorized scope.

**Completion:** doctor reviews and finalizes the encounter. The platform generates a patient-accessible report and updates the lifecycle.

## 7. Interface requirements

### Patient web app
- Mobile-first and responsive.
- Must work in common mobile and desktop browsers without requiring installation.
- Clear, low-friction forms and consultation status.
- Accessible medical documents and readable report views.

### Medical professionals web app
- Desktop-first layout that takes advantage of wider screens.
- Dashboard with consultation queue, today's schedule, and important status indicators.
- Information-dense but readable patient and appointment tables.
- Calendar/schedule management.
- Consultation workspace that can place patient context and clinical notes side by side on wide screens.
- Structured notes, assessment, prescription, test request, and finalization flows.
- Keyboard-friendly interactions and accessible controls.
- Responsive fallback for tablets and phones, prioritizing essential actions rather than shrinking the desktop dashboard.

### Future provider web apps
- Separate web experience for each approved provider category.
- Role- and organization-aware navigation.
- Capabilities derived from verified professional or organization scope.
- No access to patient records merely because a user belongs to a provider category.

## 8. Core functional requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| PAT-01 | Patient registration, sign-in, and profile | Must |
| PAT-02 | Consult Now and Book Appointment paths | Must |
| PAT-03 | Intake with existing account data prefilled | Must |
| PAT-04 | Request and appointment status tracking | Must |
| PAT-05 | Video or chat consultation | Must |
| PAT-06 | View finalized reports and documents | Must |
| DOC-01 | Doctor registration and credential verification | Must |
| DOC-02 | Availability and live accepting status | Must |
| DOC-03 | Receive, accept, and decline immediate requests | Must |
| DOC-04 | Manage future appointments | Must |
| DOC-05 | Access authorized patient context | Must |
| DOC-06 | Document and finalize clinical encounters | Must |
| DOC-07 | Issue prescriptions and test requests | Must |
| SYS-01 | Backend matching and concurrency-safe booking | Must |
| SYS-02 | Notifications and reminders | Should |
| SYS-03 | Auditable access to sensitive records | Must |
| SYS-04 | Trusted server-side video token issuance | Must |

## 9. Core lifecycle states

**Immediate request:** submitted -> screening -> searching -> offered -> accepted -> in_consultation -> completed. Alternative states include cancelled, expired, no_match, and rejected. A declined offer may return to matching when policy allows.

**Scheduled appointment:** requested -> pending_confirmation -> confirmed -> checked_in -> in_consultation -> completed. Alternative states include cancelled, reschedule_requested, rescheduled, no_show, and expired.

**Consultation:** scheduled -> ready -> active -> ended -> finalized.

An ended video call does not automatically mean the clinical record is complete. The professional must review and finalize documentation.

## 10. Non-functional requirements

- Secure authentication and server-enforced authorization.
- Row Level Security on exposed database tables.
- No privileged secrets in client applications.
- Concurrency-safe slot reservation and request acceptance.
- Clear timezone handling and consistent timestamps.
- Accessible and understandable interfaces.
- Reliable notifications with retry and delivery tracking.
- Audit events for access and changes to sensitive records.
- Backups, recovery, monitoring, and incident response before production.

## 11. First-release success criteria

A test patient can use a browser to create an account, submit intake, request an immediate consultation, be matched with an available doctor, join a video or chat session, and receive the finalized report and any prescription or test request.

A test patient can also use a browser to select a future slot, reserve it without double booking, attend the appointment, and receive the resulting records.

A verified test doctor can use a desktop browser to manage availability, accept a request, consult a patient, complete clinical documentation, and finalize the encounter. Essential tasks must remain accessible on smaller screens.

Critical workflows must be tested with separate patient and doctor accounts, including unauthorized access attempts and race conditions.
