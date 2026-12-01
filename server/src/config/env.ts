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

  /** Defaults to Render's RENDER_EXTERNAL_URL when deployed there, otherwise local dev URLs. */
  APP_ORIGIN: z.string().url().optional(),
  API_ORIGIN: z.string().url().optional(),
  /**
   * Origin that serves uploaded game files. A separate origin (e.g. games.example.com) gives the
   * strongest isolation. When it is unset in a deployment (or equals APP_ORIGIN), games are served
   * from the app's own domain inside an opaque-origin sandbox instead ("sandbox" isolation).
   */
  GAMES_PUBLIC_ORIGIN: z.string().url().optional(),
  RENDER_EXTERNAL_URL: z.string().url().optional(),

  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  ADMIN_BOOTSTRAP_TOKEN: z.string().optional().default(''),

  APP_TIMEZONE: z.string().default('Asia/Kolkata'),

  MAX_GAME_ARCHIVE_MB: z.coerce.number().positive().default(50),
  MAX_GAME_EXTRACTED_MB: z.coerce.number().positive().default(150),
  MAX_GAME_FILE_COUNT: z.coerce.number().int().positive().default(2000),
  MAX_IMAGE_UPLOAD_MB: z.coerce.number().positive().default(8),

  /**
   * local  – files on disk (needs a persistent disk in production)
   * gridfs – files in MongoDB GridFS (survives redeploys; ideal for Render / ephemeral hosts)
   * auto   – gridfs on Render, local elsewhere
   */
  GAME_STORAGE_PROVIDER: z.enum(['local', 'gridfs', 'auto']).default('auto'),
  GAME_STORAGE_PATH: z.string().default('./storage/games'),
  MEDIA_STORAGE_PATH: z.string().default('./storage/media'),
  UPLOAD_STAGING_PATH: z.string().default('./storage/staging'),

  /** Absolute or relative path to the built client (client/dist). Served in production when present. */
  CLIENT_DIST_PATH: z.string().optional(),
  TRUST_PROXY: z.string().optional().default(''),
  /**
   * Header that carries the visitor's real IP, set by the edge proxy (used for café Wi-Fi
   * detection). Defaults to cf-connecting-ip on Render (Cloudflare edge); otherwise req.ip.
   */
  CLIENT_IP_HEADER: z.string().optional(),
  COOKIE_SECURE: bool.optional(),
  BLOCKED_NICKNAME_WORDS: z.string().optional().default(''),
});

export type Env = Omit<z.infer<typeof EnvSchema>, 'APP_ORIGIN' | 'API_ORIGIN' | 'GAMES_PUBLIC_ORIGIN' | 'GAME_STORAGE_PROVIDER'> & {
  APP_ORIGIN: string;
  API_ORIGIN: string;
  GAMES_PUBLIC_ORIGIN: string;
  GAME_STORAGE_PROVIDER: 'local' | 'gridfs';
  /** origin = games on their own origin; sandbox = same domain, opaque-origin sandbox. */
  gameIsolation: 'origin' | 'sandbox';
  clientIpHeader: string;
  cookieSecure: boolean;
  gamesHost: string;
  blockedWords: string[];
};

let cached: Env | null = null;

const ORIGIN_KEYS = ['APP_ORIGIN', 'API_ORIGIN', 'GAMES_PUBLIC_ORIGIN', 'RENDER_EXTERNAL_URL'] as const;

/**
 * Hosting dashboards make it easy to save a variable with an empty value, or a domain without
 * "https://". Treat empty values as unset and turn bare hosts into origins, so the server starts
 * with sensible defaults instead of crashing.
 */
export function normalizeEnvSource(raw: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string') continue;
    const cleaned = value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (cleaned === '') continue;
    out[key] = cleaned;
  }
  for (const key of ORIGIN_KEYS) {
    if (out[key]) out[key] = normalizeOrigin(out[key]);
  }
  return out;
}

function normalizeOrigin(value: string) {
  let candidate = value;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = `${/^(localhost|127\.|\[::1\])/i.test(candidate) ? 'http' : 'https'}://${candidate}`;
  }
  try {
    const url = new URL(candidate);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : value;
  } catch {
    return value;
  }
}

export function loadEnv(rawSource: NodeJS.ProcessEnv = process.env): Env {
  const source = normalizeEnvSource(rawSource);
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => {
        const key = String(i.path[0] ?? '');
        // Origins are public values, so echo them to make the mistake obvious (never secrets).
        const shown = (ORIGIN_KEYS as readonly string[]).includes(key) ? ` (got "${source[key]}")` : '';
        return `  - ${i.path.join('.')}: ${i.message}${shown}`;
      })
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const e = parsed.data;
  const resolve = (p: string) => path.resolve(process.cwd(), p);
  const onRender = source.RENDER === 'true' || !!e.RENDER_EXTERNAL_URL;
  const appOrigin = stripSlash(e.APP_ORIGIN ?? e.RENDER_EXTERNAL_URL ?? 'http://localhost:5173');
  const apiOrigin = stripSlash(e.API_ORIGIN ?? (e.APP_ORIGIN || e.RENDER_EXTERNAL_URL ? appOrigin : 'http://localhost:4000'));
  const gamesOrigin = stripSlash(e.GAMES_PUBLIC_ORIGIN ?? (onRender || e.NODE_ENV === 'production' ? appOrigin : 'http://localhost:4001'));
  const gameIsolation = new URL(gamesOrigin).origin === new URL(appOrigin).origin ? 'sandbox' : 'origin';
  const storage = e.GAME_STORAGE_PROVIDER === 'auto' ? (onRender ? 'gridfs' : 'local') : e.GAME_STORAGE_PROVIDER;
  const env: Env = {
    ...e,
    APP_ORIGIN: appOrigin,
    API_ORIGIN: apiOrigin,
    GAMES_PUBLIC_ORIGIN: gamesOrigin,
    GAME_STORAGE_PROVIDER: storage,
    gameIsolation,
    clientIpHeader: (e.CLIENT_IP_HEADER ?? (onRender ? 'cf-connecting-ip' : '')).toLowerCase(),
    GAME_STORAGE_PATH: resolve(e.GAME_STORAGE_PATH),
    MEDIA_STORAGE_PATH: resolve(e.MEDIA_STORAGE_PATH),
    UPLOAD_STAGING_PATH: resolve(e.UPLOAD_STAGING_PATH),
    CLIENT_DIST_PATH: e.CLIENT_DIST_PATH ? resolve(e.CLIENT_DIST_PATH) : undefined,
    cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    gamesHost: new URL(gamesOrigin).host,
    blockedWords: e.BLOCKED_NICKNAME_WORDS.split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean),
  };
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
