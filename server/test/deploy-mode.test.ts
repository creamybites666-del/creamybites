import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { zipDir } from '../src/dev/zipDir.js';
import { APP_ORIGIN, HARNESS_DIR, setupTestEnv } from './helpers.js';

/**
 * Single-domain deployment (like one Render URL): no separate games origin, files stored in MongoDB
 * GridFS so they survive redeploys on an ephemeral disk.
 */
let ctx: Awaited<ReturnType<typeof setupTestEnv>>;
let app: Express;
let admin: ReturnType<typeof request.agent>;
const origin = { Origin: APP_ORIGIN };

beforeAll(async () => {
  ctx = await setupTestEnv({ GAMES_PUBLIC_ORIGIN: APP_ORIGIN, GAME_STORAGE_PROVIDER: 'gridfs' });
  app = createApp();
  admin = request.agent(app);
  await admin
    .post('/api/admin/bootstrap')
    .set(origin)
    .send({ token: 'bootstrap-token-for-tests-1234', username: 'owner', password: 'a-strong-password-1' })
    .expect(201);
});

afterAll(async () => {
  await ctx.teardown();
});

describe('environment defaults', () => {
  it('uses the Render URL as the app origin and switches to sandbox + GridFS on Render', () => {
    const e = loadEnv({ SESSION_SECRET: 'x'.repeat(40), RENDER: 'true', RENDER_EXTERNAL_URL: 'https://creamy.onrender.com/' } as NodeJS.ProcessEnv);
    expect(e.APP_ORIGIN).toBe('https://creamy.onrender.com');
    expect(e.API_ORIGIN).toBe('https://creamy.onrender.com');
    expect(e.GAMES_PUBLIC_ORIGIN).toBe('https://creamy.onrender.com');
    expect(e.gameIsolation).toBe('sandbox');
    expect(e.GAME_STORAGE_PROVIDER).toBe('gridfs');
  });
  it('treats empty dashboard values as unset (the Render crash: APP_ORIGIN="" / GAMES_PUBLIC_ORIGIN="")', () => {
    const e = loadEnv({
      SESSION_SECRET: 'x'.repeat(40),
      RENDER: 'true',
      RENDER_EXTERNAL_URL: 'https://creamy-b2e7.onrender.com',
      APP_ORIGIN: '',
      API_ORIGIN: '  ',
      GAMES_PUBLIC_ORIGIN: '',
      GAMES_PORT: '',
      COOKIE_SECURE: '',
    } as NodeJS.ProcessEnv);
    expect(e.APP_ORIGIN).toBe('https://creamy-b2e7.onrender.com');
    expect(e.GAMES_PUBLIC_ORIGIN).toBe('https://creamy-b2e7.onrender.com');
    expect(e.gameIsolation).toBe('sandbox');
    expect(e.GAMES_PORT).toBeUndefined();
  });

  it('accepts origins without a scheme, with quotes, paths or trailing slashes', () => {
    const e = loadEnv({
      SESSION_SECRET: 'x'.repeat(40),
      APP_ORIGIN: 'creamy-b2e7.onrender.com',
      GAMES_PUBLIC_ORIGIN: '"https://games.creamybites.in/"',
      API_ORIGIN: 'https://creamy-b2e7.onrender.com/api/',
    } as NodeJS.ProcessEnv);
    expect(e.APP_ORIGIN).toBe('https://creamy-b2e7.onrender.com');
    expect(e.API_ORIGIN).toBe('https://creamy-b2e7.onrender.com');
    expect(e.GAMES_PUBLIC_ORIGIN).toBe('https://games.creamybites.in');
    expect(loadEnv({ SESSION_SECRET: 'x'.repeat(40), APP_ORIGIN: 'localhost:5173' } as NodeJS.ProcessEnv).APP_ORIGIN).toBe('http://localhost:5173');
  });

  it('reports a genuinely invalid origin with the value it received', () => {
    expect(() => loadEnv({ SESSION_SECRET: 'x'.repeat(40), APP_ORIGIN: 'not a url at all' } as NodeJS.ProcessEnv)).toThrow(
      /APP_ORIGIN: .*\(got "not a url at all"\)/,
    );
  });

  it('keeps a separate games origin when one is configured', () => {
    const e = loadEnv({
      SESSION_SECRET: 'x'.repeat(40),
      APP_ORIGIN: 'https://creamybites.in',
      GAMES_PUBLIC_ORIGIN: 'https://games.creamybites.in',
      GAME_STORAGE_PROVIDER: 'local',
    } as NodeJS.ProcessEnv);
    expect(e.gameIsolation).toBe('origin');
    expect(e.GAME_STORAGE_PROVIDER).toBe('local');
  });
});

