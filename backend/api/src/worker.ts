import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { parseEnvironment } from "./config/env.js";
import { runDispatchCycle } from "./services/consultation-dispatcher.js";

dotenv.config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

const POLL_INTERVAL_MS = 5_000;
const BATCH_SIZE = 20;

async function startWorker() {
  const env = parseEnvironment();
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: Math.max(2, Math.min(env.DATABASE_POOL_MAX, 10)),
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    application_name: "hcp-consultation-dispatcher",
  });

  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  process.stdout.write("HCP consultation dispatcher started.\n");

  try {
    while (!stopping) {
      try {
        const result = await runDispatchCycle(
          { connect: pool.connect.bind(pool) },
          BATCH_SIZE,
        );
        if (result.expiredOffers || result.expiredRequests || result.dispatched) {
          process.stdout.write(`Dispatch cycle: ${JSON.stringify(result)}\n`);
        }
      } catch (error) {
        process.stderr.write(
          `Dispatch cycle failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
        );
      }

      if (!stopping) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    }
  } finally {
    await pool.end();
    process.stdout.write("HCP consultation dispatcher stopped.\n");
  }
}

startWorker().catch((error: unknown) => {
  process.stderr.write(
    `Failed to start HCP consultation dispatcher: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
