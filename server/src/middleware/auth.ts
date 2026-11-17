import type { CookieOptions, NextFunction, Request, Response } from 'express';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { Admin, AdminSession, type AdminDoc } from '../models/Admin.js';
import { GuestPlayer, type GuestPlayerDoc } from '../models/GuestPlayer.js';
import { randomToken, sha256 } from '../services/crypto.js';
import { unauthorized } from './errors.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      guest?: GuestPlayerDoc | null;
      admin?: AdminDoc | null;
    }
  }
}

export const GUEST_COOKIE = 'cb_guest';
export const ADMIN_COOKIE = 'cb_admin';
const GUEST_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000; // browsers cap cookies at ~400 days
const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;

function baseCookie(): CookieOptions {
  return { httpOnly: true, secure: env().cookieSecure, path: '/' };
}

// ---------------------------------------------------------------------------
// Guest players (anonymous, no login)
// ---------------------------------------------------------------------------

export function issueGuestCookie(res: Response): { token: string; tokenHash: string } {
  const token = randomToken(32);
  res.cookie(GUEST_COOKIE, token, { ...baseCookie(), sameSite: 'lax', maxAge: GUEST_MAX_AGE_MS });
  return { token, tokenHash: sha256(token) };
}

export function refreshGuestCookie(req: Request, res: Response) {
  const token = req.cookies?.[GUEST_COOKIE];
  if (typeof token === 'string') {
    res.cookie(GUEST_COOKIE, token, { ...baseCookie(), sameSite: 'lax', maxAge: GUEST_MAX_AGE_MS });
  }
}

export function clearGuestCookie(res: Response) {
  res.clearCookie(GUEST_COOKIE, { ...baseCookie(), sameSite: 'lax' });
}

/** Attaches req.guest when a valid guest cookie is present. Never fails the request. */
export async function loadGuest(req: Request, _res: Response, next: NextFunction) {
  req.guest = null;
  const token = req.cookies?.[GUEST_COOKIE];
  if (typeof token === 'string' && token.length >= 32 && token.length <= 64) {
    const guest = await GuestPlayer.findOne({ tokenHash: sha256(token) });
    if (guest) {
      req.guest = guest;
      // Throttled activity timestamp.
      if (Date.now() - guest.lastActiveAt.getTime() > 10 * 60 * 1000) {
        guest.lastActiveAt = new Date();
        await guest.save();
      }
    }
  }
  next();
}

export function requireGuest(req: Request, _res: Response, next: NextFunction) {
  if (!req.guest) return next(unauthorized('guest_required', 'Please enter a player name first.'));
  next();
}

// ---------------------------------------------------------------------------
// Admin authentication (server-side sessions)
// ---------------------------------------------------------------------------

export async function createAdminSession(req: Request, res: Response, adminId: Types.ObjectId) {
  const token = randomToken(32);
  await AdminSession.create({
    admin: adminId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + ADMIN_SESSION_MS),
    userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300),
  });
  res.cookie(ADMIN_COOKIE, token, { ...baseCookie(), sameSite: 'strict', maxAge: ADMIN_SESSION_MS });
}

export async function destroyAdminSession(req: Request, res: Response) {
  const token = req.cookies?.[ADMIN_COOKIE];
  if (typeof token === 'string') await AdminSession.deleteOne({ tokenHash: sha256(token) });
  res.clearCookie(ADMIN_COOKIE, { ...baseCookie(), sameSite: 'strict' });
}

export async function loadAdmin(req: Request, _res: Response, next: NextFunction) {
  req.admin = null;
  const token = req.cookies?.[ADMIN_COOKIE];
  if (typeof token === 'string' && token.length >= 32 && token.length <= 64) {
    const session = await AdminSession.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } });
    if (session) req.admin = await Admin.findById(session.admin);
  }
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.admin) return next(unauthorized('admin_required', 'Admin sign-in required.'));
  res_noStore(_res);
  next();
}

function res_noStore(res: Response) {
  res.setHeader('Cache-Control', 'no-store');
}
