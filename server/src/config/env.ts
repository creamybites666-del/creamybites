import path from 'node:path';
import { z } from 'zod';

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => v === true || v === 'true' || v === '1');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Optional: serve the isolated game origin on its own port (local development). */
  GAMES_PORT: z.coerce.number().int().positive().optional(),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/creamy-bites'),

  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  API_ORIGIN: z.string().url().default('http://localhost:4000'),
  GAMES_PUBLIC_ORIGIN: z.string().url().default('http://localhost:4001'),

  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  ADMIN_BOOTSTRAP_TOKEN: z.string().optional().default(''),

  APP_TIMEZONE: z.string().default('Asia/Kolkata'),

  MAX_GAME_ARCHIVE_MB: z.coerce.number().positive().default(50),
  MAX_GAME_EXTRACTED_MB: z.coerce.number().positive().default(150),
  MAX_GAME_FILE_COUNT: z.coerce.number().int().positive().default(2000),
  MAX_IMAGE_UPLOAD_MB: z.coerce.number().positive().default(8),

  GAME_STORAGE_PROVIDER: z.enum(['local']).default('local'),
  GAME_STORAGE_PATH: z.string().default('./storage/games'),
  MEDIA_STORAGE_PATH: z.string().default('./storage/media'),
  UPLOAD_STAGING_PATH: z.string().default('./storage/staging'),

  /** Absolute or relative path to the built client (client/dist). Served in production when present. */
  CLIENT_DIST_PATH: z.string().optional(),
  TRUST_PROXY: z.string().optional().default(''),
  COOKIE_SECURE: bool.optional(),
  BLOCKED_NICKNAME_WORDS: z.string().optional().default(''),
});

export type Env = z.infer<typeof EnvSchema> & {
  cookieSecure: boolean;
  gamesHost: string;
  blockedWords: string[];
};

let cached: Env | null = null;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const e = parsed.data;
  const resolve = (p: string) => path.resolve(process.cwd(), p);
  const env: Env = {
    ...e,
    APP_ORIGIN: stripSlash(e.APP_ORIGIN),
    API_ORIGIN: stripSlash(e.API_ORIGIN),
    GAMES_PUBLIC_ORIGIN: stripSlash(e.GAMES_PUBLIC_ORIGIN),
    GAME_STORAGE_PATH: resolve(e.GAME_STORAGE_PATH),
    MEDIA_STORAGE_PATH: resolve(e.MEDIA_STORAGE_PATH),
    UPLOAD_STAGING_PATH: resolve(e.UPLOAD_STAGING_PATH),
    CLIENT_DIST_PATH: e.CLIENT_DIST_PATH ? resolve(e.CLIENT_DIST_PATH) : undefined,
    cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    gamesHost: new URL(e.GAMES_PUBLIC_ORIGIN).host,
    blockedWords: e.BLOCKED_NICKNAME_WORDS.split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean),
  };
  if (env.NODE_ENV === 'production') {
    if (new URL(env.GAMES_PUBLIC_ORIGIN).origin === new URL(env.APP_ORIGIN).origin) {
      throw new Error('GAMES_PUBLIC_ORIGIN must be a different origin from APP_ORIGIN (security isolation).');
    }
  }
  return env;
}

export function setEnv(env: Env) {
  cached = env;
}

export function env(): Env {
  if (!cached) cached = loadEnv();
  return cached;
}

function stripSlash(s: string) {
  return s.replace(/\/+$/, '');
}
