import { z } from 'zod';
import { audit } from '../auth.js';
import { newId, signPreview } from '../crypto.js';
import { adminGameJson, adminPackageJson, all, columnValue, GAME_COLUMNS, one, parseJson, run, stmt, toGame, toPackage, type Game } from '../db.js';
import { invalidateGameHostCache } from '../gameHost.js';
import { badRequest, conflict, HttpError, notFound, readJson, send, type Ctx } from '../http.js';
import { deleteImage, storeImage } from '../images.js';
import { checkFile, checkManifest, contentTypeOf, PackageError } from '../packageRules.js';
import { hasServerValidator } from '../scoreValidation.js';
import { encodePath } from '../serializers.js';
import { deletePrefix, gamePrefix, listPrefix, requireBucket } from '../storage.js';
import { GameInput, GameUpdate, objectId, PackageUpdate, PublishInput } from '../validators.js';

/** An upload that was started but never finished is cleared away after this long. */
const STALE_UPLOAD_MS = 6 * 60 * 60 * 1000;

async function loadGame(ctx: Ctx): Promise<Game> {
  const row = await one(ctx.db, 'SELECT * FROM games WHERE id = ?', objectId.parse(ctx.params.id));
  if (!row) throw notFound('Game not found');
  return toGame(row);
}

async function loadPackage(ctx: Ctx, gameId: string) {
  const row = await one(ctx.db, 'SELECT * FROM game_packages WHERE id = ? AND game_id = ?', objectId.parse(ctx.params.pkgId), gameId);
  if (!row) throw notFound('Package not found');
  return { pkg: toPackage(row), manifest: row.manifest as string | null };
}

function assertScoreMode(slug: string, scoreMode?: string) {
  if (scoreMode === 'server' && !hasServerValidator(slug)) {
    throw badRequest('Server-verified scoring needs a server-side validator registered for this game. Use "casual" scoring instead.');
  }
}

async function slugTaken(ctx: Ctx, slug: string, exceptId?: string) {
  return !!(await one(ctx.db, 'SELECT id FROM games WHERE slug = ? AND id != ?', slug, exceptId ?? ''));
}

const limits = (ctx: Ctx) => ({
  maxExtractedBytes: ctx.cfg.maxExtractedBytes,
  maxFileCount: ctx.cfg.maxFileCount,
  maxFileBytes: ctx.cfg.maxFileBytes,
});

/** Removes uploads that were started but never finished (closed tab, lost connection). */
async function clearStaleUploads(ctx: Ctx, gameId: string) {
  const stale = await all<{ id: string }>(
    ctx.db,
    "SELECT id FROM game_packages WHERE game_id = ? AND status = 'uploading' AND updated_at < ?",
    gameId,
    Date.now() - STALE_UPLOAD_MS,
  );
  for (const p of stale) {
    if (ctx.bucket) await deletePrefix(ctx.bucket, gamePrefix(gameId, p.id));
    await run(ctx.db, 'DELETE FROM game_packages WHERE id = ?', p.id);
  }
}

// ---------------------------------------------------------------------------
// Games
// ---------------------------------------------------------------------------

export async function listGames(ctx: Ctx) {
  const rows = await all(ctx.db, 'SELECT * FROM games ORDER BY sort_order ASC, created_at DESC');
  const counts = await all<{ game_id: string; n: number }>(
    ctx.db,
    "SELECT game_id, COUNT(*) AS n FROM game_packages WHERE status != 'uploading' GROUP BY game_id",
  );
  const byGame = new Map(counts.map((c) => [c.game_id, Number(c.n)]));
  return send(ctx, { games: rows.map((r) => ({ ...adminGameJson(toGame(r)), packageCount: byGame.get(String(r.id)) ?? 0 })) });
}

export async function getGame(ctx: Ctx) {
  const game = await loadGame(ctx);
  const packages = await all(ctx.db, "SELECT * FROM game_packages WHERE game_id = ? AND status != 'uploading' ORDER BY version DESC", game.id);
  return send(ctx, {
    game: adminGameJson(game),
    packages: packages.map((p) => adminPackageJson(toPackage(p))),
    hasServerValidator: hasServerValidator(game.slug),
  });
}