describe('same-domain sandboxed games stored in GridFS', () => {
  let gameId = '';
  let pkgId = '';

  it('uploads, publishes and serves a game from the app domain', async () => {
    const game = await admin
      .post('/api/admin/games')
      .set(origin)
      .send({ name: 'Harness', slug: 'harness', category: 'arcade', controls: ['tap'], scoreMode: 'casual' })
      .expect(201);
    gameId = game.body.game.id;
    const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#F8D3E0' } }).png().toBuffer();
    const thumb = await admin.post(`/api/admin/games/${gameId}/thumbnail`).set(origin).attach('image', png, 't.png').expect(200);
    const zip = await zipDir(HARNESS_DIR, path.join(ctx.dir, 'h.zip'));
    const pkg = await admin.post(`/api/admin/games/${gameId}/packages`).set(origin).attach('archive', zip).expect(201);
    pkgId = pkg.body.package.id;
    await admin.post(`/api/admin/games/${gameId}/packages/${pkgId}/activate`).set(origin).expect(200);
    await admin.post(`/api/admin/games/${gameId}/publish`).set(origin).send({ published: true }).expect(200);

    // Images come from GridFS too.
    const media = await request(app).get(`${thumb.body.game.thumbnail.base}-240.webp`).expect(200);
    expect(media.headers['content-type']).toBe('image/webp');

    const details = await request(app).get('/api/games/harness').expect(200);
    expect(details.body.game.launchUrl).toBe(`${APP_ORIGIN}/g/${gameId}/${pkgId}/index.html`);
  });

  it('serves game files with an opaque-origin sandbox and CORS for its own assets', async () => {
    const html = await request(app).get(`/g/${gameId}/${pkgId}/index.html`).expect(200);
    const csp = String(html.headers['content-security-policy']);
    expect(csp).toContain('sandbox allow-scripts allow-pointer-lock');
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain(`frame-ancestors ${APP_ORIGIN}`);
    expect(html.headers['access-control-allow-origin']).toBe('*');
    expect(html.headers['set-cookie']).toBeUndefined();
    expect(html.text).toContain('Protocol test harness');

    const js = await request(app).get(`/g/${gameId}/${pkgId}/assets/harness.js`).expect(200);
    expect(js.headers['content-type']).toMatch(/javascript/);
    const ranged = await request(app).get(`/g/${gameId}/${pkgId}/assets/harness.js`).set('Range', 'bytes=0-9').expect(206);
    expect(ranged.headers['content-range']).toMatch(/^bytes 0-9\//);
    await request(app).get(`/g/${gameId}/${pkgId}/../../api/admin/me`).expect(404);
  });

  it('allows the app page to frame itself and keeps the API locked to the app origin', async () => {
    const page = await request(app).get('/api/health').expect(200);
    expect(String(page.headers['content-security-policy'])).toContain("frame-src 'self'");
    // A sandboxed game sends Origin: null — state-changing API calls are refused.
    await request(app).post('/api/guest').set({ Origin: 'null' }).send({ nickname: 'Sneaky' }).expect(403);
  });

  it('removes files from GridFS when a version is deleted', async () => {
    await admin.post(`/api/admin/games/${gameId}/publish`).set(origin).send({ published: false }).expect(200);
    await admin.delete(`/api/admin/games/${gameId}`).set(origin).expect(200);
    const preview = await request(app).get(`/g/${gameId}/${pkgId}/index.html`);
    expect(preview.status).toBe(404);
  });
});
