import fsp from 'node:fs/promises';
import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { Challenge, ChallengeProgress } from '../models/Challenge.js';
import { Game } from '../models/Game.js';
import { GamePackage } from '../models/GamePackage.js';
import { GameSession } from '../models/GameSession.js';
import { Score } from '../models/Score.js';
import { HttpError, badRequest, conflict, notFound } from '../middleware/errors.js';
import { audit } from '../services/audit.js';
import { signPreview } from '../services/crypto.js';
import { deleteImage, storeImage } from '../services/imageService.js';
import { hasServerValidator } from '../services/scoreValidation.js';
import { encodePath, newStagingDir, removeDir } from '../services/storage.js';
import { blobStore } from '../services/blobStore.js';
import { extractGameArchive, ZipValidationError } from '../services/zipService.js';
import { GameInput, GameUpdate, objectId, PackageUpdate, PublishInput } from '../validators/schemas.js';
import { invalidateGameHostCache } from '../gamesApp.js';

function adminGame(g: InstanceType<typeof Game> | Record<string, any>) {
  const o = 'toObject' in g ? g.toObject() : g;
  return { ...o, id: String(o._id), activePackage: o.activePackage ? String(o.activePackage) : null };
}

function adminPackage(p: Record<string, any>) {
  const o = 'toObject' in p ? p.toObject() : p;
  return { ...o, id: String(o._id), game: String(o.game) };
}

async function findGame(req: Request) {
  const game = await Game.findById(objectId.parse(req.params.id));
  if (!game) throw notFound('Game not found');
  return game;
}

function assertScoreMode(slug: string, scoreMode?: string) {
  if (scoreMode === 'server' && !hasServerValidator(slug)) {
    throw badRequest(
      'Server-verified scoring needs a server-side validator registered for this game. Use "casual" scoring instead.',
    );
  }
}

export async function listGames(_req: Request, res: Response) {
  const games = await Game.find().sort({ sortOrder: 1, createdAt: -1 }).lean();
  const counts = await GamePackage.aggregate<{ _id: unknown; n: number }>([{ $group: { _id: '$game', n: { $sum: 1 } } }]);
  const byGame = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ games: games.map((g) => ({ ...adminGame(g), packageCount: byGame.get(String(g._id)) ?? 0 })) });
}

export async function getGame(req: Request, res: Response) {
  const game = await findGame(req);
  const packages = await GamePackage.find({ game: game._id }).sort({ version: -1 }).lean();
  res.json({ game: adminGame(game), packages: packages.map(adminPackage), hasServerValidator: hasServerValidator(game.slug) });
}

export async function createGame(req: Request, res: Response) {
  const input = GameInput.parse(req.body);
  assertScoreMode(input.slug, input.scoreMode);
  if (await Game.exists({ slug: input.slug })) throw conflict('Another game already uses that slug.');
  const game = await Game.create({ ...input, published: false });
  await audit(req, 'game.create', { type: 'game', id: game._id }, { slug: game.slug });
  res.status(201).json({ game: adminGame(game) });
}

export async function updateGame(req: Request, res: Response) {
  const game = await findGame(req);
  const parsed = GameUpdate.parse(req.body);
  // Zod applies defaults inside .partial(); only change the fields the client actually sent.
  const sent = new Set(Object.keys(req.body ?? {}));
  const input = Object.fromEntries(Object.entries(parsed).filter(([k]) => sent.has(k))) as typeof parsed;
  if (input.slug && input.slug !== game.slug && (await Game.exists({ slug: input.slug }))) {
    throw conflict('Another game already uses that slug.');
  }
  assertScoreMode(input.slug ?? game.slug, input.scoreMode ?? game.scoreMode);
  game.set(input);
  await game.save();
  invalidateGameHostCache();
  await audit(req, 'game.update', { type: 'game', id: game._id }, { fields: Object.keys(input) });
  res.json({ game: adminGame(game) });
}

export async function setPublished(req: Request, res: Response) {
  const game = await findGame(req);
  const { published } = PublishInput.parse(req.body);
  if (published) {
    const pkg = game.activePackage ? await GamePackage.findById(game.activePackage) : null;
    if (!pkg || pkg.status !== 'active' || !pkg.entryFile) {
      throw badRequest('Upload a game package and activate a version with an entry file before publishing.');
    }
    if (!game.thumbnail) throw badRequest('Add a thumbnail before publishing.');
  }
  game.published = published;
  if (published && !game.publishedAt) game.publishedAt = new Date();
  await game.save();
  invalidateGameHostCache();
  await audit(req, published ? 'game.publish' : 'game.unpublish', { type: 'game', id: game._id });
  res.json({ game: adminGame(game) });
}

export async function deleteGame(req: Request, res: Response) {
  const game = await findGame(req);
  if (game.published) throw badRequest('Unpublish the game before deleting it.');
  await Promise.all([
    Score.deleteMany({ game: game._id }),
    GameSession.deleteMany({ game: game._id }),
    GamePackage.deleteMany({ game: game._id }),
  ]);
  const challenges = await Challenge.find({ game: game._id }, '_id').lean();
  await ChallengeProgress.deleteMany({ challenge: { $in: challenges.map((c) => c._id) } });
  await Challenge.deleteMany({ game: game._id });
  await deleteImage(game.thumbnail);
  await blobStore().removeGame(String(game._id));
  await game.deleteOne();
  invalidateGameHostCache();
  await audit(req, 'game.delete', { type: 'game', id: game._id }, { slug: game.slug });
  res.json({ deleted: true });
}

