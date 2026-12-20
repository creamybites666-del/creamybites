import { recordChallengeEvent } from '../challenges.js';
import { newId, randomToken, safeEqual, sha256 } from '../crypto.js';
import { iso, one, run, toGame } from '../db.js';
import { HttpError, badRequest, notFound, send, type Ctx } from '../http.js';
import { getPersonalBest, getPersonalBests, getPlayerRank, isBetter } from '../leaderboard.js';
import { checkAccess } from '../playAccess.js';
import { checkCasualScore, getServerValidator } from '../scoreValidation.js';
import { objectId, SessionComplete, SessionError, SessionNonce, SessionScore, SessionStart } from '../validators.js';
import { CAFE_ONLY_MESSAGE } from './play.js';
import { findGame, PUBLISHED } from './public.js';

const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

interface SessionRow {
  id: string;
  guest_id: string;
  game_id: string;
  package_id: string;
  nonce_hash: string;
  status: string;
  started_at: number;
  expires_at: number;
  score_submissions: number;
  last_score_at: number | null;
  best_score: number | null;
  completed: number;
  error_count: number;
}

/** Starts a play session for the current guest. The nonce is returned once and stored hashed. */
export async function startSession(ctx: Ctx) {
  const { slug } = SessionStart.parse(await ctx.body());
  const access = await checkAccess(ctx);
  if (!access.allowed) throw new HttpError(403, 'cafe_only', CAFE_ONLY_MESSAGE, access);
  const game = await findGame(ctx.db, `slug = ? AND ${PUBLISHED}`, slug.toLowerCase());
  if (!game) throw notFound('Game not found');
  const pkg = await one<{ id: string }>(ctx.db, "SELECT id FROM game_packages WHERE id = ? AND status = 'active'", game.activePackage);
  if (!pkg) throw notFound('Game not available');

  const guestId = ctx.guest!.id;
  const nonce = randomToken(24);
  const now = Date.now();
  const id = newId();
  const expiresAt = now + SESSION_TTL_MS;
  await ctx.db.batch([
    ctx.db
      .prepare(
        `INSERT INTO game_sessions (id, guest_id, game_id, package_id, nonce_hash, status, started_at, last_activity_at, expires_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      )
      .bind(id, guestId, game.id, pkg.id, await sha256(nonce), now, now, expiresAt),
    ctx.db.prepare('UPDATE games SET play_count = play_count + 1 WHERE id = ?').bind(game.id),
  ]);
  await recordChallengeEvent(ctx.db, { type: 'session_started', guest: guestId, game: game.id });

  const personalBests = game.scoreMode !== 'none' ? await getPersonalBests(ctx.db, game, guestId) : [];
  const personalBest = personalBests[0] ? { score: personalBests[0].score, achievedAt: personalBests[0].achievedAt } : null;
  return send(
    ctx,
    { sessionId: id, nonce, gameId: game.id, scoreMode: game.scoreMode, expiresAt: iso(expiresAt), personalBest, personalBests },
    201,
  );
}

async function loadSession(ctx: Ctx, nonce: string) {
  const id = objectId.parse(ctx.params.id);
  const session = await one<SessionRow>(ctx.db, 'SELECT * FROM game_sessions WHERE id = ? AND guest_id = ?', id, ctx.guest!.id);
  if (!session) throw notFound('Session not found');
  if (!safeEqual(session.nonce_hash, await sha256(nonce))) throw new HttpError(403, 'invalid_nonce', 'Session check failed.');
  if (session.expires_at < Date.now()) throw new HttpError(410, 'session_expired', 'This game session has expired.');
  return session;
}

export async function submitScore(ctx: Ctx) {
  const input = SessionScore.parse(await ctx.body());
  const session = await loadSession(ctx, input.nonce);
  const row = await one(ctx.db, 'SELECT * FROM games WHERE id = ?', session.game_id);
  if (!row) throw notFound('Game not found');
  const game = toGame(row);
  if (game.scoreMode === 'none') throw badRequest('This game does not record scores.');
  if (input.proof !== undefined && JSON.stringify(input.proof).length > 20_000) throw badRequest('Proof payload too large.');

  // Games with several leaderboards (e.g. difficulty levels) must say which one this score is for.
  const variants = game.scoreVariants ?? [];
  let variant: string | null = null;
  if (variants.length) {
    const match = variants.find((v) => v.id === input.variant);
    if (!match) throw new HttpError(422, 'unknown_variant', 'This score is missing a valid level.');
    variant = match.id;
  }
  const variantLabel = variants.find((v) => v.id === variant)?.label ?? null;

  let value = input.score;
  let verification: 'casual' | 'server' = 'casual';
  const startedAt = new Date(session.started_at);
  if (game.scoreMode === 'server') {
    const validator = getServerValidator(game.slug);
    if (!validator) throw new HttpError(503, 'validator_unavailable', 'Score verification is not available for this game.');
    const result = await validator({ gameSlug: game.slug, sessionId: session.id, startedAt, proof: input.proof });
    if (!result.valid) throw new HttpError(422, 'score_rejected', result.reason);
    value = result.value;
    verification = 'server';
  } else {
    const check = checkCasualScore(
      game,
      { startedAt, scoreSubmissions: session.score_submissions, lastScoreAt: session.last_score_at ? new Date(session.last_score_at) : null },
      value,
    );
    if (!check.ok) throw new HttpError(422, 'score_rejected', check.reason);
  }

  const guestId = ctx.guest!.id;
  const previousBest = await getPersonalBest(ctx.db, game, guestId, variant);
  const now = Date.now();
  const best = isBetter(game.scoreOrder, value, session.best_score) ? value : session.best_score;
  await ctx.db.batch([
    ctx.db
      .prepare('INSERT INTO scores (id, guest_id, game_id, session_id, value, variant, verification, hidden, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)')
      .bind(newId(), guestId, game.id, session.id, value, variant, verification, now),
    ctx.db
      .prepare('UPDATE game_sessions SET score_submissions = score_submissions + 1, last_score_at = ?, last_activity_at = ?, best_score = ? WHERE id = ?')
      .bind(now, now, best, session.id),
  ]);

  await recordChallengeEvent(ctx.db, { type: 'score', guest: guestId, game: game.id, value, scoreOrder: game.scoreOrder });

  const isNewBest = isBetter(game.scoreOrder, value, previousBest?.score);
  const rank = await getPlayerRank(ctx.db, game, 'weekly', ctx.cfg.timezone, guestId, variant);
  return send(ctx, {
    accepted: true,
    score: value,
    verification,
    variant,
    variantLabel,
    isNewBest,
    personalBest: isNewBest ? value : previousBest!.score,
    weeklyRank: rank?.rank ?? null,
  });
}

export async function completeSession(ctx: Ctx) {
  const input = SessionComplete.parse(await ctx.body());
  const session = await loadSession(ctx, input.nonce);
  if (!session.completed) {
    const now = Date.now();
    await run(
      ctx.db,
      "UPDATE game_sessions SET completed = 1, status = 'completed', ended_at = ?, last_activity_at = ? WHERE id = ?",
      now,
      now,
      session.id,
    );
    await recordChallengeEvent(ctx.db, { type: 'completed', guest: ctx.guest!.id, game: session.game_id });
  }
  return send(ctx, { ok: true });
}

export async function reportError(ctx: Ctx) {
  const input = SessionError.parse(await ctx.body());
  const session = await loadSession(ctx, input.nonce);
  await run(ctx.db, 'UPDATE game_sessions SET error_count = error_count + 1, last_error = ? WHERE id = ?', input.message.slice(0, 300), session.id);
  return send(ctx, { ok: true });
}

export async function endSession(ctx: Ctx) {
  const input = SessionNonce.parse(await ctx.body());
  const session = await loadSession(ctx, input.nonce).catch(() => null);
  if (session && session.status === 'active') {
    await run(ctx.db, "UPDATE game_sessions SET status = 'ended', ended_at = ? WHERE id = ?", Date.now(), session.id);
  }
  return send(ctx, { ok: true });
}
