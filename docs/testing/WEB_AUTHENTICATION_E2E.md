# Browser authentication integration test

**Status:** Deferred until the patient and professionals web applications exist.

The API currently exposes Fastify endpoints and Managed Better Auth verification. There is no browser frontend in this repository yet, so a real browser-based sign-up/sign-in journey cannot be executed without inventing a client or testing a mock UI. API token-verifier tests and ownership tests are not substitutes for this end-to-end check.

## Required pre-release journey

Run against the development Neon branch and non-production test accounts only.

1. Open the patient web app and register with email/password.
2. Complete the one-time email verification code flow.
3. Sign out, sign in again, and confirm the browser receives a valid authenticated session.
4. Call `GET /v1/me` from the patient app using its session-derived bearer token. Confirm the API resolves one internal HCP account.
5. Create and read the patient's own profile.
6. Repeat from the professionals web app using a separate test identity. Submit a general-doctor application and confirm it remains `pending_verification`.
7. Confirm a patient session cannot access a different patient's profile and a doctor applicant cannot access another professional's profile.
8. Confirm expired, missing, and invalid tokens are rejected; an authentication-provider outage is reported as a service-unavailable response, not as an invalid user token.
9. Confirm sign-out invalidates the app session and that a previously issued token expires according to the configured lifetime.

## Evidence to attach to the release checklist

- Browser and app build/version.
- Test environment and Neon branch name (never credentials).
- Test account aliases, not real patient identities.
- Redacted request/response evidence for each step.
- Pass/fail result and linked defect for every failed step.

Do not run this checklist against production until production trusted origins, email delivery, domain configuration, monitoring, and recovery procedures have been reviewed and explicitly approved.
