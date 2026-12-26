# Supabase (Not Selected)

**Status:** Supabase is not the active database or backend provider for HCP.

HCP currently uses Neon PostgreSQL for the relational database and a dedicated Fastify API for server-side operations. This directory is retained as historical planning context only. Do not add migrations, credentials, Edge Functions, or new implementation work here unless the architecture decision is explicitly revisited.

See:
- `docs/ARCHITECTURE.md`
- `docs/decisions/ADR-002-api-runtime.md`
- `docs/decisions/ADR-003-neon-postgres.md`
