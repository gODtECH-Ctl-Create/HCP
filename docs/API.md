# API and Service Contracts

Endpoint names are illustrative until implementation and versioning are approved.

## 1. General rules

- Protected routes require a verified authenticated identity.
- Backend derives actor identity from the verified session; never trust a client-supplied actor ID.
- Validate all requests server-side.
- Return stable typed response envelopes and predictable error codes.
- Use idempotency keys for retryable operations, especially request submission and appointment reservation.
- Paginate lists and avoid returning full clinical records by default.
- Never include privileged secrets or internal provider tokens in responses.

## 2. Patient operations

| Operation | Purpose |
| --- | --- |
| GET /v1/me | Current account and permitted profile |
| PATCH /v1/patient/profile | Update patient profile |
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

## 3. Professional operations

| Operation | Purpose |
| --- | --- |
| GET /v1/professional/dashboard | Summary for authenticated professional |
| PUT /v1/professional/availability | Manage recurring availability |
| POST /v1/professional/availability/exceptions | Add leave, breaks, or exceptions |
| PATCH /v1/professional/accepting-status | Toggle immediate request acceptance |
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

## 4. Critical server operations

**Immediate request submission:** validate patient, intake, mode, and safety screening. Create request and start matching. Matching rules are never client authority.

**Offer acceptance:** acceptance is atomic. If two professionals attempt to accept the same request, only one succeeds; the other receives a conflict response.

**Appointment reservation:** recheck the slot in a transaction and reserve only if it remains available. A stale slot displayed in the app is not sufficient.

**Video token issuance:** check consultation participation and current access, then return a short-lived token. The LiveKit API secret never reaches a frontend.

**Encounter finalization:** check responsible professional and permissions, validate required fields, record who finalized and when, and prevent silent mutation after finalization. Corrections use an auditable amendment workflow.

## 5. Error conventions

Use stable codes such as UNAUTHENTICATED, FORBIDDEN, VALIDATION_FAILED, SLOT_UNAVAILABLE, REQUEST_ALREADY_ASSIGNED, REQUEST_EXPIRED, PROFESSIONAL_UNAVAILABLE, CONSULTATION_NOT_ACCESSIBLE, ENCOUNTER_ALREADY_FINALIZED, and RATE_LIMITED.

Messages must not reveal whether another patient's private record exists.

## 6. Realtime events

Realtime events may notify clients about request status, appointment changes, consultation presence, and new messages. Treat events as hints to refresh authoritative data. Re-check access on subscriptions and data retrieval.
