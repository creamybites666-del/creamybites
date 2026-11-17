import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { createGamesApp } from '../src/gamesApp.js';
import { zipDir } from '../src/dev/zipDir.js';
import { APP_ORIGIN, GAMES_ORIGIN, HARNESS_DIR, setupTestEnv } from './helpers.js';

let ctx: Awaited<ReturnType<typeof setupTestEnv>>;
let app: Express;
let gamesHost: Express;
let admin: ReturnType<typeof request.agent>;
let gameId: string;
let pkgId: string;
let zipPath: string;
let thumbPng: Buffer;

const origin = { Origin: APP_ORIGIN };

beforeAll(async () => {
  ctx = await setupTestEnv();
  app = createApp();
  gamesHost = createGamesApp();
  admin = request.agent(app);
  zipPath = await zipDir(HARNESS_DIR, path.join(ctx.dir, 'harness.zip'));
  thumbPng = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#F8D3E0' } }).png().toBuffer();
});

afterAll(async () => {
  await ctx.teardown();
});

describe('admin authentication', () => {
  it('reports that bootstrap is needed and protects admin routes', async () => {
    const status = await request(app).get('/api/admin/status');
    expect(status.body).toEqual({ needsBootstrap: true, bootstrapEnabled: true });
    await request(app).get('/api/admin/games').expect(401);
  });

  it('rejects a wrong bootstrap token', async () => {
    await request(app)
      .post('/api/admin/bootstrap')
      .set(origin)
      .send({ token: 'wrong-token-wrong-token', username: 'owner', password: 'a-strong-password-1' })
      .expect(403);
  });

  it('bootstraps the first admin and then disables bootstrap', async () => {
    const res = await admin
      .post('/api/admin/bootstrap')
      .set(origin)
      .send({ token: 'bootstrap-token-for-tests-1234', username: 'owner', displayName: 'Owner', password: 'a-strong-password-1' })
      .expect(201);
    expect(res.body.admin.username).toBe('owner');
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/cb_admin=.*HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    await request(app)
      .post('/api/admin/bootstrap')
      .set(origin)
      .send({ token: 'bootstrap-token-for-tests-1234', username: 'second', password: 'a-strong-password-1' })
      .expect(403);
  });

  it('logs in with the correct password only', async () => {
    await request(app).post('/api/admin/login').set(origin).send({ username: 'owner', password: 'nope' }).expect(401);
    await request(app).post('/api/admin/login').set(origin).send({ username: 'owner', password: 'a-strong-password-1' }).expect(200);
  });

  it('blocks cross-origin state-changing requests (CSRF)', async () => {
    await admin.post('/api/admin/games').set({ Origin: 'https://evil.example' }).send({}).expect(403);
  });
});

