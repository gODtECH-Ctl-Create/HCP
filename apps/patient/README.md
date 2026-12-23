# Patient App

**Status:** planned application; documentation scaffold only.

## Purpose

Patient-facing mobile application. Proposed implementation: Expo with React Native, subject to confirmation during application bootstrap.

## First-release capabilities

- Account registration and sign-in.
- Patient profile and medical history.
- General doctor discovery.
- **Consult Now:** submit a short intake and be matched with a doctor currently accepting immediate requests. The patient does not choose a time.
- **Book Appointment:** submit intake, browse future availability, and reserve a future slot.
- Request/appointment tracking and notifications.
- Video and consultation-scoped chat.
- Consultation history, finalized reports, prescriptions, and test requests.

## Boundaries

The app displays backend-authoritative states. It does not decide availability, matching, appointment reservation, professional permissions, or clinical finalization.

Use shared types and validation from packages. Keep mobile UI in this app. Never embed service-role keys, LiveKit API secrets, or other privileged credentials.
