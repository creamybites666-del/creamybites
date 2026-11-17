import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { env } from './config/env.js';
import { Game } from './models/Game.js';
import { GamePackage } from './models/GamePackage.js';
import { verifyPreview } from './services/crypto.js';
import { packageDir } from './services/storage.js';
import { invalidateShellCache } from './services/htmlShell.js';

/**
 * The isolated game origin. Uploaded game files are only ever served from here — never from the
 * main app origin — so game code cannot read Creamy Bites cookies, storage or DOM. This app sets
 * no cookies, exposes no API, and only allows itself to be framed by the Creamy Bites app.
 */

const cache = new Map<string, { ok: boolean; at: number }>();
const CACHE_MS = 15_000;

export function invalidateGameHostCache() {
  cache.clear();
  invalidateShellCache();
}

async function isServable(gameId: string, pkgId: string) {
  const key = `${gameId}:${pkgId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.ok;
  let ok = false;
  if (/^[a-f0-9]{24}$/.test(gameId) && /^[a-f0-9]{24}$/.test(pkgId)) {
    const [game, pkg] = await Promise.all([
      Game.findOne({ _id: gameId, published: true, activePackage: pkgId }, '_id').lean(),
      GamePackage.findOne({ _id: pkgId, game: gameId, status: 'active' }, '_id').lean(),
    ]);
    ok = !!game && !!pkg;
  }
  cache.set(key, { ok, at: Date.now() });
  return ok;
}

function gameCsp() {
  const ancestors = env().APP_ORIGIN;
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    `frame-ancestors ${ancestors}`,
  ].join('; ');
}

function setGameHeaders(res: Response) {
  res.setHeader('Content-Security-Policy', gameCsp());
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), display-capture=()',
  );
}

async function sendGameFile(req: Request, res: Response, gameId: string, pkgId: string, rest: string[], preview: boolean) {
  const rel = rest.join('/');
  if (!rel || rel.includes('\0') || rest.some((s) => s === '..' || s === '.' || s.startsWith('.'))) {
    res.status(404).type('text/plain').send('Not found');
    return;
  }
  let root: string;
  try {
    root = packageDir(gameId, pkgId);
  } catch {
    res.status(404).type('text/plain').send('Not found');
    return;
  }
  const file = path.resolve(root, ...rest);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.status(404).type('text/plain').send('Not found');
    return;
  }
  setGameHeaders(res);
  const isHtml = /\.html?$/i.test(file);
  res.setHeader(
    'Cache-Control',
    preview ? 'no-store' : isHtml ? 'public, max-age=300' : 'public, max-age=31536000, immutable',
  );
  res.sendFile(file, { dotfiles: 'deny', lastModified: true, etag: true, cacheControl: false }, (err) => {
    if (err && !res.headersSent) res.status(404).type('text/plain').send('Not found');
  });
}

export function createGamesApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'strong');

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  });

  app.get('/g/:gameId/:pkgId/*rest', async (req, res) => {
    const { gameId, pkgId } = req.params as { gameId: string; pkgId: string };
    const rest = (req.params as unknown as { rest: string[] }).rest;
    if (!(await isServable(gameId, pkgId))) {
      res.status(404).type('text/plain').send('Game not available');
      return;
    }
    await sendGameFile(req, res, gameId, pkgId, rest, false);
  });

  // Signed, expiring admin preview of any uploaded version (including unpublished ones).
  app.get('/p/:exp/:sig/:gameId/:pkgId/*rest', async (req, res) => {
    const { exp, sig, gameId, pkgId } = req.params as unknown as Record<string, string>;
    const rest = (req.params as unknown as { rest: string[] }).rest;
    if (!verifyPreview(gameId!, pkgId!, Number(exp), sig!)) {
      res.status(403).type('text/plain').send('Preview link expired');
      return;
    }
    await sendGameFile(req, res, gameId!, pkgId!, rest, true);
  });

  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Not found');
  });
  return app;
}
