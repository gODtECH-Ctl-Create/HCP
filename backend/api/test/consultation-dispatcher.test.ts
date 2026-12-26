import assert from "node:assert/strict";
import test from "node:test";
import type { AppDatabase } from "../src/database/app-database.js";
import { runDispatchCycle } from "../src/services/consultation-dispatcher.js";

function fakeDatabase(doctorAvailable = true) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  let requestReturned = false;
  let offerInserted = false;

  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("WITH expired AS")) return { rows: [], rowCount: 0 };
      if (sql.includes("UPDATE consultation_requests") && sql.includes("request_status='queued'")) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("SELECT id, patient_user_id, consultation_mode")) {
        if (requestReturned) return { rows: [], rowCount: 0 };
        requestReturned = true;
        return {
          rows: [{
            id: "10000000-0000-4000-8000-000000000001",
            patient_user_id: "20000000-0000-4000-8000-000000000002",
            consultation_mode: "video",
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("SELECT pp.user_id")) {
        return {
          rows: doctorAvailable
            ? [{ user_id: "30000000-0000-4000-8000-000000000003" }]
            : [],
          rowCount: doctorAvailable ? 1 : 0,
        };
      }
      if (sql.includes("INSERT INTO consultation_offers")) {
        offerInserted = true;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };

  const database = {
    connect: async () => client,
  } as unknown as AppDatabase;

  return { database, calls, wasOfferInserted: () => offerInserted };
}

test("dispatcher offers a queued request to an eligible doctor", async () => {
  const fake = fakeDatabase();
  const result = await runDispatchCycle(fake.database, 5);

  assert.equal(result.dispatched, 1);
  assert.equal(fake.wasOfferInserted(), true);
  assert.ok(fake.calls.some(({ sql }) => sql.includes("INSERT INTO audit_events")));
  assert.ok(fake.calls.some(({ sql }) => sql.includes("FOR UPDATE OF pp SKIP LOCKED")));
  assert.ok(fake.calls.some(({ sql }) => sql.includes("consultation_offers co")));
});

test("dispatcher leaves a request queued when no eligible doctor is available", async () => {
  const fake = fakeDatabase(false);
  const result = await runDispatchCycle(fake.database, 5);

  assert.equal(result.dispatched, 0);
  assert.equal(fake.wasOfferInserted(), false);
  assert.ok(fake.calls.some(({ sql }) => sql.includes("SELECT pp.user_id")));
});
