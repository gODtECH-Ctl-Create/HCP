import type { FastifyPluginAsync } from "fastify";
import type { DatabaseHealthPort } from "../database/health-port.js";

interface HealthRouteOptions {
  database: DatabaseHealthPort;
}

const healthRoutes: FastifyPluginAsync<HealthRouteOptions> = async (
  app,
  { database },
) => {
  app.get(
    "/health/live",
    { config: { rateLimit: false } },
    async () => ({ status: "ok" as const }),
  );

  app.get(
    "/health/ready",
    { config: { rateLimit: false } },
    async (request, reply) => {
      try {
        await database.ping();
        return {
          status: "ok" as const,
          dependencies: { database: "ok" as const },
        };
      } catch (error) {
        request.log.error({ err: error }, "Database readiness check failed");
        return reply.code(503).send({
          status: "not_ready" as const,
          dependencies: { database: "unavailable" as const },
        });
      }
    },
  );
};

export default healthRoutes;
