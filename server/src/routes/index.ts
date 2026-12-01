import express, { Router } from 'express';
import * as pub from '../controllers/publicController.js';
import * as guest from '../controllers/guestController.js';
import * as sessions from '../controllers/sessionController.js';
import * as adminAuth from '../controllers/adminAuthController.js';
import * as adminGames from '../controllers/adminGamesController.js';
import * as manage from '../controllers/adminManageController.js';
import * as content from '../controllers/adminContentController.js';
import * as play from '../controllers/playController.js';
import { loadAdmin, loadGuest, requireAdmin, requireGuest } from '../middleware/auth.js';
import {
  archiveUpload,
  guestCreateLimiter,
  imageUpload,
  loginLimiter,
  sameOriginOnly,
  scoreLimiter,
} from '../middleware/security.js';

export function apiRouter() {
  const api = Router();
  api.use(express.json({ limit: '100kb' }));
  api.use(sameOriginOnly);

  api.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ---------------- Public ----------------
  const pubR = Router();
  pubR.use(loadGuest);
  pubR.get('/config', pub.getConfig);
  pubR.get('/home', pub.getHome);
  pubR.get('/games', pub.listGames);
  pubR.get('/games/:slug', pub.getGame);
  pubR.get('/leaderboard/:slug', pub.getGameLeaderboard);
  pubR.get('/challenges', pub.listChallenges);
  pubR.get('/content/site', pub.getSite);
  pubR.get('/menu', pub.getMenu);

  // ---------------- Guest player (no login) ----------------
  pubR.get('/guest/me', guest.getMe);
  pubR.post('/guest', guestCreateLimiter, guest.createGuest);
  pubR.patch('/guest/me', requireGuest, guest.updateMe);
  pubR.delete('/guest/me', requireGuest, guest.deleteMe);
  pubR.get('/guest/me/profile', requireGuest, guest.getProfile);

  // ---------------- Café-only play ----------------
  pubR.get('/play/access', play.getAccess);
  pubR.post('/play/pass', loginLimiter, play.redeemPass);
  pubR.get('/play/launch/:slug', play.launch);
  pubR.post('/counter/heartbeat', play.counterHeartbeat);

  // ---------------- Game sessions ----------------
  pubR.post('/sessions', requireGuest, sessions.startSession);
  pubR.post('/sessions/:id/score', scoreLimiter, requireGuest, sessions.submitScore);
  pubR.post('/sessions/:id/complete', requireGuest, sessions.completeSession);
  pubR.post('/sessions/:id/error', scoreLimiter, requireGuest, sessions.reportError);
  pubR.post('/sessions/:id/end', requireGuest, sessions.endSession);

  api.use(pubR);

  // ---------------- Admin ----------------
  const admin = Router();
  admin.use(loadAdmin);
  admin.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  admin.get('/status', adminAuth.status);
  admin.post('/bootstrap', loginLimiter, adminAuth.bootstrap);
  admin.post('/login', loginLimiter, adminAuth.login);
  admin.post('/logout', adminAuth.logout);

  admin.use(requireAdmin);
  admin.get('/me', adminAuth.me);
  admin.post('/me/password', loginLimiter, adminAuth.changePassword);

  admin.get('/games', adminGames.listGames);
  admin.post('/games', adminGames.createGame);
  admin.get('/games/:id', adminGames.getGame);
  admin.patch('/games/:id', adminGames.updateGame);
  admin.delete('/games/:id', adminGames.deleteGame);
  admin.post('/games/:id/publish', adminGames.setPublished);
  admin.post('/games/:id/thumbnail', imageUpload(), adminGames.uploadThumbnail);
  admin.post('/games/:id/packages', archiveUpload(), adminGames.uploadPackage);
  admin.patch('/games/:id/packages/:pkgId', adminGames.updatePackage);
  admin.post('/games/:id/packages/:pkgId/activate', adminGames.activatePackage);
  admin.delete('/games/:id/packages/:pkgId', adminGames.deletePackage);
  admin.get('/games/:id/packages/:pkgId/preview', adminGames.previewPackage);

  admin.get('/players', manage.listPlayers);
  admin.patch('/players/:id', manage.moderatePlayer);
  admin.delete('/players/:id', manage.deletePlayer);
  admin.get('/scores', manage.listScores);
  admin.patch('/scores/:id', manage.moderateScore);
  admin.delete('/scores/:id', manage.deleteScore);

  admin.get('/challenges', manage.listChallenges);
  admin.post('/challenges', manage.createChallenge);
  admin.put('/challenges/:id', manage.updateChallenge);
  admin.delete('/challenges/:id', manage.deleteChallenge);

  admin.get('/play', play.getPlayAdmin);
  admin.put('/play', play.updatePlay);
  admin.post('/play/networks/trust-current', play.trustCurrentNetwork);
  admin.delete('/play/networks/:id', play.removeNetwork);
  admin.post('/play/counter-key', play.createCounterKey);

  admin.get('/analytics', manage.analytics);
  admin.get('/audit', manage.auditLog);

  admin.get('/content/site', content.getSite);
  admin.put('/content/site', content.updateSite);
  admin.post('/content/about-images', imageUpload(), content.uploadAboutImage);
  admin.delete('/content/about-images/:index', content.deleteAboutImage);
  admin.post('/content/banners', content.createBanner);
  admin.put('/content/banners/:id', content.updateBanner);
  admin.post('/content/banners/:id/image', imageUpload(), content.uploadBannerImage);
  admin.delete('/content/banners/:id', content.deleteBanner);

  admin.get('/menu', content.getMenuAdmin);
  admin.post('/menu/categories', content.createCategory);
  admin.put('/menu/categories/:id', content.updateCategory);
  admin.delete('/menu/categories/:id', content.deleteCategory);
  admin.post('/menu/items', content.createItem);
  admin.post('/menu/items/reorder', content.reorderItems);
  admin.put('/menu/items/:id', content.updateItem);
  admin.post('/menu/items/:id/image', imageUpload(), content.uploadItemImage);
  admin.delete('/menu/items/:id', content.deleteItem);

  api.use('/admin', admin);
  return api;
}
