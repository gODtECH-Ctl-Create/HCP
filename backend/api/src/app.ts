import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type { AppEnvironment } from "./config/env.js";
import type { DatabaseHealthPort } from "./database/health-port.js";
import type { AppDatabase } from "./database/app-database.js";
import type { AuthPrincipal, TokenVerifier } from "./auth/types.js";
import { AuthenticationProviderUnavailableError } from "./auth/neon-token-verifier.js";
import { IdentityResolutionError } from "./services/identity-service.js";
import healthRoutes from "./routes/health.js";
import profileRoutes from "./routes/profiles.js";
import professionalManagementRoutes from "./routes/professional-management.js";
import consultationRoutes from "./routes/consultations.js";

declare module "fastify" {
  interface FastifyRequest {
    authPrincipal: AuthPrincipal | null;
  }
}

interface BuildAppOptions {
  env: AppEnvironment;
  database: DatabaseHealthPort;
  profileDatabase?: AppDatabase;
  tokenVerifier?: TokenVerifier;
}

export async function buildApp({
  env,
  database,
  profileDatabase,
  tokenVerifier,
}: BuildAppOptions) {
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

  app.decorateRequest("authPrincipal", null);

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

  app.addHook("preHandler", async (request, reply) => {
    if (!request.url.startsWith("/v1/")) return;

    if (!tokenVerifier) {
      return reply.code(503).send({
        error: {
          code: "AUTHENTICATION_NOT_CONFIGURED",
          message: "Authentication is not configured for this environment.",
        },
      });
    }

    const authorization = request.headers.authorization;
    const match = authorization?.match(/^Bearer\s+(.+)$/i);
    if (!match?.[1]) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid sign-in is required." },
      });
    }

    let principal: AuthPrincipal | null;
    try {
      principal = await tokenVerifier.verify(match[1]);
    } catch (error) {
      if (error instanceof AuthenticationProviderUnavailableError) {
        request.log.warn({ err: error }, "Authentication provider is unavailable");
        return reply.code(503).send({
          error: {
            code: "AUTHENTICATION_PROVIDER_UNAVAILABLE",
            message: "Sign-in verification is temporarily unavailable. Please try again shortly.",
          },
        });
      }
      throw error;
    }

    if (!principal) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "The access token is invalid or expired." },
      });
    }

    request.authPrincipal = principal;
  });

  await app.register(healthRoutes, { database });

  if (profileDatabase) {
    await app.register(profileRoutes, { database: profileDatabase });
    await app.register(professionalManagementRoutes, { database: profileDatabase });
    await app.register(consultationRoutes, { database: profileDatabase });
  }

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({
      error: { code: "NOT_FOUND", message: "The requested route was not found." },
    });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof IdentityResolutionError) {
      return reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }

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
