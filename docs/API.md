# API and Service Contracts

The first authenticated API increment now resolves Managed Better Auth identities into HCP accounts and supports patient and general-doctor profile onboarding. Consultation and clinical routes remain planned, not implemented.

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

A new professional application is always created with pending_verification status. Public API requests cannot set a verified status, assign reviewer identity, or enable immediate consultation acceptance. Credential evidence upload and administrator review are not implemented yet.

## 5. Planned patient operations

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

## 6. Planned professional operations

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

## 7. Critical server operations

**Immediate request submission:** validate patient, intake, mode, and safety screening. Create request and start matching. Matching rules are never client authority.

**Offer acceptance:** acceptance is atomic. If two professionals attempt to accept the same request, only one succeeds; the other receives a conflict response.

**Appointment reservation:** recheck the slot in a transaction and reserve only if it remains available. A stale slot displayed in the app is not sufficient. The database rejects overlapping active reservations.

**Video token issuance:** check consultation participation and current access, then return a short-lived token. The LiveKit API secret never reaches a frontend.

**Encounter finalization:** check responsible professional and permissions, validate required fields, record who finalized and when, and prevent silent mutation after finalization. Corrections use an auditable amendment workflow.

## 8. Error conventions

Use stable codes such as UNAUTHENTICATED, ACCOUNT_LINK_REQUIRED, FORBIDDEN, VALIDATION_FAILED, SLOT_UNAVAILABLE, REQUEST_ALREADY_ASSIGNED, REQUEST_EXPIRED, PROFESSIONAL_UNAVAILABLE, CONSULTATION_NOT_ACCESSIBLE, ENCOUNTER_ALREADY_FINALIZED, and RATE_LIMITED.

Messages must not reveal whether another patient's private record exists.

## 9. Audit events

The API persists metadata-only audit events for account creation, patient profile creation and updates, doctor application submission, and professional profile updates. Audit writes are part of the corresponding database transaction. Event metadata records changed field names or workflow state only; it must never contain symptoms, clinical notes, passwords, tokens, or raw credential evidence.

The audit_events table is created by the initial schema migration. Audit coverage for authentication recovery, administrator verification, appointments, consultations, and clinical record access must be added with those workflows.

## 10. Realtime events

Realtime events may notify clients about request status, appointment changes, consultation presence, and new messages. Treat events as hints to refresh authoritative data. Re-check access on subscriptions and data retrieval.
