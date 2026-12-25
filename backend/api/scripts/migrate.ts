import "dotenv/config";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Pool } from "pg";
import { parseEnvironment } from "../src/config/env.js";

async function runMigrations() {
  if (process.env.MIGRATION_TARGET !== "development") {
    throw new Error(
      "Refusing to run migrations: set MIGRATION_TARGET=development explicitly.",
    );
  }

  if (process.env.CONFIRM_SCHEMA_MIGRATIONS !== "yes") {
    throw new Error(
      "Refusing to run migrations: set CONFIRM_SCHEMA_MIGRATIONS=yes after checking DATABASE_URL.",
    );
  }

  const env = parseEnvironment();
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 5_000,
    application_name: "hcp-schema-migrations",
  });

  const migrationsDirectory = fileURLToPath(
    new URL("../migrations/", import.meta.url),
  );
  const files = (await readdir(migrationsDirectory))
    .filter((file) => /^\d{4}_[a-z0-9_-]+\.sql$/i.test(file))
    .sort();

  try {
    for (const file of files) {
      const version = file.replace(/\.sql$/i, "");
      const sql = await readFile(path.join(migrationsDirectory, file), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const client = await pool.connect();

      try {
        await client.query("BEGIN");
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtext('hcp_schema_migrations'))",
        );
        await client.query(`
          CREATE TABLE IF NOT EXISTS hcp_schema_migrations (
            version text PRIMARY KEY,
            checksum text NOT NULL,
            applied_at timestamptz NOT NULL DEFAULT now()
          )
        `);

        const existing = await client.query<{ checksum: string }>(
          "SELECT checksum FROM hcp_schema_migrations WHERE version = $1",
          [version],
        );

        if (existing.rowCount) {
          if (existing.rows[0]?.checksum !== checksum) {
            throw new Error(
              `Migration ${version} has changed after it was applied. Create a new migration instead.`,
            );
          }
          await client.query("COMMIT");
          process.stdout.write(`Skipped ${version} (already applied)\n`);
          continue;
        }

        await client.query(sql);
        await client.query(
          "INSERT INTO hcp_schema_migrations (version, checksum) VALUES ($1, $2)",
          [version, checksum],
        );
        await client.query("COMMIT");
        process.stdout.write(`Applied ${version}\n`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }
}

runMigrations().catch((error: unknown) => {
  process.stderr.write(
    `Database migration failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
