import type { AppDatabase } from "../database/app-database.js";
import type { AuthPrincipal } from "../auth/types.js";
import { recordAuditEvent } from "./audit-service.js";

const IDENTITY_PROVIDER = "neon_managed_better_auth";

export class IdentityResolutionError extends Error {
  constructor(
    public readonly code: "ACCOUNT_LINK_REQUIRED" | "ACCOUNT_UNAVAILABLE",
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "IdentityResolutionError";
  }
}

export interface HcpAccount {
  id: string;
  email: string;
  display_name: string | null;
  phone: string | null;
  account_status: "active" | "suspended" | "closed";
}

export async function resolveHcpAccount(
  database: AppDatabase,
  principal: AuthPrincipal,
): Promise<HcpAccount> {
  const client = await database.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      [`${IDENTITY_PROVIDER}:${principal.subject}`],
    );

    const identity = await client.query<{ user_id: string }>(
      `SELECT user_id
       FROM user_identities
       WHERE provider = $1 AND provider_subject = $2
       FOR UPDATE`,
      [IDENTITY_PROVIDER, principal.subject],
    );

    let accountId = identity.rows[0]?.user_id;

    if (!accountId) {
      const existingAccount = await client.query<{ id: string }>(
        `SELECT id
         FROM user_accounts
         WHERE lower(email) = lower($1)
         FOR UPDATE`,
        [principal.email],
      );

      if (existingAccount.rows[0]) {
        throw new IdentityResolutionError(
          "ACCOUNT_LINK_REQUIRED",
          "This email is already associated with an HCP account. Contact support to link the sign-in identity securely.",
          409,
        );
      }

      const created = await client.query<{ id: string }>(
        `INSERT INTO user_accounts (email, display_name)
         VALUES ($1, $2)
         RETURNING id`,
        [principal.email, principal.name],
      );
      accountId = created.rows[0]?.id;

      if (!accountId) {
        throw new IdentityResolutionError(
          "ACCOUNT_UNAVAILABLE",
          "The HCP account could not be created.",
          500,
        );
      }

      await client.query(
        `INSERT INTO user_identities (user_id, provider, provider_subject, last_seen_at)
         VALUES ($1, $2, $3, now())`,
        [accountId, IDENTITY_PROVIDER, principal.subject],
      );
      await recordAuditEvent(client, {
        actorUserId: accountId,
        subjectUserId: accountId,
        eventType: "account.created",
        resourceType: "user_account",
        resourceId: accountId,
        metadata: { identityProvider: IDENTITY_PROVIDER },
      });
    } else {
      const updated = await client.query<HcpAccount>(
        `UPDATE user_accounts
         SET email = $2,
             display_name = COALESCE($3, display_name),
             updated_at = now()
         WHERE id = $1 AND account_status = 'active'
         RETURNING id, email, display_name, phone, account_status`,
        [accountId, principal.email, principal.name],
      );

      if (!updated.rows[0]) {
        throw new IdentityResolutionError(
          "ACCOUNT_UNAVAILABLE",
          "This HCP account is not active.",
          403,
        );
      }

      await client.query(
        `UPDATE user_identities
         SET last_seen_at = now()
         WHERE provider = $1 AND provider_subject = $2`,
        [IDENTITY_PROVIDER, principal.subject],
      );

      await client.query("COMMIT");
      return updated.rows[0];
    }

    const createdAccount = await client.query<HcpAccount>(
      `SELECT id, email, display_name, phone, account_status
       FROM user_accounts
       WHERE id = $1`,
      [accountId],
    );

    if (!createdAccount.rows[0]) {
      throw new IdentityResolutionError(
        "ACCOUNT_UNAVAILABLE",
        "The HCP account could not be loaded.",
        500,
      );
    }

    await client.query("COMMIT");
    return createdAccount.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