export async function createGame(ctx: Ctx) {
  const input = GameInput.parse(await ctx.body());
  assertScoreMode(input.slug, input.scoreMode);
  if (await slugTaken(ctx, input.slug)) throw conflict('Another game already uses that slug.');
  const id = newId();
  const now = Date.now();
  const cols = ['id', 'published', 'created_at', 'updated_at'];
  const vals: unknown[] = [id, 0, now, now];
  for (const [field, spec] of Object.entries(GAME_COLUMNS)) {
    const value = (input as Record<string, unknown>)[field];
    if (value === undefined) continue;
    cols.push(spec.column);
    vals.push(columnValue(spec, value));
  }
  await run(ctx.db, `INSERT INTO games (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...vals);
  await audit(ctx, 'game.create', { type: 'game', id }, { slug: input.slug });
  const game = toGame((await one(ctx.db, 'SELECT * FROM games WHERE id = ?', id))!);
  return send(ctx, { game: adminGameJson(game) }, 201);
}

export async function updateGame(ctx: Ctx) {
  const game = await loadGame(ctx);
  const body = ((await ctx.body()) ?? {}) as Record<string, unknown>;
  const parsed = GameUpdate.parse(body);
  // Zod fills defaults inside .partial(); only change the fields the form actually sent.
  const sent = new Set(Object.keys(body));
  const input = Object.fromEntries(Object.entries(parsed).filter(([k]) => sent.has(k))) as typeof parsed;
  if (input.slug && input.slug !== game.slug && (await slugTaken(ctx, input.slug, game.id))) {
    throw conflict('Another game already uses that slug.');
  }
  assertScoreMode(input.slug ?? game.slug, input.scoreMode ?? game.scoreMode);
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [field, value] of Object.entries(input)) {
    const spec = GAME_COLUMNS[field];
    if (!spec || value === undefined) continue;
    sets.push(`${spec.column} = ?`);
    vals.push(columnValue(spec, value));
  }
  if (sets.length) {
    await run(ctx.db, `UPDATE games SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...vals, Date.now(), game.id);
  }
  invalidateGameHostCache();
  await audit(ctx, 'game.update', { type: 'game', id: game.id }, { fields: Object.keys(input) });
  return send(ctx, { game: adminGameJson(toGame((await one(ctx.db, 'SELECT * FROM games WHERE id = ?', game.id))!)) });
}

export async function setPublished(ctx: Ctx) {
  const game = await loadGame(ctx);
  const { published } = PublishInput.parse(await ctx.body());
  if (published) {
    const pkg = game.activePackage
      ? await one<{ status: string; entry_file: string | null }>(ctx.db, 'SELECT status, entry_file FROM game_packages WHERE id = ?', game.activePackage)
      : null;
    if (!pkg || pkg.status !== 'active' || !pkg.entry_file) {
      throw badRequest('Upload a game package and activate a version with an entry file before publishing.');
    }
    if (!game.thumbnail) throw badRequest('Add a thumbnail before publishing.');
  }
  const now = Date.now();
  await run(
    ctx.db,
    'UPDATE games SET published = ?, published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?',
    published ? 1 : 0,
    published ? now : null,
    now,
    game.id,
  );
  invalidateGameHostCache();
  await audit(ctx, published ? 'game.publish' : 'game.unpublish', { type: 'game', id: game.id });
  return send(ctx, { game: adminGameJson(toGame((await one(ctx.db, 'SELECT * FROM games WHERE id = ?', game.id))!)) });
}

export async function deleteGame(ctx: Ctx) {
  const game = await loadGame(ctx);
  if (game.published) throw badRequest('Unpublish the game before deleting it.');
  if (ctx.bucket) await deletePrefix(ctx.bucket, gamePrefix(game.id));
  await deleteImage(ctx, game.thumbnail);
  await ctx.db.batch([
    stmt(ctx.db, 'DELETE FROM scores WHERE game_id = ?', game.id),
    stmt(ctx.db, 'DELETE FROM game_sessions WHERE game_id = ?', game.id),
    stmt(ctx.db, 'DELETE FROM game_packages WHERE game_id = ?', game.id),
    stmt(ctx.db, 'DELETE FROM challenge_progress WHERE challenge_id IN (SELECT id FROM challenges WHERE game_id = ?)', game.id),
    stmt(ctx.db, 'DELETE FROM challenges WHERE game_id = ?', game.id),
    stmt(ctx.db, 'DELETE FROM games WHERE id = ?', game.id),
  ]);
  invalidateGameHostCache();
  await audit(ctx, 'game.delete', { type: 'game', id: game.id }, { slug: game.slug });
  return send(ctx, { deleted: true });
}

export async function uploadThumbnail(ctx: Ctx) {
  const game = await loadGame(ctx);
  const image = await storeImage(ctx, 'games', game.name);
  await run(ctx.db, 'UPDATE games SET thumbnail = ?, updated_at = ? WHERE id = ?', JSON.stringify(image), Date.now(), game.id);
  await deleteImage(ctx, game.thumbnail);
  invalidateGameHostCache();
  await audit(ctx, 'game.thumbnail', { type: 'game', id: game.id });
  return send(ctx, { game: adminGameJson({ ...game, thumbnail: image }) });
}

