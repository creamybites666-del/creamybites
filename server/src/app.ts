import * as adminAuth from './api/adminAuth.js';
import * as content from './api/adminContent.js';
import * as adminGames from './api/adminGames.js';
import * as manage from './api/adminManage.js';
import * as guest from './api/guest.js';
import * as play from './api/play.js';
import * as pub from './api/public.js';
import * as sessions from './api/sessions.js';
import { loadAdmin, loadGuest, requireAdmin, requireGuest } from './auth.js';
import { config } from './config.js';
import type { ImageAsset } from './constants.js';
import { ensureSchema, one, parseJson } from './db.js';
import { handleGameFile, onGameHostInvalidate } from './gameHost.js';
import { errorResponse, forbidden, readJson, Router, type Ctx } from './http.js';
import type { Bindings, ExecutionContext } from './platform.js';
import { guestCreateLimit, loginLimit, scoreLimit } from './rateLimit.js';
import { serveObject } from './storage.js';

// ---------------------------------------------------------------------------
// API routes
// ---------------------------------------------------------------------------

const api = new Router()
  // Public
  .get('/api/config', pub.getConfig)
  .get('/api/home', pub.getHome)
  .get('/api/games', pub.listGames)
  .get('/api/games/:slug', pub.getGame)
  .get('/api/leaderboard/:slug', pub.getGameLeaderboard)
  .get('/api/challenges', pub.listChallenges)
  .get('/api/content/site', pub.getSite)
  .get('/api/menu', pub.getMenu)
  // Guest player (no login)
  .get('/api/guest/me', guest.getMe)
  .post('/api/guest', guestCreateLimit, guest.createGuest)
  .patch('/api/guest/me', requireGuest, guest.updateMe)
  .delete('/api/guest/me', requireGuest, guest.deleteMe)
  .get('/api/guest/me/profile', requireGuest, guest.getProfile)
  // Café-only play
  .get('/api/play/access', play.getAccess)
  .get('/api/play/launch/:slug', play.launch)
  .post('/api/counter/heartbeat', play.counterHeartbeat)
  // Game sessions
  .post('/api/sessions', requireGuest, sessions.startSession)
  .post('/api/sessions/:id/score', scoreLimit, requireGuest, sessions.submitScore)
  .post('/api/sessions/:id/complete', requireGuest, sessions.completeSession)
  .post('/api/sessions/:id/error', scoreLimit, requireGuest, sessions.reportError)
  .post('/api/sessions/:id/end', requireGuest, sessions.endSession);

const admin = new Router()
  .get('/api/admin/status', adminAuth.status)
  .post('/api/admin/bootstrap', loginLimit, adminAuth.bootstrap)
  .post('/api/admin/login', loginLimit, adminAuth.login)
  .post('/api/admin/logout', adminAuth.logout)

  .get('/api/admin/me', requireAdmin, adminAuth.me)
  .post('/api/admin/me/password', requireAdmin, loginLimit, adminAuth.changePassword)

  .get('/api/admin/games', requireAdmin, adminGames.listGames)
  .post('/api/admin/games', requireAdmin, adminGames.createGame)
  .get('/api/admin/games/:id', requireAdmin, adminGames.getGame)
  .patch('/api/admin/games/:id', requireAdmin, adminGames.updateGame)
  .delete('/api/admin/games/:id', requireAdmin, adminGames.deleteGame)
  .post('/api/admin/games/:id/publish', requireAdmin, adminGames.setPublished)
  .post('/api/admin/games/:id/thumbnail', requireAdmin, adminGames.uploadThumbnail)
  .post('/api/admin/games/:id/packages', requireAdmin, adminGames.startPackage)
  .put('/api/admin/games/:id/packages/:pkgId/files/*path', requireAdmin, adminGames.putPackageFile)
  .post('/api/admin/games/:id/packages/:pkgId/finish', requireAdmin, adminGames.finishPackage)
  .patch('/api/admin/games/:id/packages/:pkgId', requireAdmin, adminGames.updatePackage)
  .post('/api/admin/games/:id/packages/:pkgId/activate', requireAdmin, adminGames.activatePackage)
  .delete('/api/admin/games/:id/packages/:pkgId', requireAdmin, adminGames.deletePackage)
  .get('/api/admin/games/:id/packages/:pkgId/preview', requireAdmin, adminGames.previewPackage)

  .get('/api/admin/players', requireAdmin, manage.listPlayers)
  .patch('/api/admin/players/:id', requireAdmin, manage.moderatePlayer)
  .delete('/api/admin/players/:id', requireAdmin, manage.deletePlayer)
  .get('/api/admin/scores', requireAdmin, manage.listScores)
  .patch('/api/admin/scores/:id', requireAdmin, manage.moderateScore)
  .delete('/api/admin/scores/:id', requireAdmin, manage.deleteScore)

  .get('/api/admin/challenges', requireAdmin, manage.listChallenges)
  .post('/api/admin/challenges', requireAdmin, manage.createChallenge)
  .put('/api/admin/challenges/:id', requireAdmin, manage.updateChallenge)
  .delete('/api/admin/challenges/:id', requireAdmin, manage.deleteChallenge)

  .get('/api/admin/play', requireAdmin, play.getPlayAdmin)
  .put('/api/admin/play', requireAdmin, play.updatePlay)
  .post('/api/admin/play/networks/trust-current', requireAdmin, play.trustCurrentNetwork)
  .delete('/api/admin/play/networks/:id', requireAdmin, play.removeNetwork)
  .post('/api/admin/play/counter-key', requireAdmin, play.createCounterKey)

  .get('/api/admin/analytics', requireAdmin, manage.analytics)
  .get('/api/admin/audit', requireAdmin, manage.auditLog)

  .get('/api/admin/content/site', requireAdmin, content.getSite)
  .put('/api/admin/content/site', requireAdmin, content.updateSite)
  .post('/api/admin/content/about-images', requireAdmin, content.uploadAboutImage)
  .delete('/api/admin/content/about-images/:index', requireAdmin, content.deleteAboutImage)
  .post('/api/admin/content/banners', requireAdmin, content.createBanner)
  .put('/api/admin/content/banners/:id', requireAdmin, content.updateBanner)
  .post('/api/admin/content/banners/:id/image', requireAdmin, content.uploadBannerImage)
  .delete('/api/admin/content/banners/:id', requireAdmin, content.deleteBanner)

  .get('/api/admin/menu', requireAdmin, content.getMenuAdmin)
  .post('/api/admin/menu/categories', requireAdmin, content.createCategory)
  .put('/api/admin/menu/categories/:id', requireAdmin, content.updateCategory)
  .delete('/api/admin/menu/categories/:id', requireAdmin, content.deleteCategory)
  .post('/api/admin/menu/items', requireAdmin, content.createItem)
  .post('/api/admin/menu/items/reorder', requireAdmin, content.reorderItems)
  .put('/api/admin/menu/items/:id', requireAdmin, content.updateItem)
  .post('/api/admin/menu/items/:id/image', requireAdmin, content.uploadItemImage)
  .delete('/api/admin/menu/items/:id', requireAdmin, content.deleteItem);

