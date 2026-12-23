# API and Integration Boundary

**Status:** reserved for a dedicated server-side API or integration service if required.

The first backend implementation may use Supabase Edge Functions and Postgres functions for selected operations. Keep this directory for a separately deployed API when complexity, integration needs, or runtime requirements justify it.

Any API service must use the same domain contracts and database authority. It must not duplicate matching, booking, or clinical rules in a way that conflicts with database transactions and policies.

See docs/API.md.
