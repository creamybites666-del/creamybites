import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Game } from '../models/Game.js';
import { GamePackage } from '../models/GamePackage.js';
import { PlayAccess } from '../models/PlayAccess.js';
import { HttpError, badRequest, notFound } from '../middleware/errors.js';
import { audit } from '../services/audit.js';
import { randomToken, safeEqual, sha256, signLaunch } from '../services/crypto.js';
import {
  checkAccess,
  clientIp,
  getPlayDoc,
  getPlaySettings,
  invalidatePlaySettings,
  isLoopbackOrPrivate,
  networkKey,
  onCafeNetwork,
  rememberNetwork,
} from '../services/playAccess.js';
import { encodePath, gameLaunchPath } from '../services/storage.js';
import { objectId } from '../validators/schemas.js';

const LAUNCH_TTL_MS = 6 * 60 * 60 * 1000;
export const CAFE_ONLY_MESSAGE = 'Games can be played inside Creamy Bites. Join the café Wi-Fi to play.';

// ---------------------------------------------------------------------------
// Visitors
// ---------------------------------------------------------------------------

export async function getAccess(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await checkAccess(req));
}

/** Returns the URL to load a game in the player — signed and short-lived in café-only mode. */
export async function launch(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  const game = await Game.findOne({ slug: String(req.params.slug).toLowerCase(), published: true, activePackage: { $ne: null } }).lean();
  if (!game) throw notFound('Game not found');
  const pkg = await GamePackage.findOne({ _id: game.activePackage, status: 'active' }).lean();
  if (!pkg?.entryFile) throw notFound('Game not available');

  const access = await checkAccess(req);
  if (!access.allowed) throw new HttpError(403, 'cafe_only', CAFE_ONLY_MESSAGE, access);

  const gameId = String(game._id);
  const pkgId = String(pkg._id);
  if (!access.cafeOnly) {
    res.json({ url: env().GAMES_PUBLIC_ORIGIN + gameLaunchPath(gameId, pkgId, pkg.entryFile), expiresAt: null, access });
    return;
  }
  const expiresAt = Date.now() + LAUNCH_TTL_MS;
  const sig = signLaunch(gameId, pkgId, expiresAt);
  res.json({
    url: `${env().GAMES_PUBLIC_ORIGIN}/s/${expiresAt}/${sig}/${gameId}/${pkgId}/${encodePath(pkg.entryFile)}`,
    expiresAt,
    access,
  });
}

// ---------------------------------------------------------------------------
// Wi-Fi beacon (a device on the café Wi-Fi)
// ---------------------------------------------------------------------------

/**
 * Called every 30 s by the Wi-Fi beacon page. Proves the device with its beacon key and records the
 * café network it is on, so changing broadband addresses are followed automatically.
 */
export async function counterHeartbeat(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  const key = String(req.headers['x-counter-key'] ?? '');
  const doc = await getPlayDoc();
  const withKey = await PlayAccess.findById(doc._id).select('+counterKeyHash').lean();
  if (!key || !withKey?.counterKeyHash || !safeEqual(sha256(key), withKey.counterKeyHash)) {
    throw new HttpError(401, 'counter_key', 'This Wi-Fi beacon is not linked. Create a new beacon link in Admin → Café play.');
  }
  const s = await getPlaySettings();
  const ip = clientIp(req);
  let network: { value: string; family: string } | null = null;
  if (ip && (env().NODE_ENV !== 'production' || !isLoopbackOrPrivate(ip))) {
    network = await rememberNetwork(ip, 'beacon');
  } else {
    doc.counterLastSeenAt = new Date();
    await doc.save();
    invalidatePlaySettings();
  }
  res.json({ cafeOnly: s.cafeOnly, wifiName: s.wifiName ?? '', network });
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

function adminView(doc: Awaited<ReturnType<typeof getPlayDoc>>, req: Request) {
  const o = doc.toObject();
  const ip = clientIp(req);
  const s = o as unknown as Parameters<typeof onCafeNetwork>[1];
  return {
    cafeOnly: o.cafeOnly,
    wifiName: o.wifiName ?? '',
    networkTtlMinutes: o.networkTtlMinutes,
    ipv4Range: !!o.ipv4Range,
    networks: (o.networks ?? []).map((n: any) => ({
      id: String(n._id),
      value: n.value,
      family: n.family,
      source: n.source,
      label: n.label,
      lastSeenAt: n.lastSeenAt,
      active: n.source === 'manual' || Date.now() - new Date(n.lastSeenAt).getTime() <= o.networkTtlMinutes * 60_000,
    })),
    counter: { linked: !!o.counterKeyCreatedAt, linkedAt: o.counterKeyCreatedAt, lastSeenAt: o.counterLastSeenAt },
    you: { network: ip ? networkKey(ip) : null, recognised: onCafeNetwork(ip, s) },
  };
}

export async function getPlayAdmin(req: Request, res: Response) {
  res.json({ play: adminView(await getPlayDoc(), req) });
}

const PlayUpdate = z
  .object({
    cafeOnly: z.boolean(),
    wifiName: z.string().trim().max(40),
    networkTtlMinutes: z.number().int().min(5).max(24 * 60),
    ipv4Range: z.boolean(),
  })
  .partial();

export async function updatePlay(req: Request, res: Response) {
  const input = PlayUpdate.parse(req.body);
  const doc = await getPlayDoc();
  doc.set(input);
  await doc.save();
  invalidatePlaySettings();
  await audit(req, 'play.settings', { type: 'play' }, input);
  res.json({ play: adminView(doc, req) });
}

const TrustInput = z.object({ label: z.string().trim().max(60).default('') });

/** Trusts the network the admin is using right now (for cafés with a fixed internet address). */
export async function trustCurrentNetwork(req: Request, res: Response) {
  const { label } = TrustInput.parse(req.body ?? {});
  const ip = clientIp(req);
  if (!ip) throw badRequest('Could not detect your network.');
  if (env().NODE_ENV === 'production' && isLoopbackOrPrivate(ip)) throw badRequest('This is a private address; open the admin from the café Wi-Fi.');
  await rememberNetwork(ip, 'manual', label || 'Trusted by admin');
  await audit(req, 'play.network_trusted', { type: 'play' }, { network: networkKey(ip)?.value });
  res.json({ play: adminView(await getPlayDoc(), req) });
}

export async function removeNetwork(req: Request, res: Response) {
  const id = objectId.parse(req.params.id);
  const doc = await getPlayDoc();
  const n = doc.networks.id(id);
  if (!n) throw notFound('Network not found');
  n.deleteOne();
  await doc.save();
  invalidatePlaySettings();
  await audit(req, 'play.network_removed', { type: 'play' }, { id });
  res.json({ play: adminView(doc, req) });
}

/** Creates (or replaces) the secret link for the Wi-Fi beacon page. Shown once. */
export async function createCounterKey(req: Request, res: Response) {
  const key = randomToken(24);
  const doc = await getPlayDoc();
  doc.set({ counterKeyHash: sha256(key), counterKeyCreatedAt: new Date(), counterLastSeenAt: null });
  await doc.save();
  invalidatePlaySettings();
  await audit(req, 'play.counter_linked', { type: 'play' });
  res.status(201).json({ key, url: `${env().APP_ORIGIN}/counter#key=${key}` });
}