// ---------------------------------------------------------------------------
// Request context
// ---------------------------------------------------------------------------

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function makeCtx(req: Request, env: Bindings, exec: ExecutionContext, url: URL): Ctx {
  let body: Promise<unknown> | undefined;
  return {
    req,
    url,
    env,
    get cfg() {
      return config(env);
    },
    db: env.DB,
    bucket: env.BUCKET ?? null,
    params: {},
    query: url.searchParams,
    headers: new Headers(),
    // Set by Cloudflare itself; visitors cannot forge it.
    ip: req.headers.get('cf-connecting-ip'),
    local: LOCAL_HOSTS.has(url.hostname),
    guest: null,
    admin: null,
    waitUntil: (p) => exec.waitUntil(p.catch((err) => console.error('[background]', err))),
    body: () => (body ??= readJson(req)),
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated endpoints: changes must come from this site's own pages.
 * Browsers always send Origin on cross-origin POST/PUT/PATCH/DELETE requests.
 */
function sameOriginOnly(ctx: Ctx) {
  if (SAFE_METHODS.has(ctx.req.method)) return;
  const origin = ctx.req.headers.get('origin');
  if (origin && origin !== ctx.url.origin) throw forbidden('Cross-origin request blocked.');
  if (ctx.req.headers.get('sec-fetch-site') === 'cross-site') throw forbidden('Cross-site request blocked.');
}

async function handleApi(ctx: Ctx): Promise<Response> {
  const path = ctx.url.pathname;
  if (path === '/api/health' || path === '/api/health/') return Response.json({ ok: true });
  const isAdmin = path === '/api/admin' || path.startsWith('/api/admin/');
  try {
    void ctx.cfg; // fails with a clear message when SESSION_SECRET is missing
    sameOriginOnly(ctx);
    const hit = (isAdmin ? admin : api).match(ctx.req.method, path);
    if (!hit) return Response.json({ error: 'not_found', message: 'Not found' }, { status: 404 });
    ctx.params = hit.params;
    await ensureSchema(ctx.db);
    if (isAdmin) {
      ctx.headers.set('Cache-Control', 'no-store');
      await loadAdmin(ctx);
    } else {
      await loadGuest(ctx);
    }
    for (const guard of hit.route.guards) await guard(ctx);
    const res = await hit.route.handler(ctx);
    return ctx.req.method === 'HEAD' ? new Response(null, res) : res;
  } catch (err) {
    const res = errorResponse(err, ctx.req.method, path);
    const retry = ctx.headers.get('Retry-After');
    if (retry) res.headers.set('Retry-After', retry);
    if (isAdmin) res.headers.set('Cache-Control', 'no-store');
    return res;
  }
}

// ---------------------------------------------------------------------------
// Uploaded photos (/media) and the games website (built client in ASSETS)
// ---------------------------------------------------------------------------

async function handleMedia(ctx: Ctx): Promise<Response> {
  const rel = ctx.url.pathname.slice('/media/'.length);
  const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
  if (!ctx.bucket || !/^[a-z]+\/[A-Za-z0-9_-]+-\d+\.webp$/.test(rel)) return notFound();
  const res = await serveObject(ctx.req, ctx.bucket, `media/${rel}`, {
    contentType: 'image/webp',
    cacheControl: 'public, max-age=31536000, immutable',
    headers: { 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-site' },
  });
  return res ?? notFound();
}

const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' https://www.google.com https://maps.google.com",
  "manifest-src 'self'",
  "worker-src 'self'",
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function appHeaders(res: Response, https: boolean) {
  const out = new Response(res.body, res);
  out.headers.set('Content-Security-Policy', https ? `${APP_CSP}; upgrade-insecure-requests` : APP_CSP);
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  out.headers.set('Cross-Origin-Resource-Policy', 'same-site');
  out.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  out.headers.set('X-Frame-Options', 'SAMEORIGIN');
  out.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(self)');
  return out;
}

// Must match the client: desktop HeroSlides first slide (>= 1024px) and MobileFeaturedGame below that.
const FEATURED_SIZES = '(min-width: 1280px) 640px, (min-width: 1024px) 52vw, (min-width: 560px) 300px, 84vw';
let featured: { at: number; tag: string } | null = null;
onGameHostInvalidate(() => (featured = null));

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** A high-priority preload for the featured game's picture (the homepage's largest image). */
async function featuredPreload(ctx: Ctx) {
  if (featured && Date.now() - featured.at < 60_000) return featured.tag;
  let tag = '';
  try {
    await ensureSchema(ctx.db);
    const base = `published = 1 AND active_package IS NOT NULL`;
    const row =
      (await one<{ thumbnail: string | null }>(ctx.db, `SELECT thumbnail FROM games WHERE ${base} AND featured = 1 ORDER BY sort_order, published_at DESC, id LIMIT 1`)) ??
      (await one<{ thumbnail: string | null }>(ctx.db, `SELECT thumbnail FROM games WHERE ${base} ORDER BY play_count DESC, sort_order, published_at DESC, id LIMIT 1`));
    const img = parseJson<ImageAsset | null>(row?.thumbnail, null);
    if (img?.base?.startsWith('/media/') && img.widths?.length) {
      const srcset = img.widths.map((w) => `${img.base}-${w}.webp ${w}w`).join(', ');
      tag = `<link rel="preload" as="image" type="image/webp" imagesrcset="${escapeAttr(srcset)}" imagesizes="${FEATURED_SIZES}" fetchpriority="high">`;
    }
  } catch {
    tag = '';
  }
  featured = { at: Date.now(), tag };
  return tag;
}

async function handleSite(ctx: Ctx): Promise<Response> {
  const { req, url, env } = ctx;
  const https = url.protocol === 'https:';
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });

  if (url.pathname !== '/' && url.pathname !== '/index.html') {
    const asset = await env.ASSETS.fetch(new Request(url, req));
    if (asset.status !== 404) {
      const res = new Response(asset.body, asset);
      if (url.pathname.startsWith('/assets/')) res.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      else if (url.pathname === '/sw.js' || url.pathname.endsWith('.webmanifest')) res.headers.set('Cache-Control', 'no-cache');
      return appHeaders(res, https);
    }
    // A missing file (has an extension) is a real 404; anything else is a page of the app.
    if (/\.[a-z0-9]+$/i.test(url.pathname)) return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
  }

  const shell = await env.ASSETS.fetch(new Request(new URL('/index.html', url), { method: 'GET' }));
  if (!shell.ok) return new Response('The games website has not been built.', { status: 503 });
  let html = await shell.text();
  // Tell the app that /menu on this domain is the 3D menu (it opens it as a full page).
  const extra = ['<meta name="cb-3d-menu" content="/menu">'];
  if (url.pathname === '/' && env.DB) {
    const tag = await featuredPreload(ctx);
    if (tag) extra.push(tag);
  }
  html = html.replace('</head>', `    ${extra.join('\n    ')}\n  </head>`);
  const res = new Response(req.method === 'HEAD' ? null : html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
  });
  return appHeaders(res, https);
}

/** The games website: everything on the domain except /menu (handled by cloudflare/worker.mjs). */
export async function handleApp(req: Request, env: Bindings, exec: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const ctx = makeCtx(req, env, exec, url);
  const path = url.pathname;
  if (path === '/api' || path.startsWith('/api/')) return handleApi(ctx);
  try {
    if (/^\/(g|s|p)\//.test(path)) {
      await ensureSchema(ctx.db);
      return (await handleGameFile(ctx))!;
    }
    if (path.startsWith('/media/')) return await handleMedia(ctx);
    if (path === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /admin\nDisallow: /g/\nDisallow: /s/\nDisallow: /p/\n', { headers: { 'Content-Type': 'text/plain' } });
    }
    return await handleSite(ctx);
  } catch (err) {
    const res = errorResponse(err, req.method, path);
    const message = ((await res.clone().json().catch(() => null)) as { message?: string } | null)?.message ?? 'Something went wrong.';
    return new Response(message, { status: res.status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
}
