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
  currentCode,
  getPlayDoc,
  getPlaySettings,
  invalidatePlaySettings,
  isLoopbackOrPrivate,
  issuePass,
  networkKey,
  onCafeNetwork,
  rememberNetwork,
  verifyCode,
} from '../services/playAccess.js';
import { encodePath, gameLaunchPath } from '../services/storage.js';
import { objectId } from '../validators/schemas.js';

const LAUNCH_TTL_MS = 6 * 60 * 60 * 1000;
export const CAFE_ONLY_MESSAGE = 'Games can be played inside Creamy Bites. Join the café Wi-Fi or scan the QR code at the counter.';

// ---------------------------------------------------------------------------
// Visitors
// ---------------------------------------------------------------------------

export async function getAccess(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await checkAccess(req));
}

const RedeemInput = z.object({ code: z.string().trim().min(4).max(20) });

/** Exchanges the code shown on the counter screen (QR or typed) for a time-limited Play Pass. */
export async function redeemPass(req: Request, res: Response) {
  const { code } = RedeemInput.parse(req.body);
  const s = await getPlaySettings();
  if (!s.qrEnabled) throw badRequest('Counter codes are switched off. Join the café Wi-Fi to play.');
  if (!verifyCode(code)) {
    throw new HttpError(422, 'invalid_code', 'That code has changed — please scan the QR code on the counter again.');
  }
  const passExpiresAt = issuePass(res, s.passMinutes);
  await audit(req, 'play.pass_issued', { type: 'pass' }, { minutes: s.passMinutes });
  res.json({ allowed: true, via: 'pass', passExpiresAt });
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
// Counter screen (a tablet on the café Wi-Fi)
// ---------------------------------------------------------------------------

/**
 * Called every minute by the counter screen. Proves the device with its counter key, records the
 * café network it is on (so changing broadband addresses are followed automatically) and returns
 * the current rotating code for the QR.
 */
export async function counterHeartbeat(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  const key = String(req.headers['x-counter-key'] ?? '');
  const doc = await getPlayDoc();
  const withKey = await PlayAccess.findById(doc._id).select('+counterKeyHash').lean();
  if (!key || !withKey?.counterKeyHash || !safeEqual(sha256(key), withKey.counterKeyHash)) {
    throw new HttpError(401, 'counter_key', 'This counter screen is not linked. Create a new counter link in Admin → Café play.');
  }
  const s = await getPlaySettings();
  const ip = clientIp(req);
  let network: { value: string; family: string } | null = null;
  if (ip && s.wifiEnabled && (env().NODE_ENV !== 'production' || !isLoopbackOrPrivate(ip))) {
    network = await rememberNetwork(ip, 'beacon');
  } else {
    doc.counterLastSeenAt = new Date();
    await doc.save();
    invalidatePlaySettings();
  }
  const { code, expiresAt } = currentCode();
  res.json({
    code,
    codeExpiresAt: expiresAt,
    cafeOnly: s.cafeOnly,
    wifiEnabled: s.wifiEnabled,
    qrEnabled: s.qrEnabled,
    wifiName: s.wifiName ?? '',
    passMinutes: s.passMinutes,
    network,
  });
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
    wifiEnabled: o.wifiEnabled,
    qrEnabled: o.qrEnabled,
    wifiName: o.wifiName ?? '',
    passMinutes: o.passMinutes,
    networkTtlMinutes: o.networkTtlMinutes,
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
    you: { network: ip ? networkKey(ip) : null, recognised: onCafeNetwork(ip, { ...s, wifiEnabled: true }) },
  };
}

export async function getPlayAdmin(req: Request, res: Response) {
  res.json({ play: adminView(await getPlayDoc(), req) });
}

const PlayUpdate = z
  .object({
    cafeOnly: z.boolean(),
    wifiEnabled: z.boolean(),
    qrEnabled: z.boolean(),
    wifiName: z.string().trim().max(40),
    passMinutes: z.number().int().min(15).max(24 * 60),
    networkTtlMinutes: z.number().int().min(5).max(24 * 60),
  })
  .partial();

export async function updatePlay(req: Request, res: Response) {
  const input = PlayUpdate.parse(req.body);
  const doc = await getPlayDoc();
  if (input.cafeOnly && input.wifiEnabled === false && input.qrEnabled === false) {
    throw badRequest('Keep Wi-Fi or counter codes switched on, otherwise nobody can play.');
  }
  doc.set(input);
  if (doc.cafeOnly && !doc.wifiEnabled && !doc.qrEnabled) throw badRequest('Keep Wi-Fi or counter codes switched on, otherwise nobody can play.');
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

/** Creates (or replaces) the secret link for the counter screen. Shown once. */
export async function createCounterKey(req: Request, res: Response) {
  const key = randomToken(24);
  const doc = await getPlayDoc();
  doc.set({ counterKeyHash: sha256(key), counterKeyCreatedAt: new Date(), counterLastSeenAt: null });
  await doc.save();
  invalidatePlaySettings();
  await audit(req, 'play.counter_linked', { type: 'play' });
  res.status(201).json({ key, url: `${env().APP_ORIGIN}/counter#key=${key}` });
}
