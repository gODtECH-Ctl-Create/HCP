# API and Service Contracts

The authenticated API resolves Managed Better Auth identities into HCP accounts and supports patient and general-doctor onboarding, doctor management, Consult Now requests, reliable queue dispatch, and future appointment booking. Clinical encounter, messaging, and video provider workflows remain planned.

## 1. General rules

- Protected routes require a verified Managed Better Auth bearer JWT.
- The API validates token signature, issuer, audience, expiry, and verified email.
- Backend derives actor identity from the verified token; never trust a client-supplied actor ID.
- HCP maps the identity provider subject to an internal account ID.
- Existing unmapped accounts are not auto-linked by matching email.
- Validate all requests server-side.
- Return stable typed response envelopes and predictable error codes.
- Never include privileged secrets or internal provider tokens in responses.

## 2. Implemented operational and identity routes

| Method | Route | Purpose |
| --- | --- | --- |
| GET | /health/live | Process liveness; does not query Neon |
| GET | /health/ready | Checks that the API can reach PostgreSQL |
| GET | /v1/me | Resolve the authenticated identity to an HCP account and profile status |

All /v1 routes require a bearer token. They return HTTP 503 if authentication is not configured or the signing-key service is unavailable, and HTTP 401 if the token is missing, invalid, or expired.

## 3. Implemented patient profile routes

| Method | Route | Purpose |
| --- | --- | --- |
| POST | /v1/patient/profile | Create the authenticated user's patient profile |
| GET | /v1/patient/profile | Read the authenticated user's patient profile |
| PATCH | /v1/patient/profile | Update the authenticated user's patient profile |

The API derives the patient user ID from the verified identity. A request cannot create or modify another user's profile by submitting an ID.

## 4. Implemented professional profile routes

| Method | Route | Purpose |
| --- | --- | --- |
| POST | /v1/professional/profile | Submit a general-doctor application |
| GET | /v1/professional/profile | Read the authenticated user's own professional profile and submitted credential metadata |
| PATCH | /v1/professional/profile | Update biography and consultation modes |

A new professional application is always created with pending_verification status. Public API requests cannot set a verified status, assign reviewer identity, or enable immediate consultation acceptance. Credential review is restricted to users with a trusted professional_verifier or platform_admin role. A credential cannot be approved until secure evidence has been uploaded and linked.

## 5. Implemented doctor management routes

| Method | Route | Purpose |
| --- | --- | --- |
| GET | /v1/professional/availability | Read the authenticated doctor's active weekly schedule and future exceptions |
| PUT | /v1/professional/availability | Replace the doctor's active recurring weekly schedule transactionally |
| POST | /v1/professional/availability/exceptions | Add leave, break, unavailable, or extra-availability window |
| DELETE | /v1/professional/availability/exceptions/{exceptionId} | Delete an exception belonging to the authenticated doctor |
| PATCH | /v1/professional/accepting-status | Enable or disable immediate request acceptance; enabling requires verification, current availability, and remaining capacity |
| GET | /v1/admin/professionals/pending-verification | List pending general-doctor credentials for authorized reviewers |
| PATCH | /v1/admin/professionals/{professionalUserId}/credentials/{credentialId}/review | Approve or reject a pending credential with a required review note |

Weekly schedule replacement deactivates previous rules rather than deleting history. Windows cannot overlap for the same weekday and effective dates. Each schedule uses one valid IANA timezone. Overnight shifts must be split across weekdays because a single rule cannot cross midnight.

Immediate accepting status is only a doctor's preference flag. The Consult Now matching service must re-check verification, schedule, exceptions, active load, and capacity at offer time. Enabling the flag does not reserve capacity or guarantee a request.

Reviewer roles live in `admin_user_roles` and are never granted through public API routes. No reviewer is pre-seeded. Initial role grants must be performed through a trusted operational process. Verification is deliberately blocked with `CREDENTIAL_EVIDENCE_REQUIRED` until secure credential evidence storage is implemented and linked.


## 6. Implemented consultation and appointment routes

| Method | Route | Purpose |
| --- | --- | --- |
| POST | /v1/consultation-requests | Submit a Consult Now intake and create a matching request |
| GET | /v1/consultation-requests/{requestId} | Read the authenticated patient's request status |
| GET | /v1/professional/requests | List active offers for the authenticated doctor |
| POST | /v1/professional/requests/{requestId}/accept | Atomically accept an offer and create a communication session |
| POST | /v1/professional/requests/{requestId}/decline | Decline an active offer |
| GET | /v1/doctors | List verified general doctors and supported consultation modes |\n| GET | /v1/doctors/{professionalUserId}/slots | Search advisory future appointment slots |
| POST | /v1/appointments | Revalidate and reserve a future appointment |
| GET | /v1/appointments | List the authenticated patient's appointments |\n| GET | /v1/professional/appointments | List appointments belonging to the authenticated doctor |

