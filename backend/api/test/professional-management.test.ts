import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import type { AppEnvironment } from "../src/config/env.js";
import type { AppDatabase } from "../src/database/app-database.js";
import type { DatabaseHealthPort } from "../src/database/health-port.js";

const USER_ID = "00000000-0000-4000-8000-000000000001";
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

function makeDatabase(practiceStatus = "pending_verification") {
  const calls: string[] = [];
  const health: DatabaseHealthPort = { ping: async () => undefined, close: async () => undefined };
  const account = {
    id: USER_ID,
    email: "doctor@example.test",
    display_name: "Doctor Example",
    phone: null,
    account_status: "active",
  };
  const database = {
    ...health,
    query: async (sql: string, values: unknown[] = []) => {
      calls.push(sql);
      if (sql.includes("SELECT practice_status, professional_type")) {
        return { rows: [{ practice_status: practiceStatus, professional_type: "general_doctor" }], rowCount: 1 };
      }
      if (sql.includes("FROM professional_availability")) {
        return { rows: [{ id: "00000000-0000-4000-8000-000000000010", weekday: 1, starts_at: "09:00", ends_at: "17:00", timezone: "Africa/Lagos", slot_duration_minutes: 20 }], rowCount: 1 };
      }
      if (sql.includes("FROM availability_exceptions")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM admin_user_roles")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
    connect: async () => ({
      query: async (sql: string, values: unknown[] = []) => {
        calls.push(sql);
        if (sql.includes("FROM user_identities")) return { rows: [{ user_id: USER_ID }], rowCount: 1 };
        if (sql.includes("UPDATE user_accounts")) return { rows: [account], rowCount: 1 };
        if (sql.includes("SELECT practice_status, max_concurrent_consultations")) {
          return { rows: [{ practice_status: practiceStatus, max_concurrent_consultations: 1 }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined,
    }),
  };
  return { database: database as unknown as AppDatabase, calls };
}

function makeApp(database: AppDatabase) {
  return buildApp({
    env,
    database,
    profileDatabase: database,
    tokenVerifier: {
      verify: async () => ({
        subject: "doctor-auth-subject",
        email: "doctor@example.test",
        name: "Doctor Example",
      }),
    },
  });
}

test("doctor availability is read from the authenticated doctor's account", async () => {
  const { database } = makeDatabase();
  const app = await makeApp(database);
  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/professional/availability",
      headers: { authorization: "Bearer doctor-token" },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().availability[0].timezone, "Africa/Lagos");
  } finally {
    await app.close();
  }
});

test("availability replacement rejects client-supplied ownership fields", async () => {
  const { database } = makeDatabase();
  const app = await makeApp(database);
  try {
    const response = await app.inject({
      method: "PUT",
      url: "/v1/professional/availability",
      headers: { authorization: "Bearer doctor-token" },
      payload: {
        userId: "00000000-0000-4000-8000-000000000002",
        rules: [{
          weekday: 1,
          startsAt: "09:00",
          endsAt: "17:00",
          timezone: "Africa/Lagos",
          slotDurationMinutes: 20,
          effectiveFrom: "2027-01-01",
        }],
      },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "VALIDATION_FAILED");
  } finally {
    await app.close();
  }
});

test("unverified doctors cannot enable immediate consultation acceptance", async () => {
  const { database, calls } = makeDatabase("pending_verification");
  const app = await makeApp(database);
  try {
    const response = await app.inject({
      method: "PATCH",
      url: "/v1/professional/accepting-status",
      headers: { authorization: "Bearer doctor-token" },
      payload: { accepting: true },
    });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error.code, "PROFESSIONAL_NOT_VERIFIED");
    assert.equal(calls.some((sql) => sql.includes("SET accepting_immediate_requests")), false);
  } finally {
    await app.close();
  }
});

test("professional verification queue is unavailable to ordinary doctors", async () => {
  const { database } = makeDatabase();
  const app = await makeApp(database);
  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/admin/professionals/pending-verification",
      headers: { authorization: "Bearer doctor-token" },
    });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error.code, "FORBIDDEN");
  } finally {
    await app.close();
  }
});


test("weekly schedule rejects overlapping windows", async () => {
  const { database } = makeDatabase();
  const app = await makeApp(database);
  try {
    const response = await app.inject({
      method: "PUT",
      url: "/v1/professional/availability",
      headers: { authorization: "Bearer doctor-token" },
      payload: {
        rules: [
          { weekday: 1, startsAt: "09:00", endsAt: "13:00", timezone: "Africa/Lagos", effectiveFrom: "2027-01-01" },
          { weekday: 1, startsAt: "12:00", endsAt: "17:00", timezone: "Africa/Lagos", effectiveFrom: "2027-01-01" },
        ],
      },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "VALIDATION_FAILED");
  } finally {
    await app.close();
  }
});

test("availability exceptions reject reversed time windows", async () => {
  const { database } = makeDatabase();
  const app = await makeApp(database);
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/professional/availability/exceptions",
      headers: { authorization: "Bearer doctor-token" },
      payload: {
        startsAt: "2099-01-02T12:00:00Z",
        endsAt: "2099-01-02T11:00:00Z",
        exceptionType: "leave",
      },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "VALIDATION_FAILED");
  } finally {
    await app.close();
  }
});
