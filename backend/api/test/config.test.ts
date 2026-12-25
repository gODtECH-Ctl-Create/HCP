import assert from "node:assert/strict";
import test from "node:test";
import { parseEnvironment } from "../src/config/env.js";

const validBase = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://hcp_test:secret@localhost:5432/hcp_test",
};

test("environment config applies safe defaults", () => {
  const env = parseEnvironment(validBase);

  assert.equal(env.API_HOST, "0.0.0.0");
  assert.equal(env.API_PORT, 4000);
  assert.equal(env.DATABASE_POOL_MAX, 5);
  assert.deepEqual(env.CORS_ALLOWED_ORIGINS, []);
  assert.equal(env.MIGRATION_DATABASE_URL, undefined);
});

test("an empty optional migration URL is treated as unset", () => {
  const env = parseEnvironment({
    ...validBase,
    MIGRATION_DATABASE_URL: "",
  });

  assert.equal(env.MIGRATION_DATABASE_URL, undefined);
});

test("migration connection URLs are validated when supplied", () => {
  const env = parseEnvironment({
    ...validBase,
    MIGRATION_DATABASE_URL:
      "postgresql://hcp_migrator:secret@localhost:5432/hcp_test",
  });

  assert.equal(
    env.MIGRATION_DATABASE_URL,
    "postgresql://hcp_migrator:secret@localhost:5432/hcp_test",
  );
});

test("invalid database URLs fail configuration parsing", () => {
  assert.throws(
    () => parseEnvironment({ ...validBase, DATABASE_URL: "not-a-url" }),
    /Invalid environment configuration/,
  );
});
