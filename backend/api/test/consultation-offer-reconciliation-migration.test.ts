import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL(
  "../migrations/0005_reliable_consultation_dispatch.sql",
  import.meta.url,
);

test("migration 0005 reconciles duplicate active offers deterministically", async () => {
  const sql = await readFile(migrationUrl, "utf8");

  assert.match(sql, /row_number\(\) OVER \([\s\S]*PARTITION BY request_id[\s\S]*ORDER BY offered_at, id/);
  assert.match(sql, /ranked\.position > 1/);
  assert.match(sql, /offer_status = 'revoked'/);
});

test("migration 0005 clears stale assignments and restores requests without offers to queue", async () => {
  const sql = await readFile(migrationUrl, "utf8");

  assert.match(sql, /cr\.request_status <> 'offered'/);
  assert.match(sql, /WHEN retained\.professional_user_id IS NULL THEN 'queued'/);
  assert.match(sql, /assigned_professional_user_id = retained\.professional_user_id/);
});

test("migration 0005 verifies offered-request and active-offer consistency before indexing", async () => {
  const sql = await readFile(migrationUrl, "utf8");

  assert.match(sql, /RAISE EXCEPTION 'Migration 0005 found an active offer/);
  assert.match(sql, /count\(\s*\*\s*\)[\s\S]*<>\s*1/);
  assert.match(sql, /IS DISTINCT FROM/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS consultation_offers_one_active_per_request/);
});
