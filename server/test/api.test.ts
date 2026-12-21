import { describe, expect, it } from 'vitest';
import { CAFE_IP, client, HARNESS_FILES, imageForm, makeEnv, ORIGIN, OTHER_IP, publishGame, signInAdmin, uploadFiles } from './helpers.js';

describe('site shell and health', () => {
  it('serves health, the app shell and its headers', async () => {
    const { env } = makeEnv();
    const c = client(env);
    expect((await c.json('/api/health')).data).toEqual({ ok: true });
    for (const page of ['/', '/games', '/play/anything', '/admin']) {
      const res = await c.call(page);
      expect(res.status, page).toBe(200);
      const html = await res.text();
      expect(html).toContain('<meta name="cb-3d-menu" content="/menu">');
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(res.headers.get('cache-control')).toBe('no-cache');
    }
    expect((await c.call('/missing-file.js')).status).toBe(404);
    expect((await c.json('/api/nope')).status).toBe(404);
  });

  it('explains a missing SESSION_SECRET instead of failing silently', async () => {
    const { env } = makeEnv({ SESSION_SECRET: '' });
    const r = await client(env).json('/api/config');
    expect(r.status).toBe(503);
    expect(r.data.message).toMatch(/SESSION_SECRET/);
  });

  it('blocks cross-site changes', async () => {
    const { env } = makeEnv();
    const c = client(env);
    expect((await c.json('/api/guest', { body: { nickname: 'Eve' }, headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await c.json('/api/guest', { body: { nickname: 'Eve' }, headers: { Origin: 'null' } })).status).toBe(403);
    expect((await c.json('/api/guest', { body: { nickname: 'Ann' } })).status).toBe(201);
  });
});

describe('guests, sessions and leaderboards', () => {
  it('runs a full play session', async () => {
    const { env } = makeEnv();
    const admin = client(env);
    await signInAdmin(admin);
    await publishGame(admin);

    const c = client(env);
    expect((await c.json('/api/games')).data.games).toHaveLength(1);
    const detail = await c.json('/api/games/harness');
    expect(detail.data.game.launchUrl).toMatch(new RegExp(`^${ORIGIN}/g/[a-f0-9]{24}/[a-f0-9]{24}/index.html$`));

    expect((await c.json('/api/sessions', { body: { slug: 'harness' } })).status).toBe(401);
    const created = await c.json('/api/guest', { body: { nickname: 'Player One', avatar: 'cupcake' } });
    expect(created.status).toBe(201);
    expect(c.jar.has('cb_guest')).toBe(true);
    expect((await c.json('/api/guest/me')).data.player.nickname).toBe('Player One');

    const s = await c.json('/api/sessions', { body: { slug: 'harness' } });
    expect(s.status).toBe(201);
    const score = await c.json(`/api/sessions/${s.data.sessionId}/score`, { body: { nonce: s.data.nonce, score: 120 } });
    expect(score.status, JSON.stringify(score.data)).toBe(200);
    expect(score.data).toMatchObject({ accepted: true, isNewBest: true, weeklyRank: 1 });
    expect((await c.json(`/api/sessions/${s.data.sessionId}/score`, { body: { nonce: 'x'.repeat(32), score: 5 } })).status).toBe(403);

    const board = await c.json('/api/leaderboard/harness?period=weekly');
    expect(board.data.rows[0]).toMatchObject({ rank: 1, score: 120 });
    const home = await c.json('/api/home');
    expect(home.status).toBe(200);
    expect((await c.json('/api/guest/me/profile')).status).toBe(200);
    expect((await c.json(`/api/sessions/${s.data.sessionId}/end`, { body: { nonce: s.data.nonce } })).status).toBe(200);

    // Admin sees the player and the score.
    expect((await admin.json('/api/admin/players')).data.players[0]).toMatchObject({ nickname: 'Player One', sessions: 1 });
    const scores = await admin.json('/api/admin/scores');
    expect(scores.data.scores[0]).toMatchObject({ value: 120, game: { slug: 'harness' } });
    const analytics = await admin.json('/api/admin/analytics');
    expect(analytics.data.totals).toMatchObject({ players: 1, sessions: 1, scores: 1, publishedGames: 1 });
    expect(analytics.data.sessionsPerDay.at(-1).sessions).toBe(1);

    expect((await c.json('/api/guest/me', { method: 'DELETE' })).data).toEqual({ deleted: true });
    expect((await c.json('/api/guest/me')).data.player).toBeNull();
  });
});

describe('admin', () => {
  it('bootstraps once, signs in and locks after repeated failures', async () => {
    const { env } = makeEnv();
    const c = client(env);
    expect((await c.json('/api/admin/status')).data).toEqual({ needsBootstrap: true, bootstrapEnabled: true });
    expect((await c.json('/api/admin/me')).status).toBe(401);
    expect((await c.json('/api/admin/bootstrap', { body: { token: 'wrong-token-0123456789', username: 'owner', password: 'abc123456789xyz' } })).status).toBe(403);
    await signInAdmin(c);
    expect((await c.json('/api/admin/me')).data.admin.username).toBe('owner');
    expect((await c.json('/api/admin/me')).res.headers.get('cache-control')).toBe('no-store');
    expect((await c.json('/api/admin/logout', { body: {} })).status).toBe(200);
    expect((await c.json('/api/admin/me')).status).toBe(401);

    const other = client(env);
    for (let i = 0; i < 8; i++) expect((await other.json('/api/admin/login', { body: { username: 'owner', password: 'wrong-password-1' } })).status).toBe(401);
    expect((await other.json('/api/admin/login', { body: { username: 'owner', password: 'test-password-12345' } })).status).toBe(423);
  });

  it('uploads a package in steps and rejects bad or incomplete uploads', async () => {
    const { env, bucket } = makeEnv();
    const c = client(env);
    await signInAdmin(c);
    const game = (await c.json('/api/admin/games', { body: { name: 'Up', slug: 'up', category: 'arcade', controls: ['tap'] } })).data.game;

    const bad = await c.json(`/api/admin/games/${game.id}/packages`, { body: { files: [{ path: 'index.html', size: 4 }, { path: 'run.php', size: 4 }] } });
    expect(bad.status).toBe(422);
    expect(bad.data.message).toMatch(/File type not allowed: run.php/);
    expect((await c.json(`/api/admin/games/${game.id}/packages`, { body: { files: [{ path: '../x.html', size: 1 }] } })).status).toBe(422);
    expect((await c.json(`/api/admin/games/${game.id}/packages`, { body: { files: [{ path: 'a.js', size: 1 }] } })).data.message).toMatch(/HTML/);

    // Incomplete upload cannot be finished.
    const start = await c.json(`/api/admin/games/${game.id}/packages`, { body: { files: [{ path: 'index.html', size: 5 }, { path: 'b.js', size: 2 }] } });
    expect(start.status).toBe(201);
    const put = (p: string, body: string, len = body.length) =>
      c.call(start.data.uploadPath + p, { method: 'PUT', raw: body, headers: { 'Content-Length': String(len) } });
    expect((await put('index.html', 'hello')).status).toBe(200);
    expect((await put('other.html', 'hi')).status).toBe(400);
    expect((await put('b.js', 'abc')).status).toBe(400);
    const early = await c.json(`/api/admin/games/${game.id}/packages/${start.data.package.id}/finish`, { body: {} });
    expect(early.status).toBe(422);
    expect(early.data.details.missing).toEqual(['b.js']);
    // Unfinished uploads are hidden from the version list.
    expect((await c.json(`/api/admin/games/${game.id}`)).data.packages).toHaveLength(0);
    expect((await put('b.js', 'ok')).status).toBe(200);
    const done = await c.json(`/api/admin/games/${game.id}/packages/${start.data.package.id}/finish`, { body: {} });
    expect(done.data.package).toMatchObject({ status: 'ready', version: 1, fileCount: 2, entryFile: 'index.html' });
    expect((await put('b.js', 'ok')).status).toBe(409);

    // Publishing needs an active version and a thumbnail.
    expect((await c.json(`/api/admin/games/${game.id}/publish`, { body: { published: true } })).status).toBe(400);
    const pkg2 = await uploadFiles(c, game.id, HARNESS_FILES);
    expect((await c.json(`/api/admin/games/${game.id}/packages/${pkg2}/activate`, { body: {} })).data.game.activePackage).toBe(pkg2);
    expect((await c.json(`/api/admin/games/${game.id}/thumbnail`, { body: imageForm(800, 500, [240, 480, 800]) })).data.message).toMatch(/4:3/);
    const thumb = await c.json(`/api/admin/games/${game.id}/thumbnail`, { body: imageForm(800, 600, [240, 480, 800]) });
    expect(thumb.status).toBe(200);
    expect(thumb.data.game.thumbnail.widths).toEqual([240, 480, 800]);
    const media = await c.call(`${thumb.data.game.thumbnail.base}-480.webp`);
    expect(media.status).toBe(200);
    expect(media.headers.get('content-type')).toBe('image/webp');
    expect((await c.json(`/api/admin/games/${game.id}/publish`, { body: { published: true } })).data.game.published).toBe(true);

    // Preview links work for any version; deleting frees the files.
    const preview = await c.json(`/api/admin/games/${game.id}/packages/${start.data.package.id}/preview`);
    const pres = await c.call(preview.data.url.replace(ORIGIN, ''));
    expect(pres.status).toBe(200);
    expect(pres.headers.get('cache-control')).toBe('no-store');
    expect((await c.json(`/api/admin/games/${game.id}/packages/${pkg2}`, { method: 'DELETE' })).status).toBe(400);
    expect((await c.json(`/api/admin/games/${game.id}/packages/${start.data.package.id}`, { method: 'DELETE' })).data).toEqual({ deleted: true });
    expect(bucket.keys().filter((k) => k.includes(start.data.package.id))).toEqual([]);

    expect((await c.json(`/api/admin/games/${game.id}`, { method: 'DELETE' })).status).toBe(400);
    await c.json(`/api/admin/games/${game.id}/publish`, { body: { published: false } });
    expect((await c.json(`/api/admin/games/${game.id}`, { method: 'DELETE' })).data).toEqual({ deleted: true });
    expect(bucket.keys()).toEqual([]);
  });

  it('manages challenges, site content and the bakery menu', async () => {
    const { env } = makeEnv();
    const c = client(env);
    await signInAdmin(c);
    const now = Date.now();
    const ch = await c.json('/api/admin/challenges', {
      body: { title: 'Play 2', kind: 'play_sessions', target: 2, startsAt: new Date(now - 1000).toISOString(), endsAt: new Date(now + 3600_000).toISOString() },
    });
    expect(ch.status).toBe(201);
    expect((await c.json('/api/challenges')).data.challenges[0].title).toBe('Play 2');
    expect((await c.json(`/api/admin/challenges/${ch.data.challenge.id}`, { method: 'DELETE' })).data).toEqual({ deleted: true });

    const site = await c.json('/api/admin/content/site', { method: 'PUT', body: { hero: { heading: 'Hello', subheading: 'There' } } });
    expect(site.data.site.hero.heading).toBe('Hello');
    const banner = await c.json('/api/admin/content/banners', { body: { title: 'Offer' } });
    const bid = banner.data.site.banners[0].id;
    expect((await c.json(`/api/admin/content/banners/${bid}/image`, { body: imageForm(960, 540, [480, 960]) })).data.site.banners[0].image.widths).toEqual([480, 960]);
    expect((await c.json('/api/admin/content/about-images', { body: imageForm(600, 900, [480]) })).status).toBe(201);
    expect((await c.json('/api/content/site')).data.about.images).toHaveLength(1);

    const cat = (await c.json('/api/admin/menu/categories', { body: { name: 'Cakes', slug: 'cakes' } })).data.category;
    const a = (await c.json('/api/admin/menu/items', { body: { name: 'Brownie', category: cat.id, price: 120 } })).data.item;
    const b = (await c.json('/api/admin/menu/items', { body: { name: 'Muffin', category: cat.id } })).data.item;
    expect((await c.json(`/api/admin/menu/items/${a.id}/image`, { body: imageForm(720, 720, [240, 480, 720]) })).data.item.image.widths).toEqual([240, 480, 720]);
    await c.json('/api/admin/menu/items/reorder', { body: { ids: [b.id, a.id] } });
    const menu = await c.json('/api/menu');
    expect(menu.data.items.map((i: { name: string }) => i.name)).toEqual(['Muffin', 'Brownie']);
    expect((await c.json('/api/admin/audit')).data.total).toBeGreaterThan(5);
  });
});

describe('café-only play', () => {
  it('serves games only to the café network', async () => {
    const { env } = makeEnv();
    const admin = client(env);
    await signInAdmin(admin);
    const { gameId, pkgId } = await publishGame(admin);
    const open = await admin.call(`/g/${gameId}/${pkgId}/index.html`);
    expect(open.status).toBe(200);
    expect(open.headers.get('content-security-policy')).toContain('sandbox allow-scripts allow-pointer-lock');
    expect(open.headers.get('content-security-policy')).toContain(`frame-ancestors ${ORIGIN}`);
    expect((await admin.call(`/g/${gameId}/${pkgId}/assets/sound.mp3`, { headers: { Range: 'bytes=0-2' } })).status).toBe(206);
    expect((await admin.call(`/g/${gameId}/${pkgId}/../secret`)).status).toBe(404);

    await admin.json('/api/admin/play/networks/trust-current', { body: { label: 'Café' }, ip: CAFE_IP });
    await admin.json('/api/admin/play', { method: 'PUT', body: { cafeOnly: true, wifiName: 'CREAMY BITES' } });

    const away = client(env);
    expect((await away.json('/api/play/access', { ip: OTHER_IP })).data).toMatchObject({ cafeOnly: true, allowed: false, wifiName: 'CREAMY BITES' });
    expect((await away.json('/api/play/launch/harness', { ip: OTHER_IP })).status).toBe(403);
    expect((await away.json('/api/games/harness', { ip: OTHER_IP })).data.game.launchUrl).toBeNull();
    expect((await away.call(`/g/${gameId}/${pkgId}/index.html`, { ip: OTHER_IP })).status).toBe(403);

    const inside = client(env);
    const launch = await inside.json('/api/play/launch/harness', { ip: CAFE_IP });
    expect(launch.status).toBe(200);
    const path = launch.data.url.replace(ORIGIN, '');
    expect(path).toMatch(/^\/s\//);
    expect((await inside.call(path, { ip: CAFE_IP })).status).toBe(200);
    // The signed link is useless off the café network, and tampering breaks it.
    expect((await inside.call(path, { ip: OTHER_IP })).status).toBe(403);
    expect((await inside.call(path.replace(/\/s\/(\d+)\//, (_m: string, e: string) => `/s/${Number(e) + 1}/`), { ip: CAFE_IP })).status).toBe(403);

    // The Wi-Fi beacon follows the café when its address changes.
    const key = await admin.json('/api/admin/play/counter-key', { body: {} });
    expect(key.status).toBe(201);
    const moved = '103.174.200.9';
    expect((await inside.json('/api/play/access', { ip: moved })).data.allowed).toBe(false);
    const beat = await inside.json('/api/counter/heartbeat', { body: {}, ip: moved, headers: { 'x-counter-key': key.data.key } });
    expect(beat.status).toBe(200);
    // Settings are cached for a few seconds per isolate; a fresh env read shows the change.
    const play = await admin.json('/api/admin/play');
    expect(play.data.play.networks.some((n: { value: string }) => n.value === moved)).toBe(true);
  });
});
