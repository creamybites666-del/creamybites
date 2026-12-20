import { newId } from './crypto.js';
import { getSetting, putSetting } from './db.js';
import type { Ctx } from './http.js';
import { networkKey, sameNetwork } from './ip.js';
import type { D1Database } from './platform.js';

/**
 * Café-only play (Wi-Fi).
 *
 * A visitor may play when café-only mode is off, OR they are on the café Wi-Fi — recognised by its
 * public internet address, which the Wi-Fi beacon page reports (or an admin trusted). Browsing the
 * site is never restricted. On Cloudflare the visitor's address is CF-Connecting-IP, which
 * Cloudflare sets itself, so it cannot be faked.
 */

const MAX_NETWORKS = 12;
const KEY = 'play';

export interface CafeNetwork {
  id: string;
  value: string;
  family: 'ipv4' | 'ipv6';
  source: 'beacon' | 'manual';
  label: string;
  lastSeenAt: number;
}

export interface PlaySettings {
  cafeOnly: boolean;
  wifiName: string;
  networkTtlMinutes: number;
  ipv4Range: boolean;
  networks: CafeNetwork[];
  counterKeyHash: string | null;
  counterKeyCreatedAt: number | null;
  counterLastSeenAt: number | null;
}

const defaults = (): PlaySettings => ({
  cafeOnly: false,
  wifiName: '',
  networkTtlMinutes: 60,
  ipv4Range: false,
  networks: [],
  counterKeyHash: null,
  counterKeyCreatedAt: null,
  counterLastSeenAt: null,
});

// Read on every game launch and game file: cached briefly per Worker instance.
let cache: { db: D1Database; at: number; value: PlaySettings } | null = null;
const CACHE_MS = 5_000;

export async function getPlaySettings(db: D1Database): Promise<PlaySettings> {
  if (cache && cache.db === db && Date.now() - cache.at < CACHE_MS) return cache.value;
  const value = await getSetting(db, KEY, defaults);
  cache = { db, at: Date.now(), value };
  return value;
}

/** Fresh copy for changing and saving. */
export async function loadPlaySettings(db: D1Database): Promise<PlaySettings> {
  return getSetting(db, KEY, defaults);
}

export async function savePlaySettings(db: D1Database, value: PlaySettings) {
  await putSetting(db, KEY, value);
  cache = null;
}

export function invalidatePlaySettings() {
  cache = null;
}

export function onCafeNetwork(ip: string | null, settings: PlaySettings, now = Date.now()) {
  if (!ip) return false;
  const key = networkKey(ip);
  if (!key) return false;
  const ttl = settings.networkTtlMinutes * 60_000;
  return settings.networks.some(
    (n) => sameNetwork(n.value, key, !!settings.ipv4Range) && (n.source === 'manual' || now - n.lastSeenAt <= ttl),
  );
}

/** Records (or refreshes) a network as the café's. Beacon entries replace stale beacon entries. */
export async function rememberNetwork(db: D1Database, ip: string, source: 'beacon' | 'manual', label = '') {
  const key = networkKey(ip);
  if (!key) return null;
  const doc = await loadPlaySettings(db);
  const now = Date.now();
  const existing = doc.networks.find((n) => n.value === key.value);
  if (existing) {
    existing.lastSeenAt = now;
    if (source === 'manual') {
      existing.source = 'manual';
      if (label) existing.label = label;
    }
  } else {
    doc.networks.push({ id: newId(), value: key.value, family: key.family, source, label, lastSeenAt: now });
  }
  // Keep the list short: drop beacon networks not seen for 7 days, then the oldest beacon ones.
  const weekAgo = now - 7 * 24 * 60 * 60_000;
  const keep = doc.networks.filter((n) => n.source === 'manual' || n.lastSeenAt > weekAgo);
  keep.sort((a, b) => (a.source === b.source ? b.lastSeenAt - a.lastSeenAt : a.source === 'manual' ? -1 : 1));
  doc.networks = keep.slice(0, MAX_NETWORKS);
  if (source === 'beacon') doc.counterLastSeenAt = now;
  await savePlaySettings(db, doc);
  return key;
}

export interface AccessResult {
  cafeOnly: boolean;
  allowed: boolean;
  via: 'open' | 'wifi' | null;
  wifiName: string;
}

export async function checkAccess(ctx: Ctx): Promise<AccessResult> {
  const s = await getPlaySettings(ctx.db);
  const base = { cafeOnly: s.cafeOnly, wifiName: s.wifiName ?? '' };
  if (!s.cafeOnly) return { ...base, allowed: true, via: 'open' };
  if (onCafeNetwork(ctx.ip, s)) return { ...base, allowed: true, via: 'wifi' };
  return { ...base, allowed: false, via: null };
}
