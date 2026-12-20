import type { Bindings } from './platform.js';
import { HttpError } from './http.js';

export interface Config {
  secret: string;
  bootstrapToken: string;
  timezone: string;
  blockedWords: string[];
  maxExtractedBytes: number;
  maxFileCount: number;
  maxFileBytes: number;
  maxImageBytes: number;
  rateLimits: boolean;
}

const MB = 1024 * 1024;
const cache = new WeakMap<object, Config>();

function num(value: string | undefined, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function clean(value: string | undefined) {
  return (value ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

/** Reads the Worker settings once per isolate. Throws a clear 503 when a required secret is missing. */
export function config(env: Bindings): Config {
  const hit = cache.get(env);
  if (hit) return hit;
  const secret = clean(env.SESSION_SECRET);
  if (secret.length < 32) {
    throw new HttpError(503, 'not_configured', 'The games need the SESSION_SECRET secret (32+ characters). See docs/cloudflare.md.');
  }
  const value: Config = {
    secret,
    bootstrapToken: clean(env.ADMIN_BOOTSTRAP_TOKEN),
    timezone: clean(env.APP_TIMEZONE) || 'Asia/Kolkata',
    blockedWords: clean(env.BLOCKED_NICKNAME_WORDS)
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean),
    maxExtractedBytes: num(env.MAX_GAME_EXTRACTED_MB, 150) * MB,
    maxFileCount: Math.floor(num(env.MAX_GAME_FILE_COUNT, 2000)),
    // A Workers request body can be up to 100 MB on every plan.
    maxFileBytes: Math.min(num(env.MAX_GAME_FILE_MB, 50), 95) * MB,
    maxImageBytes: num(env.MAX_IMAGE_UPLOAD_MB, 8) * MB,
    rateLimits: clean(env.DISABLE_RATE_LIMITS) !== '1',
  };
  cache.set(env, value);
  return value;
}
