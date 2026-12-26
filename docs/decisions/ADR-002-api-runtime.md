# ADR-002: Dedicated TypeScript API runtime

- **Status:** Accepted
- **Date:** 2026-12-25

## Decision

Use a dedicated Fastify 5 API written in TypeScript under `backend/api`.

The API is a separately deployable service shared by the patient application and the medical professionals portal. Domain modules will own their routes, validation, application services, and repositories. Business rules must stay on the server and in database transactions where concurrency matters.

## Why

- Fastify provides a plugin-based server with TypeScript support and built-in structured logging.
- A dedicated server gives HCP one authoritative place for identity mapping, professional scope checks, consultation matching, appointment reservation, clinical record finalization, and signed video-token issuance.
- It keeps privileged database credentials out of both client applications.
- It avoids spreading critical healthcare rules across two independently evolving frontends.

## Initial implementation boundary

The first increment provides environment validation, security headers, an origin allow-list, request rate limiting, database liveness/readiness checks, graceful shutdown, tests, and a versioned SQL migration workflow.

Authentication and clinical routes are deliberately not enabled until a real identity provider and authorization model are configured. Protected operations must fail closed; there will be no mock production authentication.

## Consequences

The API needs its own deployment, secrets, monitoring, and integration tests. The patient app and professionals portal consume versioned HTTP APIs rather than connecting to the database directly.
