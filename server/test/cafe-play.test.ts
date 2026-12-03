import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { createGamesApp } from '../src/gamesApp.js';
import { zipDir } from '../src/dev/zipDir.js';
import { networkKey, onCafeNetwork, type PlaySettings } from '../src/services/playAccess.js';
import { APP_ORIGIN, HARNESS_DIR, setupTestEnv } from './helpers.js';

/** Visitors are simulated on different networks through the x-test-ip header. */
let ctx: Awaited<ReturnType<typeof setupTestEnv>>;
let app: Express;
let gamesHost: Express;
let admin: ReturnType<typeof request.agent>;
const origin = { Origin: APP_ORIGIN };
const CAFE_V6 = '2405:201:e065:5805:45ee:ef84:15d:ac25';
const CAFE_V6_OTHER_DEVICE = '2405:201:e065:5805::abcd';
const HOME_V6 = '2405:201:aaaa:1111::1';
const HOME_V4 = '203.0.113.5';

beforeAll(async () => {
  ctx = await setupTestEnv({ CLIENT_IP_HEADER: 'x-test-ip' });
  app = createApp();
  gamesHost = createGamesApp();
  admin = request.agent(app);
  await admin
    .post('/api/admin/bootstrap')
    .set(origin)
    .send({ token: 'bootstrap-token-for-tests-1234', username: 'owner', password: 'a-strong-password-1' })
    .expect(201);
  const game = await admin
    .post('/api/admin/games')
    .set(origin)
    .send({ name: 'Harness', slug: 'harness', category: 'arcade', controls: ['tap'], scoreMode: 'casual' })
    .expect(201);
  const id = game.body.game.id;
  const png = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#F8D3E0' } }).png().toBuffer();
  await admin.post(`/api/admin/games/${id}/thumbnail`).set(origin).attach('image', png, 't.png').expect(200);
  const zip = await zipDir(HARNESS_DIR, path.join(ctx.dir, 'h.zip'));
  const pkg = await admin.post(`/api/admin/games/${id}/packages`).set(origin).attach('archive', zip).expect(201);
  await admin.post(`/api/admin/games/${id}/packages/${pkg.body.package.id}/activate`).set(origin).expect(200);
  await admin.post(`/api/admin/games/${id}/publish`).set(origin).send({ published: true }).expect(200);
});

afterAll(async () => {
  await ctx.teardown();
});

const pathOf = (url: string) => new URL(url).pathname;

describe('network and code helpers', () => {
  it('matches IPv4 exactly and IPv6 by /64 prefix', () => {
    expect(networkKey('49.37.221.210')).toEqual({ value: '49.37.221.210', family: 'ipv4' });
    expect(networkKey(CAFE_V6)?.value).toBe('2405:201:e065:5805::/64');
    expect(networkKey(CAFE_V6_OTHER_DEVICE)?.value).toBe('2405:201:e065:5805::/64');
    expect(networkKey('2405:0201:E065:5805:0:0:0:1')?.value).toBe('2405:201:e065:5805::/64');
    // IPv4 in IPv6 form stays a single IPv4 address (never one shared 0:0:0:0::/64 for everyone).
    expect(networkKey('::ffff:49.37.221.210')).toEqual({ value: '49.37.221.210', family: 'ipv4' });
    expect(networkKey('::ffff:8.8.8.8')?.value).not.toBe(networkKey('::ffff:49.37.221.210')?.value);
    expect(networkKey('::1')?.value).toBe('::1');
    expect(networkKey(HOME_V6)?.value).not.toBe(networkKey(CAFE_V6)?.value);
  });

  it('expires beacon networks but keeps admin-trusted ones', () => {
    const base: PlaySettings = { cafeOnly: true, networkTtlMinutes: 60, networks: [] };
    const old = new Date(Date.now() - 2 * 60 * 60_000);
    expect(onCafeNetwork(HOME_V4, { ...base, networks: [{ value: HOME_V4, family: 'ipv4', source: 'beacon', lastSeenAt: old }] })).toBe(false);
    expect(onCafeNetwork(HOME_V4, { ...base, networks: [{ value: HOME_V4, family: 'ipv4', source: 'manual', lastSeenAt: old }] })).toBe(true);
    expect(onCafeNetwork(HOME_V4, { ...base, networks: [{ value: HOME_V4, family: 'ipv4', source: 'beacon', lastSeenAt: new Date() }] })).toBe(true);
  });

  it('can match the whole café IPv4 range when the provider rotates addresses', () => {
    // Real case: one café connection showed up as .135 in one app and .144 in another.
    const cafe: PlaySettings = {
      cafeOnly: true,
      networkTtlMinutes: 60,
      networks: [{ value: '103.174.117.135', family: 'ipv4', source: 'manual', lastSeenAt: new Date() }],
    };
    expect(onCafeNetwork('103.174.117.144', cafe)).toBe(false);
    expect(onCafeNetwork('103.174.117.144', { ...cafe, ipv4Range: true })).toBe(true);
    expect(onCafeNetwork('103.174.118.144', { ...cafe, ipv4Range: true })).toBe(false);
    expect(onCafeNetwork(HOME_V4, { ...cafe, ipv4Range: true })).toBe(false);
    // IPv6 keeps its /64 rule.
    expect(onCafeNetwork(HOME_V6, { ...cafe, ipv4Range: true })).toBe(false);
  });
});

