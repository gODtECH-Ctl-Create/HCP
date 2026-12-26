# ADR-003: Neon PostgreSQL as the database platform

- **Status:** Accepted
- **Date:** 2026-12-25

## Decision

Use the connected Neon project as HCP's PostgreSQL system of record. Keep the development database branch separate from production and apply schema changes through reviewed, versioned SQL migrations.

## Boundaries

Neon is the relational database platform. It is not automatically the authentication provider, chat transport, video platform, notification provider, or clinical document delivery layer.

The current HCP project has a development branch for schema work. The API connects using a server-only `DATABASE_URL` with TLS enabled. Use a pooled Neon connection string for the long-running API when appropriate, and a direct connection for migration operations.

## Deferred choices

- Authentication provider and account lifecycle.
- Database application role and authorization context.
- Realtime/chat transport.
- Private object-storage provider and document access workflow.
- Video and notification providers.

These choices must be evaluated before production use. No client application receives a database connection string or privileged database credential.
