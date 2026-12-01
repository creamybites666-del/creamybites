import net from 'node:net';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { PlayAccess } from '../models/PlayAccess.js';
import { hmac, safeEqual } from './crypto.js';

/**
 * Café-only play.
 *
 * A visitor may play when café-only mode is off, OR they are on the café network (detected by the
 * counter-screen beacon or a network an admin trusted), OR they hold a Play Pass from scanning the
 * rotating QR code shown on the counter screen. Browsing the site is never restricted.
 */

export const PASS_COOKIE = 'cb_play_pass';
const CODE_WINDOW_MS = 60_000;
/** Codes from the current and two previous minutes are accepted (scan + slow connection). */
const CODE_GRACE_WINDOWS = 2;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const MAX_NETWORKS = 12;

// ---------------------------------------------------------------------------
// Settings (cached briefly — read on every game launch)
// ---------------------------------------------------------------------------

let settingsCache: { at: number; value: PlaySettings } | null = null;
const SETTINGS_CACHE_MS = 5_000;

export interface PlaySettings {
  cafeOnly: boolean;
  wifiEnabled: boolean;
  qrEnabled: boolean;
  wifiName?: string | null;
  passMinutes: number;
  networkTtlMinutes: number;
  networks: { _id?: unknown; value: string; family: 'ipv4' | 'ipv6'; source: 'beacon' | 'manual'; label?: string | null; lastSeenAt: Date }[];
  counterKeyCreatedAt?: Date | null;
  counterLastSeenAt?: Date | null;
}

export async function getPlayDoc() {
  const doc = await PlayAccess.findOneAndUpdate(
    { key: 'play' },
    { $setOnInsert: { key: 'play' } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  return doc!;
}

export async function getPlaySettings(): Promise<PlaySettings> {
  if (settingsCache && Date.now() - settingsCache.at < SETTINGS_CACHE_MS) return settingsCache.value;
  const doc = await getPlayDoc();
  const value = doc.toObject() as unknown as PlaySettings;
  settingsCache = { at: Date.now(), value };
  return value;
}

export function invalidatePlaySettings() {
  settingsCache = null;
}

// ---------------------------------------------------------------------------
// Client IP and network keys
// ---------------------------------------------------------------------------

/** The visitor's real IP as seen by the edge proxy (Cloudflare on Render) or Express. */
export function clientIp(req: Request): string | null {
  const header = env().clientIpHeader;
  let ip: string | undefined;
  if (header) {
    const raw = req.headers[header];
    ip = (Array.isArray(raw) ? raw[0] : raw)?.split(',')[0]?.trim();
  }
  ip ||= req.ip || req.socket.remoteAddress || undefined;
  if (!ip) return null;
  if (ip.startsWith('::ffff:') && net.isIPv4(ip.slice(7))) ip = ip.slice(7);
  return net.isIP(ip) ? ip : null;
}

function expandIPv6(ip: string): string[] {
  const [head, tail] = ip.split('::') as [string, string | undefined];
  const h = head ? head.split(':') : [];
  const t = tail !== undefined && tail !== '' ? tail.split(':') : [];
  // Embedded IPv4 at the end (e.g. ::ffff:1.2.3.4) — convert to two hextets.
  const last = (t.length ? t : h).at(-1);
  if (last && net.isIPv4(last)) {
    const parts = last.split('.').map(Number);
    const extra = [((parts[0]! << 8) | parts[1]!).toString(16), ((parts[2]! << 8) | parts[3]!).toString(16)];
    if (t.length) t.splice(-1, 1, ...extra);
    else h.splice(-1, 1, ...extra);
  }
  const missing = tail !== undefined ? 8 - h.length - t.length : 0;
  return [...h, ...Array(Math.max(missing, 0)).fill('0'), ...t].map((x) => x.toLowerCase().replace(/^0+(?=.)/, ''));
}

/** IPv4 → the address; IPv6 → its /64 prefix (one household / café connection). */
/** IPv4 written in IPv6 form (::ffff:1.2.3.4) is the IPv4 address — never a shared IPv6 /64. */
function unmapIPv4(ip: string) {
  const m = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip.trim());
  return m ? m[1] : ip.trim();
}

export function networkKey(raw: string): { value: string; family: 'ipv4' | 'ipv6' } | null {
  const ip = unmapIPv4(raw);
  if (net.isIPv4(ip)) return { value: ip, family: 'ipv4' };
  if (ip === '::1') return { value: '::1', family: 'ipv6' };
  if (net.isIPv6(ip)) return { value: `${expandIPv6(ip).slice(0, 4).join(':')}::/64`, family: 'ipv6' };
  return null;
}

export function isLoopbackOrPrivate(raw: string) {
  const ip = unmapIPv4(raw);
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip) || ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip);
}

