import { one, run } from './db.js';
import { HttpError, type Ctx, type Guard } from './http.js';
import { networkKey } from './ip.js';

/**
 * Per-visitor request limits, counted in D1 so they hold across every Cloudflare location.
 * IPv6 visitors are counted per /64 (one household or café connection).
 */
function limiter(bucket: string, max: number, windowMs: number, message: string): Guard {
  return async (ctx: Ctx) => {
    if (!ctx.cfg.rateLimits) return;
    const client = (ctx.ip && networkKey(ctx.ip)?.value) || 'unknown';
    const now = Date.now();
    const row = await one<{ n: number }>(
      ctx.db,
      'SELECT COUNT(*) AS n FROM rate_hits WHERE bucket = ? AND client = ? AND at > ?',
      bucket,
      client,
      now - windowMs,
    );
    if ((row?.n ?? 0) >= max) {
      ctx.headers.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      throw new HttpError(429, 'rate_limited', message);
    }
    await run(ctx.db, 'INSERT INTO rate_hits (bucket, client, at) VALUES (?, ?, ?)', bucket, client, now);
    // Forget old hits now and then.
    if (Math.random() < 0.02) ctx.waitUntil(run(ctx.db, 'DELETE FROM rate_hits WHERE at < ?', now - 24 * 60 * 60_000));
  };
}

export const guestCreateLimit = limiter('guest', 30, 60 * 60_000, 'Too many new players from this network. Please try again later.');
export const scoreLimit = limiter('score', 60, 60_000, 'Too many score submissions.');
export const loginLimit = limiter('login', 10, 15 * 60_000, 'Too many sign-in attempts. Please wait 15 minutes.');
