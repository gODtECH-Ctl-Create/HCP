# HCP API

**Status:** The backend supports authentication and profile APIs, doctor availability and verification management, Consult Now requests with initial matching and background queue retries, and future appointment booking. Actual chat/video transport and clinical encounter workflows remain planned.

## Runtime

- Fastify 5 with TypeScript.
- Neon PostgreSQL through the standard `pg` driver.
- Neon Managed Better Auth for identity.
- Native Node.js Ed25519 verification against Managed Auth JWKS.
- Zod for request and environment validation.
- Helmet security headers, explicit CORS origin allow-list, and global rate limiting.
- Node.js 22 or newer.

## Run locally

1. Copy the root `.env.example` to `.env`.
2. Set `DATABASE_URL` to the Neon development branch pooled connection string.
3. Set `MIGRATION_DATABASE_URL` to the direct, unpooled development branch connection string for schema migrations.
4. Set `NEON_AUTH_BASE_URL` and `NEON_AUTH_JWKS_URL` to the development branch values in Neon.
5. Set `CORS_ALLOWED_ORIGINS` to the patient and professionals web origins.
6. From the repository root, run `pnpm install`.
7. Run `pnpm --filter @hcp/api dev` to start the API.
8. In a separate process, run `pnpm --filter @hcp/api worker` to start the consultation dispatcher.

The API listens on port 4000 by default. The dispatcher polls every five seconds and processes up to 20 queued requests per cycle. Run it as a separate long-lived process/service. Both processes use the same environment-specific `DATABASE_URL`. Never commit real environment files, auth secrets, database credentials, or patient data.

## Authentication contract

The API accepts an `Authorization: Bearer` header containing a short-lived Managed Better Auth JWT.

The verifier checks the EdDSA signature against the configured JWKS, issuer, audience, expiry, and verified email claim. The API never trusts client-supplied user IDs or user role claims.

All `/v1/*` routes fail closed if auth is not configured. A missing or invalid bearer token receives HTTP 401. A missing auth configuration or unavailable signing-key service receives HTTP 503. This keeps an authentication-provider outage distinct from an invalid user token.

## Implemented routes

| Method | Route | Purpose |
| --- | --- | --- |
| GET | /health/live | Process liveness |
| GET | /health/ready | Database readiness |
| GET | /v1/me | Resolve authenticated identity to HCP account and profile status |
| POST | /v1/patient/profile | Create own patient profile |
| GET | /v1/patient/profile | Read own patient profile |
| PATCH | /v1/patient/profile | Update own patient profile |
| POST | /v1/professional/profile | Submit general-doctor application |
| GET | /v1/professional/profile | Read own professional application |
| PATCH | /v1/professional/profile | Update own bio and consultation modes |
| GET | /v1/professional/availability | Read own weekly schedule and future exceptions |
| PUT | /v1/professional/availability | Replace own weekly schedule |
| POST | /v1/professional/availability/exceptions | Add own leave, break, unavailable, or extra-availability window |
| DELETE | /v1/professional/availability/exceptions/:exceptionId | Delete own exception |
| PATCH | /v1/professional/accepting-status | Toggle immediate acceptance when verified, currently available, and under capacity |
| GET | /v1/admin/professionals/pending-verification | List pending doctor credentials for authorized reviewers |
| PATCH | /v1/admin/professionals/:professionalUserId/credentials/:credentialId/review | Review a pending credential |
| POST | /v1/consultation-requests | Submit a Consult Now intake and create a request |
| GET | /v1/consultation-requests/:requestId | Read own consultation request status |
| GET | /v1/professional/requests | List active offers for the authenticated doctor |
| POST | /v1/professional/requests/:requestId/accept | Accept an offer and create a communication session record |
| POST | /v1/professional/requests/:requestId/decline | Decline an active offer |
| GET | /v1/doctors | List verified general doctors |
| GET | /v1/doctors/:professionalUserId/slots | Search future appointment slots |
| POST | /v1/appointments | Revalidate and reserve a future appointment |
| GET | /v1/appointments | List patient appointments |
| GET | /v1/professional/appointments | List doctor appointments |

Doctor applications always begin in `pending_verification`. Public endpoints cannot set verification status or enable immediate consultation acceptance. Admin reviewer access is controlled by the trusted `admin_user_roles` table; there is no public role-grant endpoint. Credential approval returns `CREDENTIAL_EVIDENCE_REQUIRED` until a private evidence upload is linked.

## Identity mapping

