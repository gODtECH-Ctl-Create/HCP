import { z } from "zod";

const OptionalUrl = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().url().optional(),
);

const EnvironmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: z.string().min(1).default("0.0.0.0"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid PostgreSQL URL"),
  MIGRATION_DATABASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
  NEON_AUTH_BASE_URL: OptionalUrl,
  NEON_AUTH_JWKS_URL: OptionalUrl,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(30).default(5),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(120),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).default(60_000),
}).superRefine((value, context) => {
  if (Boolean(value.NEON_AUTH_BASE_URL) !== Boolean(value.NEON_AUTH_JWKS_URL)) {
    context.addIssue({
      code: "custom",
      message: "NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL must be set together.",
      path: ["NEON_AUTH_BASE_URL"],
    });
  }
});

export type AppEnvironment = z.infer<typeof EnvironmentSchema>;

export function parseEnvironment(
  source: Record<string, string | undefined> = process.env,
): AppEnvironment {
  const result = EnvironmentSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");

    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return result.data;
}
