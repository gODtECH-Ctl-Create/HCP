# Medical Professionals Portal

**Status:** planned application; documentation scaffold only.

## Purpose

Web dashboard for verified medical professionals. The first release activates the general doctor experience.

## First-release capabilities

- Professional account and credential verification status.
- Dashboard summary and consultation queue.
- Recurring availability, breaks, leave, and immediate accepting status.
- Immediate request accept/decline.
- Future appointment management.
- Authorized patient context and relevant medical history.
- Video and consultation-scoped chat.
- Clinical encounter notes, assessment, and treatment plan.
- Prescriptions and test requests.
- Encounter finalization and consultation report.

## Role-aware expansion

The portal should support role- and scope-specific navigation and permissions over time. Nurses, therapists, and other practitioner categories may use this portal later, but must not receive doctor-only capabilities by default. Scope must be tied to verified credentials and applicable professional rules.

The frontend is not the authorization boundary. Backend services enforce access to patients, consultations, records, and clinical actions.
