import { newId, randomToken, sha256 } from './crypto.js';
import { one, run } from './db.js';
import { clearCookie, readCookie, setCookie, unauthorized, type AdminRow, type Ctx, type GuestRow } from './http.js';

export const GUEST_COOKIE = 'cb_guest';
export const ADMIN_COOKIE = 'cb_admin';
const GUEST_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000; // browsers cap cookies at ~400 days
const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;

const validToken = (t: unknown): t is string => typeof t === 'string' && t.length >= 32 && t.length <= 64;

// ---------------------------------------------------------------------------
// Guest players (anonymous, no login)
// ---------------------------------------------------------------------------

export async function issueGuestCookie(ctx: Ctx) {
  const token = randomToken(32);
  setCookie(ctx, GUEST_COOKIE, token, { sameSite: 'Lax', maxAgeMs: GUEST_MAX_AGE_MS });
  return { token, tokenHash: await sha256(token) };
}

export function refreshGuestCookie(ctx: Ctx) {
  const token = readCookie(ctx.req, GUEST_COOKIE);
  if (validToken(token)) setCookie(ctx, GUEST_COOKIE, token, { sameSite: 'Lax', maxAgeMs: GUEST_MAX_AGE_MS });
}

export function clearGuestCookie(ctx: Ctx) {
  clearCookie(ctx, GUEST_COOKIE, 'Lax');
}

/** Sets ctx.guest when a valid guest cookie is present. Never fails the request. */
export async function loadGuest(ctx: Ctx) {
  ctx.guest = null;
  const token = readCookie(ctx.req, GUEST_COOKIE);
  if (!validToken(token)) return;
  const guest = await one<GuestRow>(ctx.db, 'SELECT * FROM guests WHERE token_hash = ?', await sha256(token));
  if (!guest) return;
  ctx.guest = guest;
  // Throttled activity timestamp.
  const now = Date.now();
  if (now - guest.last_active_at > 10 * 60 * 1000) {
    guest.last_active_at = now;
    ctx.waitUntil(run(ctx.db, 'UPDATE guests SET last_active_at = ? WHERE id = ?', now, guest.id));
  }
}

export function requireGuest(ctx: Ctx) {
  if (!ctx.guest) throw unauthorized('guest_required', 'Please enter a player name first.');
}

// ---------------------------------------------------------------------------
// Admin authentication (server-side sessions)
// ---------------------------------------------------------------------------

export async function createAdminSession(ctx: Ctx, adminId: string) {
  const token = randomToken(32);
  const now = Date.now();
  await run(
    ctx.db,
    'INSERT INTO admin_sessions (id, admin_id, token_hash, expires_at, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    newId(),
    adminId,
    await sha256(token),
    now + ADMIN_SESSION_MS,
    (ctx.req.headers.get('user-agent') ?? '').slice(0, 300),
    now,
  );
  // Old sessions are tidied up now and then.
  ctx.waitUntil(run(ctx.db, 'DELETE FROM admin_sessions WHERE expires_at < ?', now));
  setCookie(ctx, ADMIN_COOKIE, token, { sameSite: 'Strict', maxAgeMs: ADMIN_SESSION_MS });
}

export async function destroyAdminSession(ctx: Ctx) {
  const token = readCookie(ctx.req, ADMIN_COOKIE);
  if (typeof token === 'string' && token) await run(ctx.db, 'DELETE FROM admin_sessions WHERE token_hash = ?', await sha256(token));
  clearCookie(ctx, ADMIN_COOKIE, 'Strict');
}

export async function loadAdmin(ctx: Ctx) {
  ctx.admin = null;
  const token = readCookie(ctx.req, ADMIN_COOKIE);
  if (!validToken(token)) return;
  ctx.admin = await one<AdminRow>(
    ctx.db,
    `SELECT a.* FROM admin_sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ?`,
    await sha256(token),
    Date.now(),
  );
}

export function requireAdmin(ctx: Ctx) {
  if (!ctx.admin) throw unauthorized('admin_required', 'Admin sign-in required.');
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

export async function audit(ctx: Ctx, action: string, target: { type?: string; id?: unknown } = {}, details: Record<string, unknown> = {}) {
  try {
    await run(
      ctx.db,
      'INSERT INTO audit_log (id, admin_id, admin_name, action, target_type, target_id, details, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      newId(),
      ctx.admin?.id ?? null,
      ctx.admin?.username ?? '',
      action,
      target.type ?? '',
      target.id ? String(target.id) : '',
      JSON.stringify(details),
      ctx.ip ?? '',
      Date.now(),
    );
  } catch (err) {
    console.error('[audit] failed to write audit log', err);
  }
}