// ---------------------------------------------------------------------------
// Game packages (versions)
//
// The admin page opens the .zip in the browser and uploads it in three steps:
//   1. POST   …/packages                     the file list (checked here: types, paths, sizes)
//   2. PUT    …/packages/:pkgId/files/<path>  each file, streamed straight into R2
//   3. POST   …/packages/:pkgId/finish        checks every file arrived; the version is then ready
// ---------------------------------------------------------------------------

const MANIFEST_LIMIT = 1024 * 1024;

const PackageStart = z.object({
  label: z.string().trim().max(60).default(''),
  notes: z.string().trim().max(500).default(''),
  archiveBytes: z.number().int().min(0).default(0),
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .or(z.literal(''))
    .default(''),
  files: z.array(z.object({ path: z.string().min(1).max(500), size: z.number().int().min(0) })).max(20_000),
});

export async function startPackage(ctx: Ctx) {
  const game = await loadGame(ctx);
  requireBucket(ctx);
  const input = PackageStart.parse(await readJson(ctx.req, MANIFEST_LIMIT));
  let checked;
  try {
    checked = checkManifest(input.files, limits(ctx));
  } catch (err) {
    if (err instanceof PackageError) throw new HttpError(422, 'invalid_package', err.message);
    throw err;
  }
  await clearStaleUploads(ctx, game.id);

  const last = await one<{ v: number | null }>(ctx.db, 'SELECT MAX(version) AS v FROM game_packages WHERE game_id = ?', game.id);
  const id = newId();
  const now = Date.now();
  const manifest = Object.fromEntries(checked.files.map((f) => [f.path, f.size]));
  await run(
    ctx.db,
    `INSERT INTO game_packages (id, game_id, version, label, notes, status, entry_file, html_files, file_count, extracted_bytes,
       archive_bytes, sha256, uploaded_by, manifest, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'uploading', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    game.id,
    (last?.v ?? 0) + 1,
    input.label,
    input.notes,
    checked.suggestedEntry,
    JSON.stringify(checked.htmlFiles),
    checked.fileCount,
    checked.extractedBytes,
    input.archiveBytes,
    input.sha256.toLowerCase(),
    ctx.admin?.id ?? null,
    JSON.stringify(manifest),
    now,
    now,
  );
  const pkg = toPackage((await one(ctx.db, 'SELECT * FROM game_packages WHERE id = ?', id))!);
  return send(ctx, { package: adminPackageJson(pkg), uploadPath: `/api/admin/games/${game.id}/packages/${id}/files/` }, 201);
}

export async function putPackageFile(ctx: Ctx) {
  const bucket = requireBucket(ctx);
  const gameId = objectId.parse(ctx.params.id);
  const { pkg, manifest } = await loadPackage(ctx, gameId);
  if (pkg.status !== 'uploading' || !manifest) throw new HttpError(409, 'upload_closed', 'This upload has already finished. Start a new upload.');

  let rel: string;
  try {
    rel = checkFile(ctx.params.path ?? '', 0, limits(ctx));
  } catch (err) {
    if (err instanceof PackageError) throw new HttpError(422, 'invalid_package', err.message);
    throw err;
  }
  const expected = parseJson<Record<string, number>>(manifest, {})[rel];
  if (expected === undefined) throw badRequest(`${rel} is not part of this upload.`);
  const length = Number(ctx.req.headers.get('content-length') ?? NaN);
  if (length !== expected) throw badRequest(`${rel}: expected ${expected} bytes.`);

  const key = gamePrefix(gameId, pkg.id) + rel;
  const body = expected === 0 || !ctx.req.body ? new Uint8Array(0) : ctx.req.body;
  const stored = await bucket.put(key, body, { httpMetadata: { contentType: contentTypeOf(rel) } });
  if (!stored || stored.size !== expected) {
    await bucket.delete(key).catch(() => {});
    throw badRequest(`${rel} did not upload completely. Please try again.`);
  }
  return send(ctx, { ok: true });
}

export async function finishPackage(ctx: Ctx) {
  const bucket = requireBucket(ctx);
  const game = await loadGame(ctx);
  const { pkg, manifest } = await loadPackage(ctx, game.id);
  if (pkg.status !== 'uploading' || !manifest) throw new HttpError(409, 'upload_closed', 'This upload has already finished.');
  const want = parseJson<Record<string, number>>(manifest, {});
  const have = await listPrefix(bucket, gamePrefix(game.id, pkg.id));
  const missing = Object.entries(want).filter(([path, size]) => have.get(path) !== size);
  if (missing.length) {
    throw new HttpError(422, 'upload_incomplete', `${missing.length} file(s) did not upload, for example ${missing[0]![0]}. Please upload again.`, {
      missing: missing.slice(0, 20).map(([p]) => p),
    });
  }
  const extras = [...have.keys()].filter((p) => !(p in want));
  if (extras.length) await bucket.delete(extras.map((p) => gamePrefix(game.id, pkg.id) + p));

  await run(ctx.db, "UPDATE game_packages SET status = 'ready', manifest = NULL, updated_at = ? WHERE id = ?", Date.now(), pkg.id);
  await audit(ctx, 'game.package_upload', { type: 'game', id: game.id }, { version: pkg.version, files: pkg.fileCount });
  const fresh = toPackage((await one(ctx.db, 'SELECT * FROM game_packages WHERE id = ?', pkg.id))!);
  return send(ctx, { package: adminPackageJson(fresh) });
}

export async function updatePackage(ctx: Ctx) {
  const game = await loadGame(ctx);
  const { pkg } = await loadPackage(ctx, game.id);
  if (pkg.status === 'uploading') throw notFound('Package not found');
  const input = PackageUpdate.parse(await ctx.body());
  if (input.entryFile !== undefined && !pkg.htmlFiles.includes(input.entryFile)) {
    throw badRequest('The entry file must be one of the HTML files in the package.');
  }
  await run(
    ctx.db,
    'UPDATE game_packages SET entry_file = ?, label = ?, notes = ?, updated_at = ? WHERE id = ?',
    input.entryFile ?? pkg.entryFile,
    input.label ?? pkg.label,
    input.notes ?? pkg.notes,
    Date.now(),
    pkg.id,
  );
  invalidateGameHostCache();
  await audit(ctx, 'game.package_update', { type: 'package', id: pkg.id }, input);
  const fresh = toPackage((await one(ctx.db, 'SELECT * FROM game_packages WHERE id = ?', pkg.id))!);
  return send(ctx, { package: adminPackageJson(fresh) });
}

export async function activatePackage(ctx: Ctx) {
  const game = await loadGame(ctx);
  const { pkg } = await loadPackage(ctx, game.id);
  if (pkg.status === 'uploading') throw badRequest('This version has not finished uploading.');
  if (!pkg.entryFile) throw badRequest('Choose an HTML entry file first.');
  const now = Date.now();
  await ctx.db.batch([
    stmt(ctx.db, "UPDATE game_packages SET status = 'retired', updated_at = ? WHERE game_id = ? AND status = 'active'", now, game.id),
    stmt(ctx.db, "UPDATE game_packages SET status = 'active', updated_at = ? WHERE id = ?", now, pkg.id),
    stmt(ctx.db, 'UPDATE games SET active_package = ?, updated_at = ? WHERE id = ?', pkg.id, now, game.id),
  ]);
  invalidateGameHostCache();
  await audit(ctx, 'game.package_activate', { type: 'game', id: game.id }, { version: pkg.version });
  const g = toGame((await one(ctx.db, 'SELECT * FROM games WHERE id = ?', game.id))!);
  const p = toPackage((await one(ctx.db, 'SELECT * FROM game_packages WHERE id = ?', pkg.id))!);
  return send(ctx, { game: adminGameJson(g), package: adminPackageJson(p) });
}

export async function deletePackage(ctx: Ctx) {
  const game = await loadGame(ctx);
  const { pkg } = await loadPackage(ctx, game.id);
  if (pkg.status === 'active') throw badRequest('Activate another version before deleting the live version.');
  const inUse = !!(await one(ctx.db, 'SELECT id FROM game_sessions WHERE package_id = ? LIMIT 1', pkg.id));
  if (ctx.bucket) await deletePrefix(ctx.bucket, gamePrefix(game.id, pkg.id));
  if (inUse) {
    // Keep play history consistent: retire the version but free its files.
    await run(ctx.db, "UPDATE game_packages SET status = 'retired', manifest = NULL, updated_at = ? WHERE id = ?", Date.now(), pkg.id);
  } else {
    await run(ctx.db, 'DELETE FROM game_packages WHERE id = ?', pkg.id);
  }
  invalidateGameHostCache();
  if (pkg.status !== 'uploading') await audit(ctx, 'game.package_delete', { type: 'package', id: pkg.id }, { version: pkg.version });
  return send(ctx, { deleted: true });
}

/** Short-lived signed preview link (works for unpublished versions). */
export async function previewPackage(ctx: Ctx) {
  const game = await loadGame(ctx);
  const { pkg } = await loadPackage(ctx, game.id);
  if (pkg.status === 'uploading') throw badRequest('This version has not finished uploading.');
  const q = ctx.query.get('entry');
  const entry = q && pkg.htmlFiles.includes(q) ? q : pkg.entryFile;
  if (!entry) throw badRequest('This package has no entry file.');
  const expiresAt = Date.now() + 30 * 60 * 1000;
  const sig = await signPreview(ctx.cfg.secret, game.id, pkg.id, expiresAt);
  const origin = ctx.url.origin;
  return send(ctx, { url: `${origin}/p/${expiresAt}/${sig}/${game.id}/${pkg.id}/${encodePath(entry)}`, expiresAt, gamesOrigin: origin });
}
