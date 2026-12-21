// Creamy Bites on Cloudflare: one Worker serves the whole domain.
//
//   /menu, /menu/*   the 3D & AR menu (static files + D1/R2 menu API) — never locked
//   everything else  the games website and its API (server/src/app.ts): games, leaderboards,
//                    admin and the café Wi-Fi lock, with data in D1 and files in R2
//
// Files (game files, photos, 3D models) go to the R2 bucket BUCKET when one is connected,
// otherwise into the D1 database itself (server/src/d1Files.ts).
import { Problem, json, read, published, update, references, media, mediaKey, putFile, getFile } from './menu.mjs';
import { handleApp } from '../server/src/app.ts';
import { d1Bucket } from '../server/src/d1Files.ts';

const MENU = '/menu';
const ttl = 8 * 60 * 60;
const cookie = '__Host-cb-menu-admin';
const encoder = new TextEncoder();
const databases = new WeakMap();
const MODEL_TYPES = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip' };

/* ---------------------------------------------------------------- 3D menu */

async function init(db) {
  if (!db) return;
  if (!databases.has(db)) {
    const sql = [
      'CREATE TABLE IF NOT EXISTS menus (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, content TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS cb_sessions (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)',
      'CREATE TABLE IF NOT EXISTS cb_attempts (client TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL)',
    ];
    databases.set(db, db.batch(sql.map((q) => db.prepare(q))).catch((error) => {
      databases.delete(db);
      throw error;
    }));
  }
  await databases.get(db);
}

const username = (env) => (env.MENU_ADMIN_USERNAME || 'creamybites').trim();

function configured(env) {
  const pass = env.MENU_ADMIN_PASSWORD;
  return !!env.DB && typeof pass === 'string' && pass.length >= 12 && pass.length <= 200 &&
    /[a-z]/i.test(pass) && /[0-9]/.test(pass);
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
}

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

// Constant-time comparison through Web Crypto. The per-request key is discarded.
async function matches(candidate, password) {
  const key = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const tag = await crypto.subtle.sign('HMAC', key, encoder.encode(password));
  return crypto.subtle.verify('HMAC', key, tag, encoder.encode(candidate));
}