Consult Now accepts patient-entered intake only. Matching is not diagnosis, clinical triage, or emergency dispatch. The API makes an initial offer to one eligible verified doctor. A separate dispatcher expires stale offers, returns requests to the queue, and offers each request to the next eligible doctor who has not already received it. Requests expire at their overall matching deadline. If no eligible doctor is available, the request remains queued until a doctor becomes eligible or the deadline is reached. The dispatcher uses row locks with SKIP LOCKED so multiple worker instances can share the queue safely. The API returns emergency guidance; possible emergencies must be directed to urgent local care.

Offer acceptance rechecks verification, accepting status, schedule, exceptions, and capacity in a transaction. Session creation does not create or finalize a clinical encounter. Slot discovery is advisory; booking revalidates the schedule and relies on database exclusion constraints to prevent overlapping reservations.

## 7. Planned patient operations

| Operation | Purpose |
| --- | --- |
| POST /v1/consultation-requests | Submit Consult Now request and intake |
| GET /v1/consultation-requests/{id} | Get own request status |
| GET /v1/doctors | Browse eligible verified doctors |
| GET /v1/availability | Search future bookable slots |
| POST /v1/appointments | Reserve a future slot |
| GET /v1/appointments | List own appointments |
| POST /v1/consultations/{id}/join-token | Request scoped video token |
| GET /v1/consultations/{id}/messages | Read authorized chat history |
| GET /v1/patient/records | List records shared with patient |
| GET /v1/patient/documents/{id} | Obtain authorized document access |

## 8. Planned professional operations

| Operation | Purpose |
| --- | --- |
| GET /v1/professional/dashboard | Summary for authenticated professional |
| PUT /v1/professional/availability | Manage recurring availability |
| POST /v1/professional/availability/exceptions | Add leave, breaks, or exceptions |
| PATCH /v1/professional/accepting-status | Toggle immediate request acceptance after verification |
| GET /v1/professional/requests | List offered requests |
| POST /v1/professional/requests/{id}/accept | Atomically accept an offer |
| POST /v1/professional/requests/{id}/decline | Decline an offer |
| GET /v1/professional/appointments | List authorized appointments |
| GET /v1/professional/patients/{id}/context | Access patient context for an authorized care relationship |
| POST /v1/consultations/{id}/join-token | Request scoped video token |
| POST /v1/encounters | Create clinical encounter draft |
| PATCH /v1/encounters/{id} | Update authorized draft |
| POST /v1/encounters/{id}/finalize | Finalize encounter |
| POST /v1/encounters/{id}/prescriptions | Create prescription |
| POST /v1/encounters/{id}/test-requests | Create test request |

## 9. Critical server operations

**Immediate request submission:** validate patient, intake, mode, and safety screening. Create the request and attempt the initial offer. The dispatcher then handles queued requests, expired offers, retries, and request deadlines. Matching rules are never client authority.

**Offer acceptance:** acceptance is atomic. If two professionals attempt to accept the same request, only one succeeds; the other receives a conflict response.

**Appointment reservation:** recheck the slot in a transaction and reserve only if it remains available. A stale slot displayed in the app is not sufficient. The database rejects overlapping active reservations.

**Video token issuance:** check consultation participation and current access, then return a short-lived token. The LiveKit API secret never reaches a frontend.

**Encounter finalization:** check responsible professional and permissions, validate required fields, record who finalized and when, and prevent silent mutation after finalization. Corrections use an auditable amendment workflow.

## 10. Error conventions

Use stable codes such as UNAUTHENTICATED, ACCOUNT_LINK_REQUIRED, FORBIDDEN, VALIDATION_FAILED, SLOT_UNAVAILABLE, REQUEST_ALREADY_ASSIGNED, REQUEST_EXPIRED, PROFESSIONAL_UNAVAILABLE, CONSULTATION_NOT_ACCESSIBLE, ENCOUNTER_ALREADY_FINALIZED, and RATE_LIMITED.

Messages must not reveal whether another patient's private record exists.

## 11. Audit events

The API persists metadata-only audit events for account creation, patient profile creation and updates, doctor application submission, professional profile updates, weekly availability replacement, availability exception creation/deletion, immediate accepting-status changes, professional credential review decisions, and consultation offer dispatch. Dispatch events use a null actor to identify a system-initiated operation. Event metadata records workflow identifiers and state only; it must never contain symptoms, clinical notes, passwords, tokens, or raw credential evidence.

The audit_events table is created by the initial schema migration. Audit coverage for authentication recovery, administrator verification, appointments, consultations, and clinical record access must be added with those workflows.

## 12. Background dispatcher\n\nRun the dispatcher as a separate long-lived worker using `pnpm --filter @hcp/api worker`. It uses the same development or production `DATABASE_URL` as the API and polls every five seconds, processing up to 20 queued requests per cycle. Deploy it as a separate process/service; do not expose a public endpoint to trigger dispatch. The migration adds a partial unique index that permits at most one active offer per request. Apply migration 0005 to the development database before starting the worker. Production migration and worker deployment require a separate release approval.\n\n## 13. Realtime events

Realtime events may notify clients about request status, appointment changes, consultation presence, and new messages. Treat events as hints to refresh authoritative data. Re-check access on subscriptions and data retrieval.
