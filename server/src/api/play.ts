import { z } from 'zod';
import { audit } from '../auth.js';
import { randomToken, safeEqual, sha256, signLaunch } from '../crypto.js';
import { iso, one } from '../db.js';
import { HttpError, badRequest, notFound, send, type Ctx } from '../http.js';
import { isLoopbackOrPrivate, networkKey } from '../ip.js';
import { checkAccess, getPlaySettings, loadPlaySettings, onCafeNetwork, rememberNetwork, savePlaySettings, type PlaySettings } from '../playAccess.js';
import { encodePath, gameLaunchPath } from '../serializers.js';
import { objectId } from '../validators.js';
import { findGame, PUBLISHED } from './public.js';

const LAUNCH_TTL_MS = 6 * 60 * 60 * 1000;
export const CAFE_ONLY_MESSAGE = 'Games can be played inside Creamy Bites. Join the café Wi-Fi to play.';

// ---------------------------------------------------------------------------
// Visitors
// ---------------------------------------------------------------------------

export async function getAccess(ctx: Ctx) {
  ctx.headers.set('Cache-Control', 'no-store');
  return send(ctx, await checkAccess(ctx));
}

/** Returns the URL to load a game in the player — signed and short-lived in café-only mode. */
export async function launch(ctx: Ctx) {
  ctx.headers.set('Cache-Control', 'no-store');
  const game = await findGame(ctx.db, `slug = ? AND ${PUBLISHED}`, ctx.params.slug!.toLowerCase());
  if (!game) throw notFound('Game not found');
  const pkg = await one<{ id: string; entry_file: string | null }>(
    ctx.db,
    "SELECT id, entry_file FROM game_packages WHERE id = ? AND status = 'active'",
    game.activePackage,
  );
  if (!pkg?.entry_file) throw notFound('Game not available');

  const access = await checkAccess(ctx);
  if (!access.allowed) throw new HttpError(403, 'cafe_only', CAFE_ONLY_MESSAGE, access);

  const origin = ctx.url.origin;
  if (!access.cafeOnly) {
    return send(ctx, { url: origin + gameLaunchPath(game.id, pkg.id, pkg.entry_file), expiresAt: null, access });
  }
  const expiresAt = Date.now() + LAUNCH_TTL_MS;
  const sig = await signLaunch(ctx.cfg.secret, game.id, pkg.id, expiresAt);
  return send(ctx, { url: `${origin}/s/${expiresAt}/${sig}/${game.id}/${pkg.id}/${encodePath(pkg.entry_file)}`, expiresAt, access });
}

// ---------------------------------------------------------------------------
// Wi-Fi beacon (a device on the café Wi-Fi)
// ---------------------------------------------------------------------------

/**
 * Called every 30 s by the Wi-Fi beacon page. Proves the device with its beacon key and records the
 * café network it is on, so changing broadband addresses are followed automatically.
 */
export async function counterHeartbeat(ctx: Ctx) {
  ctx.headers.set('Cache-Control', 'no-store');
  const key = ctx.req.headers.get('x-counter-key') ?? '';
  const doc = await loadPlaySettings(ctx.db);
  if (!key || !doc.counterKeyHash || !safeEqual(await sha256(key), doc.counterKeyHash)) {
    throw new HttpError(401, 'counter_key', 'This Wi-Fi beacon is not linked. Create a new beacon link in Admin → Café play.');
  }
  const ip = ctx.ip;
  let network: { value: string; family: string } | null = null;
  if (ip && (ctx.local || !isLoopbackOrPrivate(ip))) {
    network = await rememberNetwork(ctx.db, ip, 'beacon');
  } else {
    doc.counterLastSeenAt = Date.now();
    await savePlaySettings(ctx.db, doc);
  }
  return send(ctx, { cafeOnly: doc.cafeOnly, wifiName: doc.wifiName ?? '', network });
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

function adminView(doc: PlaySettings, ctx: Ctx) {
  const ip = ctx.ip;
  return {
    cafeOnly: doc.cafeOnly,
    wifiName: doc.wifiName ?? '',
    networkTtlMinutes: doc.networkTtlMinutes,
    ipv4Range: !!doc.ipv4Range,
    networks: doc.networks.map((n) => ({
      id: n.id,
      value: n.value,
      family: n.family,
      source: n.source,
      label: n.label,
      lastSeenAt: iso(n.lastSeenAt),
      active: n.source === 'manual' || Date.now() - n.lastSeenAt <= doc.networkTtlMinutes * 60_000,
    })),
    counter: { linked: !!doc.counterKeyCreatedAt, linkedAt: iso(doc.counterKeyCreatedAt), lastSeenAt: iso(doc.counterLastSeenAt) },
    you: { network: ip ? networkKey(ip) : null, recognised: onCafeNetwork(ip, doc) },
  };
}

export async function getPlayAdmin(ctx: Ctx) {
  return send(ctx, { play: adminView(await loadPlaySettings(ctx.db), ctx) });
}

const PlayUpdate = z
  .object({
    cafeOnly: z.boolean(),
    wifiName: z.string().trim().max(40),
    networkTtlMinutes: z.number().int().min(5).max(24 * 60),
    ipv4Range: z.boolean(),
  })
  .partial();

export async function updatePlay(ctx: Ctx) {
  const input = PlayUpdate.parse(await ctx.body());
  const doc = { ...(await loadPlaySettings(ctx.db)), ...input };
  await savePlaySettings(ctx.db, doc);
  await audit(ctx, 'play.settings', { type: 'play' }, input);
  return send(ctx, { play: adminView(doc, ctx) });
}

const TrustInput = z.object({ label: z.string().trim().max(60).default('') });

/** Trusts the network the admin is using right now (for cafés with a fixed internet address). */
export async function trustCurrentNetwork(ctx: Ctx) {
  const { label } = TrustInput.parse((await ctx.body()) ?? {});
  const ip = ctx.ip;
  if (!ip) throw badRequest('Could not detect your network.');
  if (!ctx.local && isLoopbackOrPrivate(ip)) throw badRequest('This is a private address; open the admin from the café Wi-Fi.');
  await rememberNetwork(ctx.db, ip, 'manual', label || 'Trusted by admin');
  await audit(ctx, 'play.network_trusted', { type: 'play' }, { network: networkKey(ip)?.value });
  return send(ctx, { play: adminView(await loadPlaySettings(ctx.db), ctx) });
}

export async function removeNetwork(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const doc = await loadPlaySettings(ctx.db);
  if (!doc.networks.some((n) => n.id === id)) throw notFound('Network not found');
  doc.networks = doc.networks.filter((n) => n.id !== id);
  await savePlaySettings(ctx.db, doc);
  await audit(ctx, 'play.network_removed', { type: 'play' }, { id });
  return send(ctx, { play: adminView(doc, ctx) });
}

/** Creates (or replaces) the secret link for the Wi-Fi beacon page. Shown once. */
export async function createCounterKey(ctx: Ctx) {
  const key = randomToken(24);
  const doc = await loadPlaySettings(ctx.db);
  doc.counterKeyHash = await sha256(key);
  doc.counterKeyCreatedAt = Date.now();
  doc.counterLastSeenAt = null;
  await savePlaySettings(ctx.db, doc);
  await audit(ctx, 'play.counter_linked', { type: 'play' });
  return send(ctx, { key, url: `${ctx.url.origin}/counter#key=${key}` }, 201);
}

export { getPlaySettings };