describe('café-only play', () => {
  it('is off by default: games play anywhere through open links', async () => {
    const access = await request(app).get('/api/play/access').set('x-test-ip', HOME_V4).expect(200);
    expect(access.body).toEqual(expect.objectContaining({ cafeOnly: false, allowed: true, via: 'open' }));
    const launch = await request(app).get('/api/play/launch/harness').set('x-test-ip', HOME_V4).expect(200);
    expect(pathOf(launch.body.url)).toMatch(/^\/g\//);
    await request(gamesHost).get(pathOf(launch.body.url)).expect(200);
  });

  it('locks playing (not browsing) outside the café once switched on', async () => {
    await admin.put('/api/admin/play').set(origin).send({ cafeOnly: true }).expect(200);
    const access = await request(app).get('/api/play/access').set('x-test-ip', HOME_V4).expect(200);
    expect(access.body).toEqual(expect.objectContaining({ cafeOnly: true, allowed: false }));
    await request(app).get('/api/games').set('x-test-ip', HOME_V4).expect(200);
    const details = await request(app).get('/api/games/harness').set('x-test-ip', HOME_V4).expect(200);
    expect(details.body.game.launchUrl).toBeNull();
    const launch = await request(app).get('/api/play/launch/harness').set('x-test-ip', HOME_V4).expect(403);
    expect(launch.body.error).toBe('cafe_only');

    const guest = request.agent(app);
    await guest.post('/api/guest').set(origin).set('x-test-ip', HOME_V4).send({ nickname: 'Home Player' }).expect(201);
    const session = await guest.post('/api/sessions').set(origin).set('x-test-ip', HOME_V4).send({ slug: 'harness' }).expect(403);
    expect(session.body.error).toBe('cafe_only');

    // Old open links stop working.
    const games = await admin.get('/api/admin/games').expect(200);
    const g = games.body.games[0];
    await request(gamesHost).get(`/g/${g.id}/${g.activePackage}/index.html`).expect(403);
  });

  it('the Wi-Fi beacon must be linked, then registers the café network', async () => {
    await request(app).post('/api/counter/heartbeat').set(origin).set('x-test-ip', CAFE_V6).expect(401);
    const link = await admin.post('/api/admin/play/counter-key').set(origin).expect(201);
    expect(link.body.url).toBe(`${APP_ORIGIN}/counter#key=${link.body.key}`);
    const beat = await request(app)
      .post('/api/counter/heartbeat')
      .set(origin)
      .set('x-test-ip', CAFE_V6)
      .set('x-counter-key', link.body.key)
      .expect(200);
    expect(beat.body).toEqual(expect.objectContaining({ cafeOnly: true }));
    expect(beat.body.code).toBeUndefined(); // Wi-Fi only: no unlock codes exist
    expect(beat.body.network).toEqual({ value: '2405:201:e065:5805::/64', family: 'ipv6' });
    await request(app).post('/api/counter/heartbeat').set(origin).set('x-counter-key', 'wrong-key-wrong-key-wrong-key').expect(401);
  });

  it('lets any device on the café Wi-Fi play through a signed, expiring link', async () => {
    const access = await request(app).get('/api/play/access').set('x-test-ip', CAFE_V6_OTHER_DEVICE).expect(200);
    expect(access.body).toEqual(expect.objectContaining({ allowed: true, via: 'wifi' }));
    const launch = await request(app).get('/api/play/launch/harness').set('x-test-ip', CAFE_V6_OTHER_DEVICE).expect(200);
    const p = pathOf(launch.body.url);
    expect(p).toMatch(/^\/s\/\d+\/[^/]+\/[a-f0-9]{24}\/[a-f0-9]{24}\/index\.html$/);
    await request(gamesHost).get(p).set('x-test-ip', CAFE_V6_OTHER_DEVICE).expect(200);
    await request(gamesHost).get(p.replace('index.html', 'assets/harness.js')).set('x-test-ip', CAFE_V6_OTHER_DEVICE).expect(200);
    await request(gamesHost).get(p.replace(/^\/s\/(\d+)\/[^/]+/, '/s/$1/forged')).set('x-test-ip', CAFE_V6_OTHER_DEVICE).expect(403);

    const guest = request.agent(app);
    await guest.post('/api/guest').set(origin).set('x-test-ip', CAFE_V6_OTHER_DEVICE).send({ nickname: 'Cafe Player' }).expect(201);
    await guest.post('/api/sessions').set(origin).set('x-test-ip', CAFE_V6_OTHER_DEVICE).send({ slug: 'harness' }).expect(201);

    // A neighbour on a different connection is still locked out.
    const home = await request(app).get('/api/play/access').set('x-test-ip', HOME_V6).expect(200);
    expect(home.body.allowed).toBe(false);
  });

  it('has no QR / Play Pass way in: mobile data stays locked', async () => {
    await request(app).post('/api/play/pass').set(origin).set('x-test-ip', HOME_V4).send({ code: 'ABC234' }).expect(404);
    const forged = await request(app).get('/api/play/access').set('x-test-ip', HOME_V4).set('Cookie', `cb_play_pass=${Date.now() + 999999}.anything`).expect(200);
    expect(forged.body.allowed).toBe(false);
    await request(app).get('/api/play/launch/harness').set('x-test-ip', HOME_V4).expect(403);
  });

  it('lets an admin trust the current network permanently and remove it again', async () => {
    const trusted = await admin.post('/api/admin/play/networks/trust-current').set(origin).set('x-test-ip', '198.51.100.7').send({ label: 'Café router' }).expect(200);
    const n = trusted.body.play.networks.find((x: { value: string }) => x.value === '198.51.100.7');
    expect(n).toEqual(expect.objectContaining({ source: 'manual', label: 'Café router', active: true }));
    expect((await request(app).get('/api/play/access').set('x-test-ip', '198.51.100.7')).body.allowed).toBe(true);
    await admin.delete(`/api/admin/play/networks/${n.id}`).set(origin).expect(200);
    expect((await request(app).get('/api/play/access').set('x-test-ip', '198.51.100.7')).body.allowed).toBe(false);
  });

  it('the admin range option follows a rotating café address', async () => {
    await admin.post('/api/admin/play/networks/trust-current').set(origin).set('x-test-ip', '103.174.117.135').send({}).expect(200);
    expect((await request(app).get('/api/play/access').set('x-test-ip', '103.174.117.144')).body.allowed).toBe(false);
    const on = await admin.put('/api/admin/play').set(origin).set('x-test-ip', '103.174.117.144').send({ ipv4Range: true }).expect(200);
    expect(on.body.play).toEqual(expect.objectContaining({ ipv4Range: true }));
    expect(on.body.play.you.recognised).toBe(true);
    expect((await request(app).get('/api/play/access').set('x-test-ip', '103.174.117.144')).body.allowed).toBe(true);
    expect((await request(app).get('/api/play/access').set('x-test-ip', '103.174.116.144')).body.allowed).toBe(false);
    await admin.put('/api/admin/play').set(origin).send({ ipv4Range: false }).expect(200);
  });

  it('switching café-only off reopens play everywhere', async () => {
    await admin.put('/api/admin/play').set(origin).send({ cafeOnly: false }).expect(200);
    expect((await request(app).get('/api/play/access').set('x-test-ip', HOME_V4)).body.allowed).toBe(true);
  });
});
