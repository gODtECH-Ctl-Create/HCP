# ADR-004: Use Neon Managed Better Auth for the first web release

- **Status:** Accepted for development; production configuration remains pending
- **Date:** 2026-12-26

## Context

HCP's first release consists of two separate browser-based applications: a responsive patient web application and a desktop-first medical professionals web portal. Both use the same Fastify API and Neon PostgreSQL database.

HCP needs one identity provider, verified email sign-in, account recovery, secure browser sessions, and a server-verifiable identity for Fastify. Internal patient and professional permissions must remain in HCP application data and must not be inferred from user-editable client claims.

## Decision

Use Neon Managed Better Auth for the first web release.

The development branch has been provisioned with Managed Better Auth. Email/password sign-in is enabled and email verification by one-time code is required before a user can sign in. Password reset revokes existing sessions.

The Fastify API accepts short-lived bearer JSON Web Tokens (JWTs) from Managed Better Auth and verifies their EdDSA signatures using the branch's JSON Web Key Set (JWKS). It validates issuer, audience, expiry, and verified email. It does not trust a role claim from the identity token.

HCP maps the provider subject to an internal user_accounts row through user_identities. A first-time identity is not automatically linked to an existing HCP account by matching email; account linking requires a separate trusted recovery process.

## Account and role model

- A signed-in identity is not automatically a patient or a doctor.
- A patient profile is created through patient onboarding.
- A doctor application creates a professional profile in pending_verification status.
- Clinical capabilities are unavailable until professional credentials are verified through a trusted review workflow.
- Patient and professional profiles are separate capabilities and may be associated with the same internal account if product policy permits.
- Platform administrator access is granted only through a trusted operational process, never through public sign-up or a client-supplied role.

## Current development configuration

- Neon project: HCP.
- Branch: development only.
- Auth provider: Managed Better Auth.
- Email/password: enabled.
- Email verification: required, one-time code.
- Password reset: revoke sessions.
- Local trusted origins: http://localhost:3000 and http://localhost:3001.
- Shared Neon email sender is for development and pre-production testing only.
- No production branch or production auth configuration has been changed.

The Fastify API reads NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL from server-side environment variables. Do not expose server secrets or database credentials to browser code.

## Phone number policy

For the initial authentication implementation, email/password is the sign-in method and phone is an optional contact field on the HCP profile. Managed Better Auth's phone-number plugin does not provide phone-first new-user registration in the current supported flow. Do not present phone sign-in as implemented. Revisit this requirement if HCP decides that phone-first onboarding is mandatory; it may change the identity-provider decision and require an SMS delivery integration.

## Cross-application sessions

Each web application will use its own same-origin authentication handler and browser session cookie. When calling the Fastify API, each application obtains a short-lived Managed Better Auth JWT and sends it as a bearer token. This avoids depending on shared cookies across unrelated app and API domains.

Production domains must be added to the branch's trusted-origin allow-list and tested with the actual deployment topology before release.

## Consequences and limitations

- Neon manages the auth service and auth schema upgrades.
- Auth state branches with the Neon database.
- HCP still owns internal account mapping, role authorization, credential verification, and resource-level access checks.
- Managed Better Auth does not expose every self-hosted Better Auth plugin or hook. Reconsider self-hosting only if a required feature cannot be supported by Managed Auth.
- Production requires a custom SMTP provider, branded verification email, domain configuration, and end-to-end delivery tests.
- Future native applications are not part of this release. Their authentication compatibility must be evaluated before native development begins.
