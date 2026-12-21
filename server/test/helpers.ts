import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../cloudflare/worker.mjs';
import type { Bindings } from '../src/platform.js';
import { createAssets, createD1, createExecutionContext, createR2 } from '../src/dev/shims.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '../..');
export const ORIGIN = 'https://creamybites.example';
export const CAFE_IP = '103.174.117.135';
export const OTHER_IP = '49.37.221.210';
export const BOOTSTRAP = 'test-bootstrap-token-0123456789';
export const ADMIN_PASSWORD = 'test-password-12345';

export function makeEnv(extra: Partial<Bindings> = {}) {
  const db = createD1();
  const bucket = createR2();
  const env: Bindings = {
    DB: db,
    BUCKET: bucket,
    ASSETS: createAssets(path.join(ROOT, 'dist/cloudflare')),
    SESSION_SECRET: 'test-session-secret-test-session-secret-1234',
    ADMIN_BOOTSTRAP_TOKEN: BOOTSTRAP,
    DISABLE_RATE_LIMITS: '1',
    ...extra,
  };
  return { env, db, bucket };
}

export interface CallOptions {
  method?: string;
  body?: unknown;
  raw?: RequestInit["body"];
  headers?: Record<string, string>;
  ip?: string;
  cookie?: string;
}

/** A tiny browser: keeps cookies between calls and sends same-origin requests. */
export function client(env: Bindings) {
  const jar = new Map<string, string>();
  async function call(url: string, opts: CallOptions = {}) {
    const method = opts.method ?? (opts.body !== undefined || opts.raw !== undefined ? 'POST' : 'GET');
    const headers = new Headers({ 'CF-Connecting-IP': opts.ip ?? CAFE_IP, ...opts.headers });
    if (!headers.has('origin') && method !== 'GET' && method !== 'HEAD') headers.set('Origin', ORIGIN);
    const cookie = opts.cookie ?? [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers.set('Cookie', cookie);
    let body: RequestInit["body"] = opts.raw;
    if (opts.body !== undefined) {
      if (opts.body instanceof FormData) body = opts.body;
      else {
        headers.set('Content-Type', 'application/json');
        body = JSON.stringify(opts.body);
      }
    }
    const exec = createExecutionContext();
    const res = await worker.fetch(new Request(new URL(url, ORIGIN), { method, headers, body }), env, exec);
    await exec.settle();
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      const name = pair!.slice(0, i);
      const value = pair!.slice(i + 1);
      if (/Max-Age=0/.test(c) || !value) jar.delete(name);
      else jar.set(name, value);
    }
    return res;
  }
  const json = async <T = any>(url: string, opts: CallOptions = {}) => {
    const res = await call(url, opts);
    return { status: res.status, data: (await res.json().catch(() => null)) as T, res };
  };
  return { call, json, jar };
}

export async function signInAdmin(c: ReturnType<typeof client>) {
  const r = await c.json('/api/admin/bootstrap', { body: { token: BOOTSTRAP, username: 'owner', displayName: 'Owner', password: ADMIN_PASSWORD } });
  if (r.status !== 201) throw new Error(`bootstrap failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

export const tinyWebp = () => {
  // A RIFF/WEBP header is all the server checks.
  const bytes = new Uint8Array(64);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  bytes.set(new TextEncoder().encode('WEBPVP8 '), 8);
  return new Blob([bytes], { type: 'image/webp' });
};

export function imageForm(width: number, height: number, widths: number[]) {
  const form = new FormData();
  form.append('width', String(width));
  form.append('height', String(height));
  for (const w of widths) form.append(`w${w}`, tinyWebp(), `w${w}.webp`);
  return form;
}

export const HARNESS_FILES: Record<string, string> = {
  'index.html': '<!doctype html><html><head><title>Harness</title></head><body><script src="game.js"></script></body></html>',
  'game.js': 'console.log("hello")',
  'assets/sound.mp3': 'ID3-fake-audio-bytes',
};

/** Creates, uploads, activates and publishes a game through the admin API. Returns ids. */
export async function publishGame(c: ReturnType<typeof client>, slug = 'harness') {
  const created = await c.json('/api/admin/games', {
    body: { name: 'Harness Game', slug, category: 'arcade', controls: ['tap'], scoreMode: 'casual' },
  });
  if (created.status !== 201) throw new Error(JSON.stringify(created.data));
  const gameId = created.data.game.id as string;
  const pkgId = await uploadFiles(c, gameId, HARNESS_FILES);
  await c.json(`/api/admin/games/${gameId}/packages/${pkgId}/activate`, { body: {} });
  await c.json(`/api/admin/games/${gameId}/thumbnail`, { body: imageForm(800, 600, [240, 480, 800]) });
  const pub = await c.json(`/api/admin/games/${gameId}/publish`, { body: { published: true } });
  if (pub.status !== 200) throw new Error(JSON.stringify(pub.data));
  return { gameId, pkgId };
}

export async function uploadFiles(c: ReturnType<typeof client>, gameId: string, files: Record<string, string>) {
  const enc = new TextEncoder();
  const start = await c.json(`/api/admin/games/${gameId}/packages`, {
    body: { label: 'v', files: Object.entries(files).map(([p, s]) => ({ path: p, size: enc.encode(s).byteLength })) },
  });
  if (start.status !== 201) throw new Error(JSON.stringify(start.data));
  for (const [p, s] of Object.entries(files)) {
    const r = await c.call(start.data.uploadPath + p, { method: 'PUT', raw: enc.encode(s), headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(enc.encode(s).byteLength) } });
    if (r.status !== 200) throw new Error(`${p}: ${r.status} ${await r.text()}`);
  }
  const done = await c.json(`/api/admin/games/${gameId}/packages/${start.data.package.id}/finish`, { body: {} });
  if (done.status !== 200) throw new Error(JSON.stringify(done.data));
  return start.data.package.id as string;
}
