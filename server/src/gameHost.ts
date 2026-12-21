import { verifyLaunch, verifyPreview } from './crypto.js';
import { one } from './db.js';
import type { Ctx } from './http.js';
import { contentTypeOf } from './packageRules.js';
import { checkAccess, getPlaySettings } from './playAccess.js';
import { requireBucket, serveObject } from './storage.js';

/**
 * Uploaded game files, served from R2 on the same domain under /g, /s and /p.
 *
 * Every file is sent with a Content-Security-Policy "sandbox" directive, so the browser runs game
 * code in a unique opaque origin even though it shares the Creamy Bites domain: it cannot read the
 * site's cookies or storage, or call its API as the player.
 */

const cache = new Map<string, { ok: boolean; at: number }>();
const CACHE_MS = 15_000;
const listeners: (() => void)[] = [];

export function onGameHostInvalidate(fn: () => void) {
  listeners.push(fn);
}

export function invalidateGameHostCache() {
  cache.clear();
  for (const fn of listeners) fn();
}

const ID = /^[a-f0-9]{24}$/;

async function isServable(ctx: Ctx, gameId: string, pkgId: string) {
  const key = `${gameId}:${pkgId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.ok;
  let ok = false;
  if (ID.test(gameId) && ID.test(pkgId)) {
    const row = await one(
      ctx.db,
      `SELECT g.id FROM games g JOIN game_packages p ON p.id = g.active_package
       WHERE g.id = ? AND g.published = 1 AND g.active_package = ? AND p.game_id = g.id AND p.status = 'active'`,
      gameId,
      pkgId,
    );
    ok = !!row;
  }
  cache.set(key, { ok, at: Date.now() });
  return ok;
}

function gameHeaders(origin: string): Record<string, string> {
  // The document runs in an opaque origin, so the real origin is named explicitly.
  const self = `'self' ${origin}`;
  const csp = [
    `default-src ${self}`,
    `script-src ${self} 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:`,
    `style-src ${self} 'unsafe-inline'`,
    `img-src ${self} data: blob:`,
    `media-src ${self} data: blob:`,
    `font-src ${self} data:`,
    `connect-src ${self} data: blob:`,
    `worker-src ${self} blob:`,
    "frame-src 'none'",
    "object-src 'none'",
    `base-uri ${self}`,
    "form-action 'none'",
    `frame-ancestors ${origin}`,
    'sandbox allow-scripts allow-pointer-lock',
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    // An opaque-origin game loads its own fonts, sounds and modules cross-origin.
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), display-capture=()',
  };
}

const text = (status: number, body: string) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

async function sendFile(ctx: Ctx, gameId: string, pkgId: string, rest: string, preview: boolean) {
  let segments: string[];
  try {
    segments = rest.split('/').map((s) => decodeURIComponent(s));
  } catch {
    return text(404, 'Not found');
  }
  if (!rest || segments.some((s) => !s || s === '.' || s === '..' || s.startsWith('.') || s.includes('\0') || s.includes('\\'))) {
    return text(404, 'Not found');
  }
  const rel = segments.join('/');
  const isHtml = /\.html?$/i.test(rel);
  const res = await serveObject(ctx.req, requireBucket(ctx), `games/${gameId}/${pkgId}/${rel}`, {
    contentType: contentTypeOf(rel),
    cacheControl: preview ? 'no-store' : isHtml ? 'public, max-age=300' : 'public, max-age=31536000, immutable',
    headers: gameHeaders(ctx.url.origin),
  });
  return res ?? text(404, 'Not found');
}

/** Handles /g, /s and /p. Returns null for any other path. */
export async function handleGameFile(ctx: Ctx): Promise<Response | null> {
  const path = ctx.url.pathname;
  if (ctx.req.method !== 'GET' && ctx.req.method !== 'HEAD') {
    if (/^\/(g|s|p)\//.test(path)) return text(405, 'Method not allowed');
    return null;
  }

  // Open link: /g/<game>/<package>/<file> — switched off in café-only mode.
  let m = /^\/g\/([^/]+)\/([^/]+)\/(.+)$/.exec(path);
  if (m) {
    const [, gameId, pkgId, rest] = m as unknown as [string, string, string, string];
    if ((await getPlaySettings(ctx.db)).cafeOnly) return text(403, 'This game can only be played at Creamy Bites.');
    if (!(await isServable(ctx, gameId, pkgId))) return text(404, 'Game not available');
    return sendFile(ctx, gameId, pkgId, rest, false);
  }

  // Signed, expiring launch link from /api/play/launch for visitors allowed to play.
  m = /^\/s\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(path);
  if (m) {
    const [, exp, sig, gameId, pkgId, rest] = m as unknown as [string, string, string, string, string, string];
    if (!(await checkAccess(ctx)).allowed) return text(403, 'This game can only be played on the café Wi-Fi.');
    if (!(await verifyLaunch(ctx.cfg.secret, gameId, pkgId, Number(exp), sig))) {
      return text(403, 'This game link has expired. Open the game again from Creamy Bites.');
    }
    if (!(await isServable(ctx, gameId, pkgId))) return text(404, 'Game not available');
    return sendFile(ctx, gameId, pkgId, rest, false);
  }

  // Signed, expiring admin preview of any uploaded version (including unpublished ones).
  m = /^\/p\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(path);
  if (m) {
    const [, exp, sig, gameId, pkgId, rest] = m as unknown as [string, string, string, string, string, string];
    if (!ID.test(gameId) || !ID.test(pkgId) || !(await verifyPreview(ctx.cfg.secret, gameId, pkgId, Number(exp), sig))) {
      return text(403, 'Preview link expired');
    }
    return sendFile(ctx, gameId, pkgId, rest, true);
  }

  if (/^\/(g|s|p)\//.test(path)) return text(404, 'Not found');
  return null;
}