export function onCafeNetwork(ip: string | null, settings: PlaySettings, now = Date.now()) {
  if (!ip || !settings.wifiEnabled) return false;
  const key = networkKey(ip);
  if (!key) return false;
  const ttl = settings.networkTtlMinutes * 60_000;
  return settings.networks.some(
    (n) => n.value === key.value && (n.source === 'manual' || now - new Date(n.lastSeenAt).getTime() <= ttl),
  );
}

/** Records (or refreshes) a network as the café's. Beacon entries replace stale beacon entries. */
export async function rememberNetwork(ip: string, source: 'beacon' | 'manual', label = '') {
  const key = networkKey(ip);
  if (!key) return null;
  const doc = await getPlayDoc();
  const existing = doc.networks.find((n) => n.value === key.value);
  if (existing) {
    existing.lastSeenAt = new Date();
    if (source === 'manual') {
      existing.source = 'manual';
      if (label) existing.label = label;
    }
  } else {
    doc.networks.push({ value: key.value, family: key.family, source, label, lastSeenAt: new Date() });
  }
  // Keep the list short: drop beacon networks not seen for 7 days, then the oldest beacon ones.
  const weekAgo = Date.now() - 7 * 24 * 60 * 60_000;
  const keep = doc.networks.filter((n) => n.source === 'manual' || new Date(n.lastSeenAt).getTime() > weekAgo);
  keep.sort((a, b) => (a.source === b.source ? new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime() : a.source === 'manual' ? -1 : 1));
  doc.set('networks', keep.slice(0, MAX_NETWORKS));
  if (source === 'beacon') doc.counterLastSeenAt = new Date();
  await doc.save();
  invalidatePlaySettings();
  return key;
}

// ---------------------------------------------------------------------------
// Rotating counter codes (TOTP-style, derived from SESSION_SECRET)
// ---------------------------------------------------------------------------

function codeFor(window: number) {
  const digest = Buffer.from(hmac(`counter-code:${window}`), 'base64url');
  let out = '';
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[digest[i]! % CODE_ALPHABET.length];
  return out;
}

export function currentCode(now = Date.now()) {
  const window = Math.floor(now / CODE_WINDOW_MS);
  return { code: codeFor(window), expiresAt: (window + 1) * CODE_WINDOW_MS };
}

export function verifyCode(input: string, now = Date.now()) {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) return false;
  const window = Math.floor(now / CODE_WINDOW_MS);
  for (let i = 0; i <= CODE_GRACE_WINDOWS; i++) {
    if (safeEqual(codeFor(window - i), code)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Play Pass cookie
// ---------------------------------------------------------------------------

export function issuePass(res: Response, minutes: number) {
  const expiresAt = Date.now() + minutes * 60_000;
  const value = `${expiresAt}.${hmac(`play-pass:${expiresAt}`)}`;
  res.cookie(PASS_COOKIE, value, { httpOnly: true, secure: env().cookieSecure, sameSite: 'lax', path: '/', maxAge: minutes * 60_000 });
  return expiresAt;
}

export function readPass(req: Request): number | null {
  const raw = req.cookies?.[PASS_COOKIE];
  if (typeof raw !== 'string') return null;
  const [exp, sig] = raw.split('.');
  const expiresAt = Number(exp);
  if (!sig || !Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
  return safeEqual(hmac(`play-pass:${expiresAt}`), sig) ? expiresAt : null;
}

// ---------------------------------------------------------------------------
// Decision
// ---------------------------------------------------------------------------

export interface AccessResult {
  cafeOnly: boolean;
  allowed: boolean;
  via: 'open' | 'wifi' | 'pass' | null;
  passExpiresAt: number | null;
  wifiEnabled: boolean;
  qrEnabled: boolean;
  wifiName: string;
}

export async function checkAccess(req: Request): Promise<AccessResult> {
  const s = await getPlaySettings();
  const base = { cafeOnly: s.cafeOnly, wifiEnabled: s.wifiEnabled, qrEnabled: s.qrEnabled, wifiName: s.wifiName ?? '' };
  if (!s.cafeOnly) return { ...base, allowed: true, via: 'open', passExpiresAt: null };
  const pass = s.qrEnabled ? readPass(req) : null;
  if (pass) return { ...base, allowed: true, via: 'pass', passExpiresAt: pass };
  if (onCafeNetwork(clientIp(req), s)) return { ...base, allowed: true, via: 'wifi', passExpiresAt: null };
  return { ...base, allowed: false, via: null, passExpiresAt: null };
}
