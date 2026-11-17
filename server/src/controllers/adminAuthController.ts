import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { Admin, AdminSession } from '../models/Admin.js';
import { HttpError, forbidden } from '../middleware/errors.js';
import { createAdminSession, destroyAdminSession } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { hashPassword, safeEqual, sha256, verifyPassword } from '../services/crypto.js';
import { AdminBootstrap, AdminLogin, AdminPasswordChange } from '../validators/schemas.js';

const LOCK_AFTER = 8;
const LOCK_MS = 15 * 60 * 1000;
// A valid scrypt hash used to keep timing similar when the username does not exist.
let dummyHash: string | null = null;

function publicAdmin(a: { username: string; displayName?: string | null; role?: string | null }) {
  return { username: a.username, displayName: a.displayName || a.username, role: a.role };
}

export async function status(_req: Request, res: Response) {
  const count = await Admin.estimatedDocumentCount();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ needsBootstrap: count === 0, bootstrapEnabled: count === 0 && !!env().ADMIN_BOOTSTRAP_TOKEN });
}

/** Creates the first admin. Requires ADMIN_BOOTSTRAP_TOKEN and only works while no admin exists. */
export async function bootstrap(req: Request, res: Response) {
  const input = AdminBootstrap.parse(req.body);
  const configured = env().ADMIN_BOOTSTRAP_TOKEN;
  if (!configured || configured.length < 16) throw forbidden('Admin bootstrap is disabled.');
  if (!safeEqual(sha256(input.token), sha256(configured))) throw forbidden('Invalid bootstrap token.');
  if ((await Admin.countDocuments()) > 0) throw forbidden('An admin already exists.');
  const admin = await Admin.create({
    username: input.username,
    displayName: input.displayName,
    passwordHash: await hashPassword(input.password),
    role: 'owner',
  });
  await createAdminSession(req, res, admin._id);
  req.admin = admin;
  await audit(req, 'admin.bootstrap', { type: 'admin', id: admin._id });
  res.status(201).json({ admin: publicAdmin(admin) });
}

export async function login(req: Request, res: Response) {
  const { username, password } = AdminLogin.parse(req.body);
  const admin = await Admin.findOne({ username: username.toLowerCase() }).select('+passwordHash');
  if (!admin) {
    dummyHash ??= await hashPassword('timing-equaliser-password-1');
    await verifyPassword(password, dummyHash);
    throw new HttpError(401, 'invalid_credentials', 'Incorrect username or password.');
  }
  if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
    throw new HttpError(423, 'locked', 'Too many failed attempts. Please try again later.');
  }
  const ok = await verifyPassword(password, admin.passwordHash);
  if (!ok) {
    admin.failedAttempts += 1;
    if (admin.failedAttempts >= LOCK_AFTER) {
      admin.lockedUntil = new Date(Date.now() + LOCK_MS);
      admin.failedAttempts = 0;
    }
    await admin.save();
    throw new HttpError(401, 'invalid_credentials', 'Incorrect username or password.');
  }
  admin.failedAttempts = 0;
  admin.lockedUntil = null;
  admin.lastLoginAt = new Date();
  await admin.save();
  await createAdminSession(req, res, admin._id);
  req.admin = admin;
  await audit(req, 'admin.login');
  res.json({ admin: publicAdmin(admin) });
}

export async function logout(req: Request, res: Response) {
  await destroyAdminSession(req, res);
  res.json({ ok: true });
}

export async function me(req: Request, res: Response) {
  res.json({ admin: publicAdmin(req.admin!) });
}

export async function changePassword(req: Request, res: Response) {
  const input = AdminPasswordChange.parse(req.body);
  const admin = await Admin.findById(req.admin!._id).select('+passwordHash');
  if (!admin || !(await verifyPassword(input.currentPassword, admin.passwordHash))) {
    throw new HttpError(400, 'invalid_password', 'Current password is incorrect.');
  }
  admin.passwordHash = await hashPassword(input.newPassword);
  await admin.save();
  // Sign out every other session.
  await AdminSession.deleteMany({ admin: admin._id });
  await createAdminSession(req, res, admin._id);
  await audit(req, 'admin.password_changed');
  res.json({ ok: true });
}
