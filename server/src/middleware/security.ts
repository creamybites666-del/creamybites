import type { NextFunction, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { env } from '../config/env.js';
import { forbidden } from './errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated endpoints: state-changing requests must come from the
 * app's own origin. Browsers always send `Origin` on cross-origin POST/PATCH/DELETE requests.
 */
export function sameOriginOnly(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.headers.origin;
  const allowed = new Set([env().APP_ORIGIN, env().API_ORIGIN]);
  if (origin && origin !== 'null' && !allowed.has(origin)) {
    return next(forbidden('Cross-origin request blocked.'));
  }
  if (origin === 'null') return next(forbidden('Cross-origin request blocked.'));
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site') return next(forbidden('Cross-site request blocked.'));
  next();
}

const json = (message: string) => ({ error: 'rate_limited', message });
const skipInTest = () => env().NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_TESTS !== '1';

export const generalLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: json('Too many requests. Please slow down.'),
  skip: skipInTest,
});

export const guestCreateLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: json('Too many new players from this network. Please try again later.'),
  skip: skipInTest,
});

export const scoreLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: json('Too many score submissions.'),
  skip: skipInTest,
});

export const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: json('Too many sign-in attempts. Please wait 15 minutes.'),
  skip: skipInTest,
});

export const imageUpload = () =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env().MAX_IMAGE_UPLOAD_MB * 1024 * 1024, files: 1, fields: 10 },
  }).single('image');

export const archiveUpload = () =>
  multer({
    storage: multer.diskStorage({
      destination: env().UPLOAD_STAGING_PATH,
      filename: (_req, _file, cb) => cb(null, `upload-${Date.now()}-${Math.random().toString(36).slice(2)}.zip`),
    }),
    limits: { fileSize: env().MAX_GAME_ARCHIVE_MB * 1024 * 1024, files: 1, fields: 10 },
    fileFilter: (_req, file, cb) => {
      const ok = /\.zip$/i.test(file.originalname);
      cb(null, ok);
    },
  }).single('archive');
