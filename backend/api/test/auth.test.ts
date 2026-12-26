import assert from "node:assert/strict";
import test from "node:test";
import { AuthenticationProviderUnavailableError } from "../src/auth/neon-token-verifier.js";
import { buildApp } from "../src/app.js";
import type { AppEnvironment } from "../src/config/env.js";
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

const database: DatabaseHealthPort = {
  ping: async () => undefined,
  close: async () => undefined,
};

test("versioned API routes fail closed when authentication is not configured", async () => {
  const app = await buildApp({ env, database });
  app.get("/v1/test-auth", async () => ({ ok: true }));

  try {
    const response = await app.inject({ method: "GET", url: "/v1/test-auth" });
    assert.equal(response.statusCode, 503);
    assert.equal(response.json().error.code, "AUTHENTICATION_NOT_CONFIGURED");
  } finally {
    await app.close();
  }
});

test("versioned API routes reject requests without a bearer token", async () => {
  const app = await buildApp({
    env,
    database,
    tokenVerifier: { verify: async () => null },
  });
  app.get("/v1/test-auth", async () => ({ ok: true }));

  try {
    const response = await app.inject({ method: "GET", url: "/v1/test-auth" });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().error.code, "UNAUTHENTICATED");
  } finally {
    await app.close();
  }
});

test("versioned API routes reject invalid bearer tokens", async () => {
  const app = await buildApp({
    env,
    database,
    tokenVerifier: { verify: async () => null },
  });
  app.get("/v1/test-auth", async () => ({ ok: true }));

  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/test-auth",
      headers: { authorization: "Bearer invalid-token" },
    });
    assert.equal(response.statusCode, 401);
  } finally {
    await app.close();
  }
});

test("authentication provider outages return 503 instead of invalid-token 401", async () => {
  const app = await buildApp({
    env,
    database,
    tokenVerifier: {
      verify: async () => {
        throw new AuthenticationProviderUnavailableError();
      },
    },
  });
  app.get("/v1/test-auth", async () => ({ ok: true }));

  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/test-auth",
      headers: { authorization: "Bearer valid-shaped-token" },
    });
    assert.equal(response.statusCode, 503);
    assert.equal(response.json().error.code, "AUTHENTICATION_PROVIDER_UNAVAILABLE");
  } finally {
    await app.close();
  }
});

test("verified bearer identity is attached to the request", async () => {
  const app = await buildApp({
    env,
    database,
    tokenVerifier: {
      verify: async (token) =>
        token === "valid-token"
          ? {
              subject: "neon-user-123",
              email: "patient@example.test",
              name: "Test Patient",
            }
          : null,
    },
  });
  app.get("/v1/test-auth", async (request) => ({
    subject: request.authPrincipal?.subject,
    email: request.authPrincipal?.email,
  }));

  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/test-auth",
      headers: { authorization: "Bearer valid-token" },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      subject: "neon-user-123",
      email: "patient@example.test",
    });
  } finally {
    await app.close();
  }
});