function withCookie(env, value) {
  const response = json({ admin: value ? { username: username(env) } : null });
  response.headers.set('Set-Cookie', cookie + '=' + value +
    '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + (value ? ttl : 0));
  return response;
}

async function session(request, env, now) {
  if (!configured(env)) return null;
  const pair = (request.headers.get('Cookie') || '').split(/;\s*/).find((v) => v.startsWith(cookie + '='));
  const token = pair?.slice(cookie.length + 1);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  // Changing the password secret signs everyone out.
  const id = await digest(token + ':' + env.MENU_ADMIN_PASSWORD);
  return env.DB.prepare('SELECT id FROM cb_sessions WHERE id=? AND expires>?').bind(id, now).first();
}

async function login(request, env, now) {
  const db = env.DB;
  const client = await digest(request.headers.get('CF-Connecting-IP') || 'local');
  await db.batch([
    db.prepare('DELETE FROM cb_sessions WHERE expires<=?').bind(now),
    db.prepare('DELETE FROM cb_attempts WHERE expires<=?').bind(now),
  ]);
  const row = await db.prepare(
    'INSERT INTO cb_attempts(client, attempts, expires) VALUES(?,1,?) ' +
    'ON CONFLICT(client) DO UPDATE SET attempts=attempts+1 RETURNING attempts',
  ).bind(client, now + 900).first();
  if (row.attempts > 8) throw new Problem('Too many attempts. Try again in 15 minutes.', 429);
  const data = await request.json();
  if (typeof data?.password !== 'string' || data.password.length > 200 ||
      !(await matches(data.password, env.MENU_ADMIN_PASSWORD)) || data.username !== username(env))
    throw new Problem('Check your username and password.', 401);
  const token = randomToken();
  const id = await digest(token + ':' + env.MENU_ADMIN_PASSWORD);
  await db.batch([
    db.prepare('DELETE FROM cb_attempts WHERE client=?').bind(client),
    db.prepare('INSERT INTO cb_sessions(id, expires) VALUES(?,?)').bind(id, now + ttl),
  ]);
  return withCookie(env, token);
}

async function menuApi(request, env, url, path) {
  const now = Math.floor(Date.now() / 1000);
  const get = request.method === 'GET';
  const post = request.method === 'POST';
  if (post && request.headers.get('Origin') !== url.origin) throw new Problem('Invalid request origin.', 403);
  if (post && path !== '/api/admin/upload' && (
    request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' ||
    Number(request.headers.get('Content-Length')) > 16384
  )) throw new Problem('Invalid request body.', 400);

  await init(env.DB);
  if (get && path === '/api/menu') return json(published(await read(env)));
  const active = await session(request, env, now);
  if (get && path === '/api/admin/me') return json({ admin: active ? { username: username(env) } : null });
  if (!configured(env))
    throw new Problem('Menu admin needs the D1 "DB" binding and the MENU_ADMIN_PASSWORD secret.', 503);
  if (post && path === '/api/admin/login') return login(request, env, now);
  if (post && path === '/api/admin/logout') {
    if (active) await env.DB.prepare('DELETE FROM cb_sessions WHERE id=?').bind(active.id).run();
    return withCookie(env, '');
  }
  if (!active) throw new Problem('Sign in to continue.', 401);
  if (get && path === '/api/admin/menu') return json(await read(env));
  if (post && request.headers.get('X-Menu-Edit') === '1') {
    if (path === '/api/admin/menu') return update(env, await request.json());
    if (!env.BUCKET) throw new Problem('Connect an R2 bucket with the binding BUCKET to upload files.', 503);
    if (path === '/api/admin/upload') return putFile(request, env);
    if (path === '/api/admin/discard') {
      const menu = await read(env);
      const { paths } = await request.json();
      for (const p of (Array.isArray(paths) ? paths : []).slice(0, 3))
        if (typeof p === 'string' && media.test(p) && !references(menu, p)) await env.BUCKET.delete(mediaKey(p));
      return json({ ok: true });
    }
  }
  throw new Problem('Not found.', 404);
}

async function menuFile(request, env, url, path) {
  if (!['GET', 'HEAD'].includes(request.method)) throw new Problem('Not found.', 404);
  const route = path.replace(/\/+$/, '');
  const file = route === MENU ? '/menu/index.html' : route === MENU + '/admin' ? '/menu/admin/index.html' : path;
  const asset = await env.ASSETS.fetch(new Request(new URL(file, url.origin), request));
  if (asset.status === 404) throw new Problem('Not found.', 404);
  const response = new Response(asset.body, asset);
  const ext = /\.([a-z0-9]+)$/i.exec(file)?.[1]?.toLowerCase();
  if (MODEL_TYPES[ext]) response.headers.set('Content-Type', MODEL_TYPES[ext]);
  if (file.startsWith('/menu/viewer/')) response.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  else if (file.endsWith('.html')) response.headers.set('Cache-Control', 'no-cache');
  if (file === '/menu/admin/index.html') response.headers.set('X-Robots-Tag', 'noindex');
  return response;
}

async function handleMenu(request, env, url, path) {
  if (path.startsWith(MENU + '/api/')) return menuApi(request, env, url, path.slice(MENU.length));
  if (media.test(path) && ['GET', 'HEAD'].includes(request.method)) {
    if (!env.BUCKET) throw new Problem('File not found.', 404);
    await init(env.DB);
    const active = await session(request, env, Math.floor(Date.now() / 1000));
    return getFile(request, env, path, !!active);
  }
  return menuFile(request, env, url, path);
}

const withFiles = new WeakMap();

/** The bindings, with D1 file storage standing in for BUCKET when no R2 bucket is connected. */
function bindings(env) {
  if (env.BUCKET || !env.DB) return env;
  let out = withFiles.get(env);
  if (!out) {
    out = Object.create(env);
    out.BUCKET = d1Bucket(env.DB);
    withFiles.set(env, out);
  }
  return out;
}

export default {
  async fetch(request, rawEnv, ctx) {
    const env = bindings(rawEnv);
    const url = new URL(request.url);
    const path = url.pathname;
    const isMenu = path === MENU || path.startsWith(MENU + '/');
    if (!isMenu) return handleApp(request, env, ctx);
    try {
      return await handleMenu(request, env, url, path);
    } catch (e) {
      const message = e instanceof Problem ? e.message : e instanceof SyntaxError ? 'Invalid JSON.' : 'Could not complete the request.';
      return json({ error: message, message }, e instanceof Problem ? e.status : e instanceof SyntaxError ? 400 : 500);
    }
  },
};
