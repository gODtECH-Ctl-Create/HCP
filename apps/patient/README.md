# Patient Web Application

**Status:** first-release direction; implementation scaffold only.

## Purpose

Responsive patient-facing web application, proposed implementation: Next.js with TypeScript. Patients use it through a browser on desktop or mobile. Native Android and iOS applications are a later phase and are not being built now.

## First-release capabilities

- Account registration and sign-in.
- Patient profile and medical history.
- General doctor discovery.
- **Consult Now:** submit a short intake and be matched with a doctor currently accepting immediate requests. The patient does not choose a time.
- **Book Appointment:** submit intake, browse future availability, and reserve a future slot.
- Request/appointment tracking and notifications.
- Video and consultation-scoped chat.
- Consultation history, finalized reports, prescriptions, and test requests.

## User experience

- Mobile-first responsive design, accessible through a standard browser.
- Do not require installation to use the service.
- Consider Progressive Web App (PWA) installability only if it improves the web experience without delaying core workflows.
- Keep the experience suitable for later native-app parity, but do not build native screens in this phase.

## Boundaries

The app displays backend-authoritative states. It does not decide availability, matching, appointment reservation, professional permissions, or clinical finalization.

Use shared types and validation from packages. Keep patient browser UI in this app. Never embed service-role keys, LiveKit API secrets, or other privileged credentials.
