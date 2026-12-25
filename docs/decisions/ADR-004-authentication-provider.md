# ADR-004: Authentication provider selection remains open

- **Status:** Deferred pending mobile and onboarding verification
- **Date:** 2026-12-25

## Context

HCP needs one identity system that works for the patient mobile application and the professionals web portal. It must support server-verified sessions, secure native session storage, identity linking to internal HCP accounts, professional verification, and a path to phone-based patient onboarding if that becomes a product requirement.

The connected Neon project is in an AWS region where Neon Managed Better Auth is available. Managed Better Auth is a credible default for a web-only application, but HCP is not web-only.

## Evidence and compatibility gap

- Neon Managed Better Auth supports its documented subset of Better Auth plugins and exposes a managed SDK. Its current quick starts focus on Next.js, React, and TanStack Router.
- The generic Better Auth Expo integration documents a server-side Expo plugin and a native client plugin for secure cookie storage and deep links.
- Neon Managed Better Auth does not let application code install arbitrary server plugins. A complete Expo sign-in, callback, session restoration, and authenticated API request flow has not yet been demonstrated with the managed Neon client.
- Neon Managed Better Auth's phone-number flow requires an existing account with a verified phone number to sign in by phone. It does not provide phone-only first-time signup through that managed flow.
- Self-hosted Better Auth can use PostgreSQL, and its Expo integration and phone-number plugin provide a route to native session handling and configurable SMS delivery. That route adds API ownership and operational responsibilities.

## Decision

Do not enable an authentication provider until a short proof of compatibility demonstrates all of the following on the patient Expo app and professionals web app:

1. Sign-up and sign-in.
2. Session persistence after app restart and browser refresh.
3. Sign-out and session revocation behaviour.
4. Secure bearer-token or cookie authentication to the Fastify API.
5. Internal identity mapping to `user_accounts`.
6. Account recovery and verification.
7. A clear patient onboarding policy: email/password, phone OTP, or both.

Keep the API identity boundary provider-neutral. Do not create a mock login, accept client-supplied user IDs as identity, or expose clinical operations before server-side identity verification and authorization are complete.

## Options to evaluate

1. **Self-hosted Better Auth on the Fastify API:** best control over Expo integration and custom phone OTP, with SMS delivery and auth operations owned by HCP.
2. **Neon Managed Better Auth:** lower auth-server operations, subject to proving Expo native session/cookie compatibility and accepting its phone sign-up limitation.
3. **External identity provider:** consider only if it offers the required Expo and web flows, suitable backend JWT verification, and acceptable cost/data-processing terms.

## Consequences

The development database has an identity-mapping table, `user_identities`, but no auth provider has been provisioned and no auth credentials have been created. This is intentional. A working end-to-end login is a prerequisite for mounting protected patient and professional API routes.