describe('game upload and publishing', () => {
  it('creates a game draft', async () => {
    const res = await admin
      .post('/api/admin/games')
      .set(origin)
      .send({
        name: 'Harness',
        slug: 'harness',
        category: 'arcade',
        controls: ['tap'],
        scoreMode: 'casual',
        shortDescription: 'Protocol harness',
      })
      .expect(201);
    gameId = res.body.game.id;
    expect(res.body.game.published).toBe(false);
  });

  it('refuses server-verified scoring without a registered validator', async () => {
    await admin.patch(`/api/admin/games/${gameId}`).set(origin).send({ scoreMode: 'server' }).expect(400);
  });

  it('cannot publish before a package is active', async () => {
    await admin.post(`/api/admin/games/${gameId}/publish`).set(origin).send({ published: true }).expect(400);
  });

  it('rejects non-image thumbnails and accepts real images', async () => {
    await admin
      .post(`/api/admin/games/${gameId}/thumbnail`)
      .set(origin)
      .attach('image', Buffer.from('<?php evil ?>'), 'x.png')
      .expect(400);
    const res = await admin.post(`/api/admin/games/${gameId}/thumbnail`).set(origin).attach('image', thumbPng, 'thumb.png').expect(200);
    expect(res.body.game.thumbnail.widths).toEqual([240, 480]);
    expect(res.body.game.thumbnail.width / res.body.game.thumbnail.height).toBeCloseTo(4 / 3, 1);
    const media = await request(app).get(`${res.body.game.thumbnail.base}-240.webp`).expect(200);
    expect(media.headers['content-type']).toBe('image/webp');
  });

  it('uploads, validates and activates a ZIP package', async () => {
    const res = await admin.post(`/api/admin/games/${gameId}/packages`).set(origin).attach('archive', zipPath).expect(201);
    pkgId = res.body.package.id;
    expect(res.body.package.version).toBe(1);
    expect(res.body.package.entryFile).toBe('index.html');
    await admin
      .patch(`/api/admin/games/${gameId}/packages/${pkgId}`)
      .set(origin)
      .send({ entryFile: 'missing.html' })
      .expect(400);
    await admin.post(`/api/admin/games/${gameId}/packages/${pkgId}/activate`).set(origin).expect(200);
  });

  it('serves signed previews on the game origin before publishing', async () => {
    await request(gamesHost).get(`/g/${gameId}/${pkgId}/index.html`).expect(404);
    const preview = await admin.get(`/api/admin/games/${gameId}/packages/${pkgId}/preview`).expect(200);
    const url = new URL(preview.body.url);
    expect(url.origin).toBe(GAMES_ORIGIN);
    await request(gamesHost).get(url.pathname).expect(200);
    await request(gamesHost).get(url.pathname.replace(/\/p\/\d+\/[^/]+/, '/p/1/forged')).expect(403);
  });

  it('publishes and lists the game publicly', async () => {
    await admin.post(`/api/admin/games/${gameId}/publish`).set(origin).send({ published: true }).expect(200);
    const list = await request(app).get('/api/games').expect(200);
    expect(list.body.games.map((g: { slug: string }) => g.slug)).toEqual(['harness']);
    const detail = await request(app).get('/api/games/harness').expect(200);
    expect(detail.body.game.launchUrl).toBe(`${GAMES_ORIGIN}/g/${gameId}/${pkgId}/index.html`);
    expect(detail.body.game).not.toHaveProperty('limits');
  });

  it('serves game files only from the isolated origin with strict headers', async () => {
    const res = await request(gamesHost).get(`/g/${gameId}/${pkgId}/index.html`).expect(200);
    expect(res.headers['content-security-policy']).toContain(`frame-ancestors ${APP_ORIGIN}`);
    expect(res.headers['content-security-policy']).toContain("form-action 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['set-cookie']).toBeUndefined();
    await request(gamesHost).get(`/g/${gameId}/${pkgId}/../../etc/passwd`).expect(404);
    await request(gamesHost).get(`/g/${gameId}/${pkgId}/%2e%2e/%2e%2e/secret`).expect(404);
    // The main app never serves uploaded game code.
    await request(app).get(`/g/${gameId}/${pkgId}/index.html`).expect(404);
  });
});

describe('guest players, sessions, scores and leaderboards', () => {
  let guest: ReturnType<typeof request.agent>;
  let session: { sessionId: string; nonce: string };

  it('does not require any login to browse', async () => {
    const me = await request(app).get('/api/guest/me').expect(200);
    expect(me.body.player).toBeNull();
    await request(app).get('/api/home').expect(200);
  });

  it('requires a guest identity to start a session', async () => {
    await request(app).post('/api/sessions').set(origin).send({ slug: 'harness' }).expect(401);
  });

  it('validates nicknames and creates a guest with an httpOnly cookie', async () => {
    const agent = request.agent(app);
    await agent.post('/api/guest').set(origin).send({ nickname: '<script>' }).expect(400);
    const res = await agent.post('/api/guest').set(origin).send({ nickname: 'Asha', avatar: 'donut' }).expect(201);
    expect(res.body.player).toEqual(expect.objectContaining({ nickname: 'Asha', avatar: 'donut' }));
    expect(JSON.stringify(res.body)).not.toMatch(/_id|token/i);
    expect(String(res.headers['set-cookie'])).toMatch(/cb_guest=.*HttpOnly/i);
    guest = agent;
  });

  it('starts a session and accepts a casual score', async () => {
    const agent = guest;
    const start = await agent.post('/api/sessions').set(origin).send({ slug: 'harness' }).expect(201);
    session = start.body;
    expect(session.nonce.length).toBeGreaterThanOrEqual(16);
    await agent.post(`/api/sessions/${session.sessionId}/score`).set(origin).send({ nonce: 'x'.repeat(32), score: 50 }).expect(403);
    const res = await agent.post(`/api/sessions/${session.sessionId}/score`).set(origin).send({ nonce: session.nonce, score: 120 }).expect(200);
    expect(res.body).toEqual(expect.objectContaining({ accepted: true, verification: 'casual', isNewBest: true, personalBest: 120 }));
    await agent.post(`/api/sessions/${session.sessionId}/score`).set(origin).send({ nonce: session.nonce, score: 1.5 }).expect(422);
  });

  it("does not let another guest use someone else's session", async () => {
    const other = request.agent(app);
    await other.post('/api/guest').set(origin).send({ nickname: 'Ravi' }).expect(201);
    await other.post(`/api/sessions/${session.sessionId}/score`).set(origin).send({ nonce: session.nonce, score: 999 }).expect(404);
  });

  it('shows game-specific leaderboards and personal bests', async () => {
    const agent = guest;
    const board = await agent.get('/api/leaderboard/harness?period=daily').expect(200);
    expect(board.body.rows).toHaveLength(1);
    expect(board.body.rows[0]).toEqual(expect.objectContaining({ rank: 1, nickname: 'Asha', score: 120, isMe: true }));
    expect(board.body.me).toEqual({ rank: 1, score: 120 });
    expect(JSON.stringify(board.body.rows)).not.toMatch(/guest|_id/);
    const profile = await agent.get('/api/guest/me/profile').expect(200);
    expect(profile.body.stats.gamesPlayed).toBe(1);
    expect(profile.body.personalBests[0].score).toBe(120);
  });

  it('lets admins hide scores from leaderboards', async () => {
    const scores = await admin.get('/api/admin/scores').expect(200);
    const id = scores.body.scores[0].id;
    await admin.patch(`/api/admin/scores/${id}`).set(origin).send({ hidden: true }).expect(200);
    const board = await request(app).get('/api/leaderboard/harness?period=all').expect(200);
    expect(board.body.rows).toHaveLength(0);
    await admin.patch(`/api/admin/scores/${id}`).set(origin).send({ hidden: false }).expect(200);
  });

  it('tracks challenge progress without rewards', async () => {
    const now = Date.now();
    await admin
      .post('/api/admin/challenges')
      .set(origin)
      .send({
        title: 'Play twice',
        kind: 'play_sessions',
        target: 2,
        startsAt: new Date(now - 1000).toISOString(),
        endsAt: new Date(now + 86_400_000).toISOString(),
        featured: true,
      })
      .expect(201);
    const agent = guest;
    await agent.post('/api/sessions').set(origin).send({ slug: 'harness' }).expect(201);
    await agent.post('/api/sessions').set(origin).send({ slug: 'harness' }).expect(201);
    const res = await agent.get('/api/challenges').expect(200);
    expect(res.body.challenges[0]).toEqual(expect.objectContaining({ progress: 2, target: 2 }));
    expect(res.body.challenges[0].completedAt).not.toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/reward|coupon|points/i);
  });

  it('deletes all guest data on request', async () => {
    const agent = guest;
    await agent.delete('/api/guest/me').set(origin).expect(200);
    const me = await agent.get('/api/guest/me').expect(200);
    expect(me.body.player).toBeNull();
    const board = await request(app).get('/api/leaderboard/harness?period=all').expect(200);
    expect(board.body.rows).toHaveLength(0);
  });
});

