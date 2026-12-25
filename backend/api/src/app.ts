import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { AppEnvironment } from "./config/env.js";
import type { DatabaseHealthPort } from "./database/health-port.js";
import healthRoutes from "./routes/health.js";

interface BuildAppOptions {
  env: AppEnvironment;
  database: DatabaseHealthPort;
}

export async function buildApp({ env, database }: BuildAppOptions) {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          'res.headers["set-cookie"]',
        ],
        censor: "[REDACTED]",
      },
    },
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    trustProxy: false,
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: env.CORS_ALLOWED_ORIGINS.length
      ? env.CORS_ALLOWED_ORIGINS
      : false,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW_MS,
  });

  await app.register(healthRoutes, { database });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({
      error: { code: "NOT_FOUND", message: "The requested route was not found." },
    });
  });

  app.setErrorHandler((error, request, reply) => {
    const statusCode =
      error instanceof Error &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : 500;

    if (statusCode >= 400 && statusCode < 500) {
      const code = statusCode === 429 ? "RATE_LIMITED" : "REQUEST_REJECTED";
      return reply.code(statusCode).send({
        error: {
          code,
          message:
            statusCode === 429
              ? "Too many requests. Please try again shortly."
              : "The request could not be processed.",
        },
      });
    }

    request.log.error({ err: error }, "Unhandled API error");
    return reply.code(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  });

  app.addHook("onClose", async () => {
    await database.close();
  });

  return app;
}
