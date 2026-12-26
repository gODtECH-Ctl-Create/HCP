import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { buildApp } from "./app.js";
import { parseEnvironment } from "./config/env.js";
import { createNeonTokenVerifier } from "./auth/neon-token-verifier.js";

dotenv.config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

async function startServer() {
  const env = parseEnvironment();
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    application_name: "hcp-api",
  });

  const database = {
    query: pool.query.bind(pool),
    connect: pool.connect.bind(pool),
    ping: async () => {
      await pool.query("SELECT 1");
    },
    close: async () => {
      await pool.end();
    },
  };

  const tokenVerifier =
    env.NEON_AUTH_BASE_URL && env.NEON_AUTH_JWKS_URL
      ? createNeonTokenVerifier(
          env.NEON_AUTH_BASE_URL,
          env.NEON_AUTH_JWKS_URL,
        )
      : undefined;

  const app = await buildApp({
    env,
    database,
    profileDatabase: database,
    tokenVerifier,
  });

  pool.on("error", (error) => {
    app.log.error({ err: error }, "Unexpected idle PostgreSQL client error");
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "Shutting down HCP API");
    await app.close();
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ host: env.API_HOST, port: env.API_PORT });
  app.log.info(
    { host: env.API_HOST, port: env.API_PORT },
    "HCP API is listening",
  );
}

startServer().catch((error: unknown) => {
  process.stderr.write(
    `Failed to start HCP API: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
