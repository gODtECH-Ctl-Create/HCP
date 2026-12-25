# HCP API

**Status:** Initial TypeScript API scaffold. Health and database-readiness routes are implemented; clinical workflows and authentication are not yet enabled.

## Runtime

- Fastify 5 with TypeScript.
- Neon PostgreSQL through the standard `pg` driver.
- Zod for environment validation.
- Helmet security headers, explicit CORS origin allow-list, and global rate limiting.
- Node.js 22 or newer.

## Run locally

1. Copy the root `.env.example` to `.env`.
2. Put the Neon **development branch pooled connection string** in `DATABASE_URL` for normal API traffic. Set `MIGRATION_DATABASE_URL` to the **direct (unpooled) development branch connection string** for schema migrations. Keep TLS parameters such as `sslmode=require`; never commit either value.
3. Set `CORS_ALLOWED_ORIGINS` to the local professionals web origin.
4. From the repository root, run `pnpm install`.
5. Run `pnpm --filter @hcp/api dev`.

The API listens on port 4000 by default.

## Available routes

- `GET /health/live`: process liveness; does not depend on the database.
- `GET /health/ready`: checks the database connection and returns HTTP 503 when the database is unavailable.

## Database migrations

SQL migrations are stored in `migrations/` and applied in filename order. The runner requires `MIGRATION_TARGET=development`, `CONFIRM_SCHEMA_MIGRATIONS=yes`, and `MIGRATION_DATABASE_URL`. The migration connection must be the direct (unpooled) Neon development endpoint. Confirm both database URLs point to the development branch before running:

```sh
pnpm --filter @hcp/api db:migrate
```

Migration files are immutable after application. Add a new numbered migration for subsequent changes. The initial schema file is an idempotent baseline matching the schema already provisioned on the development branch.

## Safety boundary

No patient or professional routes are exposed yet. Authentication is not configured, so no protected business operation is available. Do not add a bypass, hard-coded user, or trust a client-supplied user identifier. Before clinical routes are introduced, implement provider-verified identity mapping, server-side professional scope checks, least-privilege database access, Row-Level Security where applicable, audit coverage, and negative authorization tests.

Never use real patient data in development.
