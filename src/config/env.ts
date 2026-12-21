import { z } from 'zod';

const isOrigin = (value: string): boolean => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  } catch {
    return false;
  }
};

const port = z.coerce.number().int().min(1).max(65535);

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_HOST: z.string().min(1),
  REDIS_PORT: port.default(6379),
  PORT: port.default(3000),
  CORS_ORIGINS: z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    )
    .pipe(
      z
        .array(
          z.string().refine(isOrigin, {
            message: 'must be an http(s) origin without path or wildcard',
          }),
        )
        .min(1),
    ),
  LIVE_DEMO_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  DEMO_SESSION_SECRET: z.string().min(32),
  SECRET_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'must be 32 bytes encoded as hex'),
  QUEUE_PREFIX: z.string().min(1).default('bull'),
  // Capped so that API and worker pools fit PostgreSQL's 100 connections.
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(40).default(10),
  DELIVERY_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  DELIVERY_BACKOFF_BASE_MS: z.coerce
    .number()
    .int()
    .min(1)
    .max(60_000)
    .default(2000),
  INGEST_RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .max(100_000)
    .default(600),
  DEMO_SESSION_RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .max(1000)
    .default(10),
  REPLAY_RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .max(1000)
    .default(10),
  // Number of reverse proxies in front of the API, used to find the client IP.
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  SANDBOX_BASE_URL: z.string().refine(isOrigin, {
    message: 'must be an http(s) origin without path',
  }),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}
