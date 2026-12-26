# HCP API

**Status:** Initial backend foundation plus first authentication and account-profile endpoints. Consultation, scheduling, and clinical workflows are not implemented yet.

## Runtime

- Fastify 5 with TypeScript.
- Neon PostgreSQL through the standard pg driver.
- Neon Managed Better Auth for identity.
- Native Node.js Ed25519 verification against Managed Auth JWKS.
- Zod for request and environment validation.
- Helmet security headers, explicit CORS origin allow-list, and global rate limiting.
- Node.js 22 or newer.

## Run locally

1. Copy the root .env.example to .env.
2. Set DATABASE_URL to the Neon development branch pooled connection string.
3. Set MIGRATION_DATABASE_URL to the direct, unpooled development branch connection string for schema migrations.
4. Set NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL to the development branch values in Neon.
5. Set CORS_ALLOWED_ORIGINS to the patient and professionals web origins.
6. From the repository root, run pnpm install.
7. Run pnpm --filter @hcp/api dev.

The API listens on port 4000 by default. Never commit real environment files, auth secrets, database credentials, or patient data.

## Authentication contract

The API accepts an Authorization: Bearer header containing a short-lived Managed Better Auth JWT.

The verifier checks the EdDSA signature against the configured JWKS, issuer, audience, expiry, and verified email claim. The API never trusts client-supplied user IDs or user role claims.

All /v1/* routes fail closed if auth is not configured. A missing or invalid bearer token receives HTTP 401. A missing auth configuration or unavailable signing-key service receives HTTP 503. This keeps an authentication-provider outage distinct from an invalid user token.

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

Doctor applications always begin in pending_verification. Public endpoints cannot set verification status or enable immediate consultation acceptance. Credential verification and administrator review routes are not implemented yet.

## Identity mapping

The first authenticated API request creates an internal HCP account and maps the Managed Better Auth subject through user_identities. Existing accounts are not auto-linked merely because their email matches. An existing unmapped email returns ACCOUNT_LINK_REQUIRED and must go through a trusted recovery process.

## Audit events

Metadata-only audit events are written transactionally for account creation, patient profile creation and updates, doctor application submission, and professional profile updates. Do not place symptoms, clinical notes, passwords, tokens, or raw credential evidence in audit metadata.

## Still to implement

- Trusted administrator workflow for professional credential review.
- Doctor availability and exceptions.
- Consult Now requests and safe doctor matching.
- Appointment slot search and atomic reservation.
- Consultation lifecycle, chat, and video.
- Clinical encounters, notes, prescriptions, test requests, and reports.
- Browser-based sign-up, email verification, sign-in, and API integration test once the patient and professionals web apps exist. The current repository has no browser frontend to exercise end-to-end yet.
- Expand audit coverage to authentication recovery, administrator verification, appointments, consultations, and clinical record access.
- Production security and privacy hardening, including independent authorization review.

Never use real patient data in development.
