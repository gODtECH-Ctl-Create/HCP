import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import type { AppEnvironment } from "../src/config/env.js";
import type { AppDatabase } from "../src/database/app-database.js";
import type { DatabaseHealthPort } from "../src/database/health-port.js";

const env: AppEnvironment = {
  NODE_ENV: "test",
  API_HOST: "127.0.0.1",
  API_PORT: 4000,
  DATABASE_URL: "postgresql://test:test@localhost:5432/hcp_test",
  DATABASE_POOL_MAX: 1,
  LOG_LEVEL: "silent",
  CORS_ALLOWED_ORIGINS: [],
  RATE_LIMIT_MAX: 120,
  RATE_LIMIT_WINDOW_MS: 60_000,
};

const accounts = new Map([
  ["identity-a", { id: "00000000-0000-4000-8000-000000000001", email: "a@example.test", display_name: "Patient A", phone: null, account_status: "active" as const }],
  ["identity-b", { id: "00000000-0000-4000-8000-000000000002", email: "b@example.test", display_name: "Patient B", phone: null, account_status: "active" as const }],
]);

function makeDatabase() {
  const observedProfileReads: string[] = [];
  const health: DatabaseHealthPort = { ping: async () => undefined, close: async () => undefined };
  const database = {
    ...health,
    query: async (sql: string, values: unknown[] = []) => {
      if (sql.includes("FROM patient_profiles pp")) {
        const userId = String(values[0]);
        observedProfileReads.push(userId);
        return {
          rows: [{
            display_name: userId.endsWith("1") ? "Patient A" : "Patient B",
            email: userId.endsWith("1") ? "a@example.test" : "b@example.test",
            phone: null,
            date_of_birth: null,
            sex_at_birth: null,
            address: {},
            emergency_contact: {},
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM professional_profiles") && sql.includes("WHERE user_id = $1")) {
        const userId = String(values[0]);
        observedProfileReads.push(userId);
        return {
          rows: [{
            user_id: userId,
            professional_type: "general_doctor",
            registration_body: "Medical Council",
            registration_number: userId.endsWith("1") ? "DOC-A" : "DOC-B",
            practice_status: "pending_verification",
            bio: null,
            consultation_modes: ["chat"],
            accepting_immediate_requests: false,
            max_concurrent_consultations: 1,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
    connect: async () => ({
      query: async (sql: string, values: unknown[] = []) => {
        if (sql.includes("FROM user_identities")) {
          const account = accounts.get(String(values[1]));
          return { rows: account ? [{ user_id: account.id }] : [], rowCount: account ? 1 : 0 };
        }
        if (sql.includes("UPDATE user_accounts")) {
          const account = [...accounts.values()].find((item) => item.id === values[0]);
          return { rows: account ? [account] : [], rowCount: account ? 1 : 0 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined,
    }),
  };
  return { database: database as unknown as AppDatabase, observedProfileReads };
}

test("each authenticated identity reads only its own patient profile", async () => {
  const { database, observedProfileReads } = makeDatabase();
  const app = await buildApp({
    env,
    database,
    profileDatabase: database,
    tokenVerifier: {
      verify: async (token) => {
        if (token === "token-a") return { subject: "identity-a", email: "a@example.test", name: "Patient A" };
        if (token === "token-b") return { subject: "identity-b", email: "b@example.test", name: "Patient B" };
        return null;
      },
    },
  });

  try {
    const a = await app.inject({
      method: "GET",
      url: "/v1/patient/profile",
      headers: { authorization: "Bearer token-a" },
    });
    const b = await app.inject({
      method: "GET",
      url: "/v1/patient/profile",
      headers: { authorization: "Bearer token-b" },
    });

    assert.equal(a.statusCode, 200);
    assert.equal(a.json().profile.display_name, "Patient A");
    assert.equal(b.statusCode, 200);
    assert.equal(b.json().profile.display_name, "Patient B");
    assert.deepEqual(observedProfileReads, [
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
    ]);
  } finally {
    await app.close();
  }
});

test("patient profile updates reject client-supplied ownership fields", async () => {
  const { database } = makeDatabase();
  const app = await buildApp({
    env,
    database,
    profileDatabase: database,
    tokenVerifier: {
      verify: async () => ({
        subject: "identity-a",
        email: "a@example.test",
        name: "Patient A",
      }),
    },
  });

  try {
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/patient/profile",
      headers: { authorization: "Bearer valid-token" },
      payload: {
        userId: "00000000-0000-4000-8000-000000000002",
        displayName: "Attempted takeover",
      },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "VALIDATION_FAILED");
  } finally {
    await app.close();
  }
});


test("each authenticated identity reads only its own professional profile", async () => {
  const { database, observedProfileReads } = makeDatabase();
  const app = await buildApp({
    env,
    database,
    profileDatabase: database,
    tokenVerifier: {
      verify: async (token) => {
        if (token === "token-a") return { subject: "identity-a", email: "a@example.test", name: "Doctor A" };
        if (token === "token-b") return { subject: "identity-b", email: "b@example.test", name: "Doctor B" };
        return null;
      },
    },
  });

  try {
    const a = await app.inject({
      method: "GET",
      url: "/v1/professional/profile",
      headers: { authorization: "Bearer token-a" },
    });
    const b = await app.inject({
      method: "GET",
      url: "/v1/professional/profile",
      headers: { authorization: "Bearer token-b" },
    });

    assert.equal(a.statusCode, 200);
    assert.equal(a.json().profile.registration_number, "DOC-A");
    assert.equal(b.statusCode, 200);
    assert.equal(b.json().profile.registration_number, "DOC-B");
    assert.deepEqual(observedProfileReads, [
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
    ]);
  } finally {
    await app.close();
  }
});
