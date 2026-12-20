// Checks the Cloudflare Worker (cloudflare/worker.mjs) without deploying it:
//   node tests/worker.mjs        (run `npm run build:cloudflare` first)
// D1 is stood in by node:sqlite, static files by dist/cloudflare, and Render by a fake fetch.
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import mime from 'mime-types';

// Workers runtime pieces Node lacks: a minimal HTMLRewriter (append to <head>).
globalThis.HTMLRewriter = class {
  handlers = [];
  on(selector, handler) {
    this.handlers.push([selector, handler]);
    return this;
  }
  transform(response) {
    const handlers = this.handlers;
    const body = new ReadableStream({
      async start(controller) {
        let out = await response.text();
        for (const [selector, handler] of handlers) {
          handler.element({ append: (content) => (out = out.replace(`</${selector}>`, content + `</${selector}>`)) });
        }
        controller.enqueue(new TextEncoder().encode(out));
        controller.close();
      },
    });
    return new Response(body, response);
  }
};

const upstream = [];
const RENDER = 'https://creamy-b2e7.onrender.com';
globalThis.fetch = async (url, init) => {
  const request = new Request(url, init);
  upstream.push(request);
  const { pathname } = new URL(request.url);
  if (pathname === '/old-link') return new Response(null, { status: 302, headers: { Location: RENDER + '/games?x=1' } });
  if (pathname === '/games') return new Response('<html><head><title>Games</title></head><body></body></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return Response.json({ ok: true, path: pathname });
};

const { default: worker } = await import('../cloudflare/worker.mjs');
const baseURL = 'https://creamybites.example';
const root = path.resolve('dist/cloudflare');
const db = new DatabaseSync(':memory:');
const env = {
  GAMES_ORIGIN: RENDER,
  GAMES_EDGE_SECRET: 'edge-secret-for-tests-0123456789abcdef',
  MENU_ADMIN_PASSWORD: crypto.randomUUID() + 'A1',
  DB: {
    prepare(query) {
      let params = [];
      return {
        bind(...args) {
          params = args;
          return this;
        },
        first() {
          return db.prepare(query).get(...params) || null;
        },
        run() {
          return { meta: db.prepare(query).run(...params) };
        },
      };
    },
    async batch(queries) {
      return queries.map((q) => q.run());
    },
  },
  ASSETS: {
    fetch(request) {
      const file = path.join(root, decodeURIComponent(new URL(request.url).pathname));
      if (!file.startsWith(root + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile())
        return new Response('Missing file', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'Content-Type': mime.lookup(file) || 'application/octet-stream' } });
    },
  },
};

function call(url, { ip = '103.174.117.135', cookie = '', body, headers = {}, bindings = env } = {}) {
  return worker.fetch(
    new Request(new URL(url, baseURL), {
      method: body ? 'POST' : 'GET',
      headers: { 'CF-Connecting-IP': ip, 'Content-Type': 'application/json', Cookie: cookie, Origin: baseURL, ...headers },
      body: body && JSON.stringify(body),
    }),
    bindings,
  );
}

// ---- 3D menu: served here, open to everyone (no café check) ----
for (const page of ['/menu', '/menu/', '/menu?dish=7', '/menu/admin', '/menu/admin/']) {
  const res = await call(page, { ip: '49.37.221.210' });
  assert.equal(res.status, 200, page);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /\/menu\/viewer\//, page);
}
assert.equal((await call('/menu/assets/brownie.usdz')).headers.get('content-type'), 'model/vnd.usdz+zip');
assert.equal((await call('/menu/assets/brownie.glb')).headers.get('content-type'), 'model/gltf-binary');
assert.equal((await call('/menu/nope.js')).status, 404);
const menu = await (await call('/menu/api/menu', { ip: '49.37.221.210' })).json();
assert.ok(menu.items.length > 0 && menu.items.filter((i) => i.model_glb_url).every((i) => i.model_glb_url.startsWith('/menu/assets/')));

// ---- Menu admin sign-in ----
assert.equal((await call('/menu/api/admin/menu')).status, 401);
const login = { username: 'creamybites', password: env.MENU_ADMIN_PASSWORD };
assert.equal((await call('/menu/api/admin/login', { body: login, headers: { Origin: 'https://evil.test' } })).status, 403);
assert.equal((await call('/menu/api/admin/login', { body: { ...login, password: 'wrong-password-1' } })).status, 401);
const signedIn = await call('/menu/api/admin/login', { body: login });
assert.equal(signedIn.status, 200);
const staff = signedIn.headers.get('set-cookie').split(';')[0];
assert.match(staff, /^__Host-cb-menu-admin=/);
const full = await (await call('/menu/api/admin/menu', { cookie: staff })).json();
const change = { table: 'food_items', id: full.items[0].id, revision: full.revision, values: { price: 199 } };
const edited = await call('/menu/api/admin/menu', { cookie: staff, body: change, headers: { 'X-Menu-Edit': '1' } });
assert.equal(edited.status, 200, await edited.text());
assert.equal((await (await call('/menu/api/menu')).json()).items[0].price, 199);
assert.equal((await call('/menu/api/admin/menu', { cookie: staff, body: change, headers: { 'X-Menu-Edit': '1' } })).status, 409);
assert.equal((await call('/menu/api/admin/upload', { cookie: staff, body: {}, headers: { 'X-Menu-Edit': '1' } })).status, 503);
assert.equal((await call('/menu/api/admin/menu', { bindings: { ...env, MENU_ADMIN_PASSWORD: undefined } })).status, 503);

// ---- Games: passed through to Render with the customer's real address ----
upstream.length = 0;
const api = await call('/api/play/access?x=1', {
  ip: '103.174.117.144',
  headers: { 'x-cb-client-ip': '1.2.3.4', 'x-cb-edge-secret': 'forged', 'x-cb-edge-origin': 'https://evil.test' },
});
assert.deepEqual(await api.json(), { ok: true, path: '/api/play/access' });
const sent = upstream[0];
assert.equal(sent.url, RENDER + '/api/play/access?x=1');
assert.equal(sent.headers.get('x-cb-client-ip'), '103.174.117.144');
assert.equal(sent.headers.get('x-cb-edge-secret'), env.GAMES_EDGE_SECRET);
assert.equal(sent.headers.get('x-cb-edge-origin'), baseURL);

const posted = await call('/api/guest', { body: { nickname: 'Edge' } });
assert.equal(posted.status, 200);
assert.equal(upstream.at(-1).method, 'POST');
assert.equal(await upstream.at(-1).text(), '{"nickname":"Edge"}');

const html = await call('/games');
assert.match(await html.text(), /<meta name="cb-3d-menu" content="\/menu"><\/head>/);
const moved = await call('/old-link');
assert.equal(moved.status, 302);
assert.equal(moved.headers.get('location'), baseURL + '/games?x=1');
// Without the secret nothing about the customer is forwarded (Render then never sees a café).
await call('/api/play/access', { bindings: { ...env, GAMES_EDGE_SECRET: undefined } });
assert.equal(upstream.at(-1).headers.get('x-cb-client-ip'), null);
assert.equal((await call('/games', { bindings: { ...env, GAMES_ORIGIN: undefined } })).status, 503);

console.log('Worker: 3D menu pages, files, menu admin, and games pass-through to Render all passed');
