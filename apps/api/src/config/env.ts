import { existsSync } from 'node:fs';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** The JWT_SECRET in .env.example; public, so production refuses it. */
const DEV_JWT_SECRET = 'dev-only-jwt-secret-not-for-production';

function isProxyRange(entry: string): boolean {
  if (['loopback', 'linklocal', 'uniquelocal'].includes(entry)) return true;
  const [address = '', prefix, ...rest] = entry.split('/');
  const bits = { 0: 0, 4: 32, 6: 128 }[isIP(address)] ?? 0;
  if (!bits || rest.length > 0) return false;
  return prefix === undefined || (/^[1-9]\d*$/.test(prefix) && Number(prefix) <= bits);
}

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// URL' }),
    REDIS_URL: z.url({ protocol: /^rediss?$/, error: 'must be a redis:// or rediss:// URL' }),
    // Reduced to the bare origin: browsers send no trailing slash or path, and CORS compares exactly.
    WEB_ORIGIN: z
      .url({
        protocol: /^https?$/,
        error: 'must be the web app origin, e.g. http://localhost:5173',
      })
      .transform((url) => new URL(url).origin),
    WORKER_HEARTBEAT_MS: z.coerce.number().int().min(100).default(60_000),
    JWT_SECRET: z.string({ error: 'is required' }).min(32, 'must be at least 32 characters'),
    // Proxies in front of the API, comma-separated: addresses, ranges, or Express's names for
    // private ranges. The client is the last address in X-Forwarded-For that isn't one of them.
    // One missing: clients behind it share an address and a rate limit. One too many: whoever
    // controls it can fake their address.
    TRUSTED_PROXIES: z
      .string()
      .default('')
      .transform((list) => list.split(',').flatMap((entry) => entry.trim() || []))
      .refine((list) => list.every(isProxyRange), {
        error: 'must list addresses, ranges like 10.0.0.0/8, or loopback, linklocal, uniquelocal',
      }),
    SMTP_URL: z.url({ protocol: /^smtps?$/, error: 'must be an smtp:// or smtps:// URL' }),
    MAIL_FROM: z.string().min(1).default('SeatLock <no-reply@seatlock.dev>'),
    // Test accounts (seed.ts). Outside production, `pnpm db:seed` needs neither.
    SEED_ON_START: z.stringbool().default(false),
    SEED_PASSWORD: z.string().min(10, 'must be at least 10 characters').optional(),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') return;
    const reject = (path: string, message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });
    if (env.JWT_SECRET === DEV_JWT_SECRET) reject('JWT_SECRET', 'must not be the example value');
    if (env.SEED_ON_START && !env.SEED_PASSWORD) {
      reject('SEED_PASSWORD', 'is required when SEED_ON_START is on');
    }
  });

export type AppConfig = z.infer<typeof EnvSchema>;

export class ConfigError extends Error {}

/** Parses and validates configuration; throws a readable ConfigError listing every problem. */
export function parseConfig(source: Record<string, string | undefined>): AppConfig {
  const result = EnvSchema.safeParse(source);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
  throw new ConfigError(`Invalid configuration:\n${lines.join('\n')}`);
}

/** Outside production, loads the repo-root .env (shared with docker compose) if it exists. */
export function loadDotEnv(): void {
  if (process.env.NODE_ENV === 'production') return;
  const file = fileURLToPath(new URL('../../../../.env', import.meta.url));
  if (existsSync(file)) process.loadEnvFile(file);
}

/** Entry-point helper: load and validate config, or print the problems and exit. */
export function loadConfigOrExit(): AppConfig {
  loadDotEnv();
  try {
    return parseConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    process.stderr.write(`${error.message}\nSee .env.example for every variable.\n`);
    process.exit(1);
  }
}