export async function uploadThumbnail(req: Request, res: Response) {
  const game = await findGame(req);
  if (!req.file) throw badRequest('Choose an image to upload.');
  const image = await storeImage(req.file.buffer, { folder: 'games', aspect: [4, 3], widths: [240, 480, 800], alt: game.name });
  const old = game.thumbnail;
  game.thumbnail = image;
  await game.save();
  await deleteImage(old);
  invalidateGameHostCache();
  await audit(req, 'game.thumbnail', { type: 'game', id: game._id });
  res.json({ game: adminGame(game) });
}

/** Accepts a ZIP package, validates & extracts it to isolated storage as a new version. */
export async function uploadPackage(req: Request, res: Response) {
  const game = await findGame(req);
  if (!req.file) throw badRequest('Choose a .zip game package to upload.');
  const archivePath = req.file.path;
  const e = env();
  const staging = await newStagingDir('pkg');
  try {
    const result = await extractGameArchive(archivePath, staging, {
      maxExtractedBytes: e.MAX_GAME_EXTRACTED_MB * 1024 * 1024,
      maxFileCount: e.MAX_GAME_FILE_COUNT,
    });
    const last = await GamePackage.findOne({ game: game._id }).sort({ version: -1 }).lean();
    const pkg = new GamePackage({
      game: game._id,
      version: (last?.version ?? 0) + 1,
      label: String(req.body?.label ?? '').slice(0, 60),
      notes: String(req.body?.notes ?? '').slice(0, 500),
      status: 'ready',
      entryFile: result.suggestedEntry,
      htmlFiles: result.htmlFiles,
      fileCount: result.fileCount,
      extractedBytes: result.extractedBytes,
      archiveBytes: req.file.size,
      sha256: result.sha256,
      uploadedBy: req.admin?._id ?? null,
    });
    await blobStore().putPackage(String(game._id), String(pkg._id), staging, result.files);
    await pkg.save();
    await audit(req, 'game.package_upload', { type: 'game', id: game._id }, { version: pkg.version, files: pkg.fileCount });
    res.status(201).json({ package: adminPackage(pkg) });
  } catch (err) {
    await removeDir(staging);
    if (err instanceof ZipValidationError) throw new HttpError(422, 'invalid_package', err.message);
    throw err;
  } finally {
    await fsp.rm(archivePath, { force: true }).catch(() => {});
  }
}

async function findPackage(req: Request, gameId: Types.ObjectId) {
  const pkg = await GamePackage.findOne({ _id: objectId.parse(req.params.pkgId), game: gameId });
  if (!pkg) throw notFound('Package not found');
  return pkg;
}

export async function updatePackage(req: Request, res: Response) {
  const game = await findGame(req);
  const pkg = await findPackage(req, game._id);
  const input = PackageUpdate.parse(req.body);
  if (input.entryFile !== undefined) {
    if (!pkg.htmlFiles.includes(input.entryFile)) throw badRequest('The entry file must be one of the HTML files in the package.');
    pkg.entryFile = input.entryFile;
  }
  if (input.label !== undefined) pkg.label = input.label;
  if (input.notes !== undefined) pkg.notes = input.notes;
  await pkg.save();
  invalidateGameHostCache();
  await audit(req, 'game.package_update', { type: 'package', id: pkg._id }, input);
  res.json({ package: adminPackage(pkg) });
}

export async function activatePackage(req: Request, res: Response) {
  const game = await findGame(req);
  const pkg = await findPackage(req, game._id);
  if (!pkg.entryFile) throw badRequest('Choose an HTML entry file first.');
  await GamePackage.updateMany({ game: game._id, status: 'active' }, { $set: { status: 'retired' } });
  pkg.status = 'active';
  await pkg.save();
  game.activePackage = pkg._id;
  await game.save();
  invalidateGameHostCache();
  await audit(req, 'game.package_activate', { type: 'game', id: game._id }, { version: pkg.version });
  res.json({ game: adminGame(game), package: adminPackage(pkg) });
}

export async function deletePackage(req: Request, res: Response) {
  const game = await findGame(req);
  const pkg = await findPackage(req, game._id);
  if (pkg.status === 'active') throw badRequest('Activate another version before deleting the live version.');
  const inUse = await GameSession.exists({ package: pkg._id });
  if (inUse) {
    // Keep session history consistent: retire instead of hard-deleting metadata, but free the files.
    pkg.status = 'retired';
    await pkg.save();
  }
  await blobStore().removePackage(String(game._id), String(pkg._id));
  if (!inUse) await pkg.deleteOne();
  invalidateGameHostCache();
  await audit(req, 'game.package_delete', { type: 'package', id: pkg._id }, { version: pkg.version });
  res.json({ deleted: true });
}

/** Short-lived signed preview URL on the isolated game origin (works for unpublished versions). */
export async function previewPackage(req: Request, res: Response) {
  const game = await findGame(req);
  const pkg = await findPackage(req, game._id);
  const entry = typeof req.query.entry === 'string' && pkg.htmlFiles.includes(req.query.entry) ? req.query.entry : pkg.entryFile;
  if (!entry) throw badRequest('This package has no entry file.');
  const expiresAt = Date.now() + 30 * 60 * 1000;
  const sig = signPreview(String(game._id), String(pkg._id), expiresAt);
  res.json({
    url: `${env().GAMES_PUBLIC_ORIGIN}/p/${expiresAt}/${sig}/${game._id}/${pkg._id}/${encodePath(entry)}`,
    expiresAt,
    gamesOrigin: env().GAMES_PUBLIC_ORIGIN,
  });
}
