import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import type { AppEnvironment } from "../src/config/env.js";
import type { DatabaseHealthPort } from "../src/database/health-port.js";

const testEnvironment: AppEnvironment = {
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

function fakeDatabase(ping: () => Promise<void>): DatabaseHealthPort {
  return { ping, close: async () => undefined };
}

test("liveness endpoint responds without querying the database", async () => {
  let pingCalls = 0;
  const app = await buildApp({
    env: testEnvironment,
    database: fakeDatabase(async () => {
      pingCalls += 1;
    }),
  });

  try {
    const response = await app.inject({ method: "GET", url: "/health/live" });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { status: "ok" });
    assert.equal(pingCalls, 0);
  } finally {
    await app.close();
  }
});

test("readiness endpoint reports database availability", async () => {
  const app = await buildApp({
    env: testEnvironment,
    database: fakeDatabase(async () => undefined),
  });

  try {
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      status: "ok",
      dependencies: { database: "ok" },
    });
  } finally {
    await app.close();
  }
});

test("readiness endpoint fails closed when the database is unavailable", async () => {
  const app = await buildApp({
    env: testEnvironment,
    database: fakeDatabase(async () => {
      throw new Error("private database connection detail");
    }),
  });

  try {
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), {
      status: "not_ready",
      dependencies: { database: "unavailable" },
    });
    assert.equal(response.body.includes("private database connection detail"), false);
  } finally {
    await app.close();
  }
});

test("unexpected route errors return a generic response without leaking internals", async () => {
  const app = await buildApp({
    env: testEnvironment,
    database: fakeDatabase(async () => undefined),
  });

  app.get("/test/unexpected-error", async () => {
    throw new Error("private clinical record or database detail");
  });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/test/unexpected-error",
    });

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.json(), {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
    assert.equal(
      response.body.includes("private clinical record or database detail"),
      false,
    );
  } finally {
    await app.close();
  }
});
