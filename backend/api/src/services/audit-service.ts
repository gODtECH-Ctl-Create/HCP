import type { PoolClient } from "pg";

export interface AuditEventInput {
  actorUserId: string;
  subjectUserId: string;
  eventType: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Persist metadata-only audit events in the same transaction as the operation.
 * Never pass clinical content, credentials, tokens, or raw profile values.
 */
export async function recordAuditEvent(
  client: Pick<PoolClient, "query">,
  event: AuditEventInput,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_events
      (actor_user_id, subject_user_id, event_type, resource_type, resource_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      event.actorUserId,
      event.subjectUserId,
      event.eventType,
      event.resourceType,
      event.resourceId ?? null,
      JSON.stringify(event.metadata ?? {}),
    ],
  );
}
