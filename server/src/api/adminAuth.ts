import { audit, createAdminSession, destroyAdminSession } from '../auth.js';
import { hashPassword, newId, safeEqual, sha256, verifyPassword } from '../crypto.js';
import { one, run } from '../db.js';
import { HttpError, forbidden, send, type AdminRow, type Ctx } from '../http.js';
import { AdminBootstrap, AdminLogin, AdminPasswordChange } from '../validators.js';

const LOCK_AFTER = 8;
const LOCK_MS = 15 * 60 * 1000;
// A valid hash used to keep timing similar when the username does not exist.
let dummyHash: Promise<string> | null = null;

function publicAdmin(a: { username: string; display_name?: string | null; role?: string | null }) {
  return { username: a.username, displayName: a.display_name || a.username, role: a.role };
}

async function adminCount(ctx: Ctx) {
  return (await one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM admins'))?.n ?? 0;
}

export async function status(ctx: Ctx) {
  const count = await adminCount(ctx);
  ctx.headers.set('Cache-Control', 'no-store');
  return send(ctx, { needsBootstrap: count === 0, bootstrapEnabled: count === 0 && !!ctx.cfg.bootstrapToken });
}

/** Creates the first admin. Requires ADMIN_BOOTSTRAP_TOKEN and only works while no admin exists. */
export async function bootstrap(ctx: Ctx) {
  const input = AdminBootstrap.parse(await ctx.body());
  const configured = ctx.cfg.bootstrapToken;
  if (!configured || configured.length < 16) throw forbidden('Admin bootstrap is disabled.');
  if (!safeEqual(await sha256(input.token), await sha256(configured))) throw forbidden('Invalid bootstrap token.');
  if ((await adminCount(ctx)) > 0) throw forbidden('An admin already exists.');
  const now = Date.now();
  const admin: AdminRow = {
    id: newId(),
    username: input.username,
    display_name: input.displayName,
    password_hash: await hashPassword(input.password),
    role: 'owner',
    failed_attempts: 0,
    locked_until: null,
    last_login_at: null,
  };
  await run(
    ctx.db,
    "INSERT INTO admins (id, username, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, 'owner', ?, ?)",
    admin.id,
    admin.username,
    admin.display_name,
    admin.password_hash,
    now,
    now,
  );
  await createAdminSession(ctx, admin.id);
  ctx.admin = admin;
  await audit(ctx, 'admin.bootstrap', { type: 'admin', id: admin.id });
  return send(ctx, { admin: publicAdmin(admin) }, 201);
}

export async function login(ctx: Ctx) {
  const { username, password } = AdminLogin.parse(await ctx.body());
  const admin = await one<AdminRow>(ctx.db, 'SELECT * FROM admins WHERE username = ?', username.toLowerCase());
  if (!admin) {
    dummyHash ??= hashPassword('timing-equaliser-password-1');
    await verifyPassword(password, await dummyHash);
    throw new HttpError(401, 'invalid_credentials', 'Incorrect username or password.');
  }
  const now = Date.now();
  if (admin.locked_until && admin.locked_until > now) {
    throw new HttpError(423, 'locked', 'Too many failed attempts. Please try again later.');
  }
  if (!(await verifyPassword(password, admin.password_hash))) {
    const failed = admin.failed_attempts + 1;
    if (failed >= LOCK_AFTER) {
      await run(ctx.db, 'UPDATE admins SET failed_attempts = 0, locked_until = ?, updated_at = ? WHERE id = ?', now + LOCK_MS, now, admin.id);
    } else {
      await run(ctx.db, 'UPDATE admins SET failed_attempts = ?, updated_at = ? WHERE id = ?', failed, now, admin.id);
    }
    throw new HttpError(401, 'invalid_credentials', 'Incorrect username or password.');
  }
  await run(ctx.db, 'UPDATE admins SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?', now, now, admin.id);
  await createAdminSession(ctx, admin.id);
  ctx.admin = admin;
  await audit(ctx, 'admin.login');
  return send(ctx, { admin: publicAdmin(admin) });
}

export async function logout(ctx: Ctx) {
  await destroyAdminSession(ctx);
  return send(ctx, { ok: true });
}

export async function me(ctx: Ctx) {
  return send(ctx, { admin: publicAdmin(ctx.admin!) });
}

export async function changePassword(ctx: Ctx) {
  const input = AdminPasswordChange.parse(await ctx.body());
  const admin = ctx.admin!;
  if (!(await verifyPassword(input.currentPassword, admin.password_hash))) {
    throw new HttpError(400, 'invalid_password', 'Current password is incorrect.');
  }
  await run(ctx.db, 'UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?', await hashPassword(input.newPassword), Date.now(), admin.id);
  // Sign out every other session.
  await run(ctx.db, 'DELETE FROM admin_sessions WHERE admin_id = ?', admin.id);
  await createAdminSession(ctx, admin.id);
  await audit(ctx, 'admin.password_changed');
  return send(ctx, { ok: true });
}
