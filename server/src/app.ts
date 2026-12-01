import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { createGamesApp } from './gamesApp.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { generalLimiter } from './middleware/security.js';
import { apiRouter } from './routes/index.js';
import { renderIndexHtml } from './services/htmlShell.js';
import { blobStore, sendStoredFile } from './services/blobStore.js';

export function createApp(options: { mountGamesHost?: boolean } = {}) {
  const e = env();
  const app = express();
  app.disable('x-powered-by');
  if (e.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(e.TRUST_PROXY) ? Number(e.TRUST_PROXY) : e.TRUST_PROXY);

  if (e.gameIsolation === 'sandbox') {
    // Single-domain hosting (e.g. one Render URL): games live under /g and /p on this domain and are
    // isolated by an opaque-origin sandbox (iframe sandbox + CSP sandbox header) instead of a
    // separate origin. Mounted before Helmet so the game's own security headers apply.
    const games = createGamesApp();
    app.use((req, res, next) => (/^\/(g|p|s)\//.test(req.path) ? games(req, res, next) : next()));
  } else if (options.mountGamesHost) {
    // When the game origin shares this server (production, single process), dispatch by Host.
    const games = createGamesApp();
    app.use((req, res, next) => (req.headers.host === e.gamesHost ? games(req, res, next) : next()));
  }

  app.use(compression());
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          frameSrc: [e.gameIsolation === 'sandbox' ? "'self'" : e.GAMES_PUBLIC_ORIGIN, 'https://www.google.com', 'https://maps.google.com'],
          manifestSrc: ["'self'"],
          workerSrc: ["'self'"],
          mediaSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: e.APP_ORIGIN.startsWith('https://') ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      e.gameIsolation === 'sandbox'
        ? 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(self)'
        : `camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(self "${e.GAMES_PUBLIC_ORIGIN}")`,
    );
    next();
  });
  app.use(cookieParser());

  app.use('/api', generalLimiter, apiRouter());
  app.use('/api', notFoundHandler);

  // Uploaded images (thumbnails, menu & brand photos). File names are random and immutable.
  app.get('/media/{*rest}', async (req, res) => {
    const rest = (req.params as unknown as { rest?: string[] }).rest ?? [];
    const rel = rest.join('/');
    const file = rel ? await blobStore().getMedia(rel) : null;
    if (!file) {
      res.status(404).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    await sendStoredFile(req, res, file, rel, 'public, max-age=31536000, immutable');
  });

  // Production: serve the built client with SPA fallback.
  if (e.CLIENT_DIST_PATH && fs.existsSync(path.join(e.CLIENT_DIST_PATH, 'index.html'))) {
    const dist = e.CLIENT_DIST_PATH;
    app.use(
      express.static(dist, {
        index: false,
        // "/" is rendered by renderIndexHtml (adds the LCP image preload).
        setHeaders: (res, file) => {
          if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          else if (file.endsWith('sw.js') || file.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    app.get('/{*path}', async (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(await renderIndexHtml(dist, req.path));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