describe('per-level leaderboards (score variants)', () => {
  it('keeps separate boards per level and requires a valid level', async () => {
    await admin
      .patch(`/api/admin/games/${gameId}`)
      .set(origin)
      .send({ scoreVariants: [{ id: 'easy', label: 'Easy' }, { id: 'hard', label: 'Hard' }] })
      .expect(200);
    // A partial update must not reset other settings to their defaults.
    expect((await admin.get(`/api/admin/games/${gameId}`).expect(200)).body.game.scoreMode).toBe('casual');
    const agent = request.agent(app);
    await agent.post('/api/guest').set(origin).send({ nickname: 'Level Tester' }).expect(201);
    const s = (await agent.post('/api/sessions').set(origin).send({ slug: 'harness' }).expect(201)).body;
    await agent.post(`/api/sessions/${s.sessionId}/score`).set(origin).send({ nonce: s.nonce, score: 40 }).expect(422);
    await agent.post(`/api/sessions/${s.sessionId}/score`).set(origin).send({ nonce: s.nonce, score: 40, variant: 'medium' }).expect(422);
    const ok = await agent.post(`/api/sessions/${s.sessionId}/score`).set(origin).send({ nonce: s.nonce, score: 40, variant: 'hard' }).expect(200);
    expect(ok.body).toEqual(expect.objectContaining({ variant: 'hard', variantLabel: 'Hard', isNewBest: true }));

    const hard = await agent.get('/api/leaderboard/harness?period=all&variant=hard').expect(200);
    expect(hard.body.variant).toBe('hard');
    expect(hard.body.rows.map((r: { nickname: string }) => r.nickname)).toEqual(['Level Tester']);
    const easy = await agent.get('/api/leaderboard/harness?period=all').expect(200);
    expect(easy.body.variant).toBe('easy');
    expect(easy.body.rows).toHaveLength(0);
    expect(easy.body.game.scoreVariants).toEqual([{ id: 'easy', label: 'Easy' }, { id: 'hard', label: 'Hard' }]);

    const details = await agent.get('/api/games/harness').expect(200);
    expect(details.body.personalBests).toEqual([expect.objectContaining({ variant: 'hard', label: 'Hard', score: 40 })]);
    const profile = await agent.get('/api/guest/me/profile').expect(200);
    expect(profile.body.personalBests[0]).toEqual(expect.objectContaining({ variant: 'hard', variantLabel: 'Hard', score: 40 }));

    await admin.patch(`/api/admin/games/${gameId}`).set(origin).send({ scoreVariants: [] }).expect(200);
  });
});

