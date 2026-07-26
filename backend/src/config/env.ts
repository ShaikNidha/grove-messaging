import 'dotenv/config';
import { z } from 'zod';

/**
 * Zod-validated environment. The process crashes at boot with a clear message
 * if anything is missing or malformed — no hardcoded ports/hosts/secrets anywhere else.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),

  DATABASE_URL: z.string().url(),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(1800),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  ADMIN_INVITE_SECRET: z.string().min(32, 'ADMIN_INVITE_SECRET must be at least 32 chars'),
  BCRYPT_COST: z.coerce.number().int().min(10).max(15).default(12),

  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  CORS_ORIGIN: z.string().url().default('http://localhost:5173'),

  UPLOAD_DIR: z.string().default('./uploads'),
  MAX_ATTACHMENT_BYTES: z.coerce.number().int().positive().default(20_971_520),

  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),

  WS_HEARTBEAT_MS: z.coerce.number().int().positive().default(30_000),

  // M7 — scheduled send
  SCHEDULE_TICK_MS: z.coerce.number().int().positive().default(15_000),
  SCHEDULE_MAX_DAYS: z.coerce.number().int().positive().default(90),
  SCHEDULE_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  SCHEDULE_BATCH: z.coerce.number().int().positive().default(100),
  SCHEDULE_STALE_SENDING_MS: z.coerce.number().int().positive().default(120_000),

  SEED_ADMIN_EMAIL: z.string().email().optional(),
  SEED_ADMIN_NAME: z.string().optional(),
  SEED_ADMIN_PASSWORD: z.string().optional(),
});

export type Config = z.infer<typeof EnvSchema>;

let cached: Config | null = null;

export function loadEnv(): Config {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    console.error(`\nInvalid environment configuration:\n${issues}\n`);
    process.exit(1);
  }
  cached = parsed.data;
  return cached;
}

export const config = loadEnv();
