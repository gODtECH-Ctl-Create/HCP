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

function makeApp() {
  const health: DatabaseHealthPort = {
    ping: async () => undefined,
    close: async () => undefined,
  };
  const database = {
    ...health,
    query: async () => ({ rows: [], rowCount: 0 }),
    connect: async () => ({
      query: async () => ({ rows: [], rowCount: 0 }),
      release: () => undefined,
    }),
  } as unknown as AppDatabase;
  return buildApp({
    env,
    database,
    profileDatabase: database,
    tokenVerifier: {
      verify: async () => ({
        subject: "test-subject",
        email: "patient@example.test",
        name: "Test Patient",
      }),
    },
  });
}

test("Consult Now rejects an empty symptom list", async () => {
  const app = await makeApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/consultation-requests",
      headers: { authorization: "Bearer test-token" },
      payload: {
        consultationMode: "video",
        reasonForVisit: "I have a persistent headache",
        symptoms: [],
      },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "VALIDATION_FAILED");
  } finally {
    await app.close();
  }
});

test("Consult Now does not accept a client-supplied patient identity", async () => {
  const app = await makeApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/consultation-requests",
      headers: { authorization: "Bearer test-token" },
      payload: {
        patientUserId: "00000000-0000-4000-8000-000000000001",
        consultationMode: "chat",
        reasonForVisit: "I need to speak with a doctor",
        symptoms: ["Headache"],
      },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "VALIDATION_FAILED");
  } finally {
    await app.close();
  }
});

test("appointment booking rejects a past start time", async () => {
  const app = await makeApp();
  try {
    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 60_000).toISOString();
    const response = await app.inject({
      method: "POST",
      url: "/v1/appointments",
      headers: { authorization: "Bearer test-token" },
      payload: {
        professionalUserId: "00000000-0000-4000-8000-000000000002",
        consultationMode: "video",
        reasonForVisit: "Routine consultation",
        startsAt,
        endsAt,
        displayTimezone: "Africa/Lagos",
      },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "VALIDATION_FAILED");
  } finally {
    await app.close();
  }
});

test("doctor request inbox requires authentication", async () => {
  const app = await makeApp();
  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/professional/requests",
    });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().error.code, "UNAUTHENTICATED");
  } finally {
    await app.close();
  }
});
