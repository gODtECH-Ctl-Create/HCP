# Medical Professionals Web Application

**Status:** first-release direction; implementation scaffold only.

## Purpose

A desktop-first, responsive browser application for verified medical professionals. The first release activates the general doctor experience. The interface is optimized for wider desktop screens because doctors work with multiple related information areas, queues, schedules, and clinical records.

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

## Desktop-first interface requirements

- Use available desktop width for a clear multi-panel workspace.
- Provide a persistent or easily accessible navigation structure.
- Keep consultation queue and schedule overview easy to scan.
- Use readable tables and structured clinical forms rather than cramped cards for every data type.
- Where useful, show patient context beside the active consultation or clinical notes.
- Support keyboard navigation and accessible focus states.
- Avoid excessively dense screens: clinical information must remain readable and clearly grouped.

## Responsive fallback

The application remains a web app and should still work on tablets and phones. On smaller screens, prioritize request alerts, schedule review, and essential actions. Do not simply compress the desktop workspace into a narrow viewport.

## Role-aware expansion

The same web platform may later support nurses, therapists, and other practitioner categories through role- and scope-specific navigation and permissions. These professionals have different responsibilities and legal scopes; do not give them doctor-only capabilities by default. Scope must be tied to verified credentials and applicable professional rules.

The frontend is not the authorization boundary. Backend services enforce access to patients, consultations, records, and clinical actions.