describe('bakery content', () => {
  it('starts empty and never invents menu items', async () => {
    const menu = await request(app).get('/api/menu').expect(200);
    expect(menu.body.items).toEqual([]);
    const site = await request(app).get('/api/content/site').expect(200);
    expect(site.body.visit.address).toBe('');
    expect(site.body.instagramUrl).toBe('https://www.instagram.com/creamy_bites_s/');
  });

  it('lets admins manage menu items and rejects external banner links', async () => {
    const cat = await admin.post('/api/admin/menu/categories').set(origin).send({ name: 'Cakes', slug: 'cakes' }).expect(201);
    await admin
      .post('/api/admin/menu/items')
      .set(origin)
      .send({ name: 'Owner item', price: 120, category: cat.body.category.id })
      .expect(201);
    const menu = await request(app).get('/api/menu').expect(200);
    expect(menu.body.items[0]).toEqual(expect.objectContaining({ name: 'Owner item', price: 120, currency: 'INR' }));
    await admin.post('/api/admin/content/banners').set(origin).send({ title: 'x', linkPath: '//evil.example' }).expect(400);
    await admin.post('/api/admin/content/banners').set(origin).send({ title: 'x', linkPath: 'https://evil.example' }).expect(400);
  });

  it('records an audit trail of admin actions', async () => {
    const res = await admin.get('/api/admin/audit').expect(200);
    const actions = res.body.entries.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['game.publish', 'game.package_upload', 'menu.item_create']));
  });
});

afterAll(async () => {
  await fsp.rm(zipPath, { force: true }).catch(() => {});
});
