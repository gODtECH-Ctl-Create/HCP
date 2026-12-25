# ADR-004: Authentication provider selection remains open

- **Status:** Deferred pending web-first proof of compatibility and future native-app requirements
- **Date:** 2026-12-25

## Context

HCP's first release consists of two separate browser-based applications: a responsive patient web application and a medical professionals web portal. A native Android and iOS patient application is a later phase.

HCP needs one identity system for both current web applications and a future native client. It must support secure browser sessions, server-verified authentication to the Fastify API, account recovery and verification, identity mapping to internal HCP accounts, and a viable future native session flow.

The connected Neon project supports Neon Managed Better Auth in its configured region. Self-hosted Better Auth is another candidate because it gives HCP direct control over server plugins and session integration.

## Decision

Do not provision an authentication provider until a short proof of compatibility demonstrates:

1. Patient and professional sign-up/sign-in in separate web applications.
2. Secure session handling across browser refresh and multiple tabs.
3. Sign-out, session revocation, account recovery, and verification.
4. Secure authentication from both applications to the Fastify API.
5. Internal identity mapping to user_accounts.
6. Clear patient onboarding policy: email/password, phone one-time password (OTP), or both.
7. A documented path for a future Expo/React Native app to authenticate without weakening API authorization.

Keep the API identity boundary provider-neutral. Do not create a mock login, accept client-supplied user IDs as identity, or expose clinical operations before server-side identity verification and authorization are complete.

## Options to evaluate

1. **Neon Managed Better Auth:** evaluate first for the current web-first release. Verify session validation from Fastify, multi-app cookie/domain strategy, account recovery, phone onboarding needs, and migration path to native clients.
2. **Self-hosted Better Auth on the Fastify backend:** gives HCP more control over plugins, session policy, and future Expo integration, but HCP owns more authentication operations and maintenance.
3. **External identity provider:** consider only if it supports both current web apps and future native clients, provides suitable backend token verification, and has acceptable cost and data-processing terms.

## Consequences

The development database has an identity-mapping table, user_identities, but no auth provider has been provisioned and no auth credentials have been created. This is intentional. A working end-to-end login is a prerequisite for mounting protected patient and professional API routes.

The first release does not need native application infrastructure. However, API authorization and identity contracts must remain independent of browser-specific session mechanics.