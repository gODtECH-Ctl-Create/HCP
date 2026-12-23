# Supabase Backend

**Status:** planned backend foundation; no production schema or policies have been applied yet.

## Responsibilities

- PostgreSQL schema and migrations.
- Supabase Auth integration.
- Row Level Security policies.
- Storage buckets and object policies.
- Edge Functions for trusted server-side operations.
- Local seed data containing synthetic records only.

## Suggested layout

    supabase/
      config.toml
      migrations/
      functions/
      seed/

Keep schema changes in versioned SQL migrations. Review migrations and RLS policies together. Do not rely on dashboard-only manual changes as the sole source of truth.

## Security rules

- Enable RLS for exposed tables.
- Start with deny-by-default policies.
- Use explicit patient, professional, and operator access rules.
- Keep service-role credentials and third-party secrets in server-side secrets.
- Issue signed document URLs only after checking caller access.
- Use synthetic seed data only.
