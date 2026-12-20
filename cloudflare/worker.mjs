// Creamy Bites on Cloudflare: one domain, two apps.
//
//   /menu, /menu/*   the 3D & AR menu, served from this Worker (static files + D1/R2 menu API)
//   everything else  the games site, passed through to the Render game server (GAMES_ORIGIN)
//
// The games keep running on Render exactly as before (MongoDB, leaderboards, admin, café Wi-Fi
// lock). Cloudflare sends every customer's real address to Render in a signed header so the
// café Wi-Fi check still recognises the café. The 3D menu is never locked.
import { Problem, json, read, published, update, references, media, mediaKey, putFile, getFile } from './menu.mjs';

const MENU = '/menu';
const ttl = 8 * 60 * 60;
const cookie = '__Host-cb-menu-admin';
const encoder = new TextEncoder();
const databases = new WeakMap();
// Headers only this Worker may set on requests to the game server.
const EDGE_HEADERS = ['x-cb-edge-secret', 'x-cb-client-ip', 'x-cb-edge-origin'];
const MODEL_TYPES = { glb: 'model/gltf-binary', usdz: 'model/vnd.usdz+zip' };

/* ---------------------------------------------------------------- games (Render) */

function gamesOrigin(env) {
  try {
    const url = new URL(env.GAMES_ORIGIN);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

async function proxyGames(request, env, url) {
  const origin = gamesOrigin(env);
  if (!origin) return new Response('The games server address (GAMES_ORIGIN) is not set.', { status: 503 });
  const target = new URL(url.pathname + url.search, origin);
  const headers = new Headers(request.headers);
  for (const name of EDGE_HEADERS) headers.delete(name);
  headers.delete('host');
  if (env.GAMES_EDGE_SECRET) {
    // Render only trusts these when the secret matches its EDGE_PROXY_SECRET.
    headers.set('x-cb-edge-secret', env.GAMES_EDGE_SECRET);
    headers.set('x-cb-edge-origin', url.origin);
    const ip = request.headers.get('CF-Connecting-IP');
    if (ip) headers.set('x-cb-client-ip', ip);
  }
  const hasBody = !['GET', 'HEAD'].includes(request.method);
  const upstream = await fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    // Stream uploads straight through (needed by the fetch standard for streamed bodies).
    ...(hasBody ? { duplex: 'half' } : {}),
    redirect: 'manual',
  });

  const response = new Response(upstream.body, upstream);
  const location = upstream.headers.get('Location');
  if (location) {
    const moved = new URL(location, target);
    if (moved.origin === origin) response.headers.set('Location', url.origin + moved.pathname + moved.search + moved.hash);
  }
  if (!(response.headers.get('Content-Type') || '').includes('text/html')) return response;
  // Tell the games app that /menu on this domain is the 3D menu (it opens it as a full page).
  return new HTMLRewriter()
    .on('head', { element: (head) => head.append('<meta name="cb-3d-menu" content="/menu">', { html: true }) })
    .transform(response);
}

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const isMenu = path === MENU || path.startsWith(MENU + '/');
    try {
      return isMenu ? await handleMenu(request, env, url, path) : await proxyGames(request, env, url);
    } catch (e) {
      if (!isMenu) return new Response('The games server is waking up or unavailable. Please try again in a moment.', { status: 502 });
      const message = e instanceof Problem ? e.message : e instanceof SyntaxError ? 'Invalid JSON.' : 'Could not complete the request.';
      return json({ error: message, message }, e instanceof Problem ? e.status : e instanceof SyntaxError ? 400 : 500);
    }
  },
};