The first authenticated API request creates an internal HCP account and maps the Managed Better Auth subject through `user_identities`. Existing accounts are not auto-linked merely because their email matches. An existing unmapped email returns `ACCOUNT_LINK_REQUIRED` and must go through a trusted recovery process.

## Consult Now dispatch

The API creates the request and makes an initial offer to one eligible, verified general doctor. If no doctor is immediately available, the request remains queued.

The separate dispatcher:

- expires offers after their response window;
- returns still-valid requests to the queue after a doctor declines or an offer expires;
- offers the request to the next eligible doctor who has not already received it;
- re-checks verification, consultation mode, accepting status, current availability, exceptions, and capacity;
- expires requests at their overall matching deadline;
- uses PostgreSQL row locks and `SKIP LOCKED` so multiple worker instances can share the queue safely.

The current request deadline is ten minutes and each offer lasts 90 seconds. These are operational defaults, not a promise that a doctor will be available. Requests do not loop back to the same doctor after that doctor has received an offer. A request with no remaining eligible doctors stays queued until its deadline.

Matching routes requests; it is not diagnosis, clinical triage, or emergency dispatch. The patient receives urgent-care guidance for possible emergencies.

## Migrations and environments

Migration files are immutable once recorded in `hcp_schema_migrations`. Apply migrations to Neon development first, verify the result, and obtain separate approval before applying them to production. PR merges do not automatically migrate production.

Migration `0005_reliable_consultation_dispatch.sql` reconciles request assignments with active offers, adds a partial unique index that prevents more than one active offer per request, and adds an index for queued dispatch work. The worker must not be started against a database until migration 0005 has been applied there.

Before applying migration 0005, confirm that it has not already been recorded:

```sql
SELECT version
FROM hcp_schema_migrations
WHERE version = '0005_reliable_consultation_dispatch';
```

Review current offer/request inconsistencies before applying it:

```sql
SELECT
  cr.id AS request_id,
  cr.request_status,
  cr.assigned_professional_user_id,
  count(co.id) FILTER (WHERE co.offer_status = 'offered') AS active_offer_count,
  array_agg(co.professional_user_id ORDER BY co.offered_at, co.id)
    FILTER (WHERE co.offer_status = 'offered') AS active_offer_doctors
FROM consultation_requests cr
LEFT JOIN consultation_offers co ON co.request_id = cr.id
GROUP BY cr.id
HAVING
  (cr.request_status = 'offered' AND (
    count(co.id) FILTER (WHERE co.offer_status = 'offered') <> 1
    OR cr.assigned_professional_user_id IS DISTINCT FROM
      (array_agg(co.professional_user_id ORDER BY co.offered_at, co.id)
        FILTER (WHERE co.offer_status = 'offered'))[1]
  ))
  OR (cr.request_status <> 'offered'
      AND count(co.id) FILTER (WHERE co.offer_status = 'offered') > 0);
```

After applying migration 0005, both checks below must return zero:

```sql
SELECT count(*) AS active_offers_on_non_offered_requests
FROM consultation_offers co
JOIN consultation_requests cr ON cr.id = co.request_id
WHERE co.offer_status = 'offered'
  AND cr.request_status <> 'offered';

SELECT count(*) AS inconsistent_offered_requests
FROM consultation_requests cr
WHERE cr.request_status = 'offered'
  AND (
    (SELECT count(*)
     FROM consultation_offers co
     WHERE co.request_id = cr.id
       AND co.offer_status = 'offered') <> 1
    OR cr.assigned_professional_user_id IS DISTINCT FROM (
      SELECT co.professional_user_id
      FROM consultation_offers co
      WHERE co.request_id = cr.id
        AND co.offer_status = 'offered'
      ORDER BY co.offered_at, co.id
      LIMIT 1
    )
  );
```

Only after these checks pass should the dispatcher be started in development. Do not run these migration commands against production without separate release approval.

## Audit events

Audit events contain metadata only. The dispatcher records system-initiated offer dispatch with a null actor and the patient as the subject. Never place symptoms, clinical notes, passwords, tokens, or raw credential evidence in audit metadata.

## Still to implement

- Secure private credential evidence upload and reviewer attachment retrieval.
- Actual real-time chat transport and video room/token integration.
- Consultation room lifecycle, presence, reconnect, cancellation, and timeout handling.
- Clinical encounters, notes, prescriptions, test requests, and reports.
- Appointment and consultation notifications.
- Browser-based sign-up, email verification, sign-in, and end-to-end tests once the patient and professionals web apps exist.
- Expand audit coverage to authentication recovery, administrator verification, appointments, consultations, and clinical record access.
- Production security and privacy hardening, including independent authorization review.

Never use real patient data in development.
