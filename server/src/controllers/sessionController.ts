import type { Request, Response } from 'express';
import { Game } from '../models/Game.js';
import { GamePackage } from '../models/GamePackage.js';
import { GameSession } from '../models/GameSession.js';
import { Score } from '../models/Score.js';
import { HttpError, badRequest, notFound } from '../middleware/errors.js';
import { recordChallengeEvent } from '../services/challengeService.js';
import { checkAccess } from '../services/playAccess.js';
import { CAFE_ONLY_MESSAGE } from './playController.js';
import { randomToken, safeEqual, sha256 } from '../services/crypto.js';
import { getPersonalBest, getPersonalBests, getPlayerRank, isBetter } from '../services/leaderboard.js';
import { checkCasualScore, getServerValidator } from '../services/scoreValidation.js';
import { objectId, SessionComplete, SessionError, SessionNonce, SessionScore, SessionStart } from '../validators/schemas.js';

const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

/** Starts a play session for the current guest. The nonce is returned once and stored hashed. */
export async function startSession(req: Request, res: Response) {
  const { slug } = SessionStart.parse(req.body);
  const access = await checkAccess(req);
  if (!access.allowed) throw new HttpError(403, 'cafe_only', CAFE_ONLY_MESSAGE, access);
  const game = await Game.findOne({ slug: slug.toLowerCase(), published: true, activePackage: { $ne: null } });
  if (!game) throw notFound('Game not found');
  const pkg = await GamePackage.findOne({ _id: game.activePackage, status: 'active' }).lean();
  if (!pkg) throw notFound('Game not available');

  const nonce = randomToken(24);
  const now = new Date();
  const session = await GameSession.create({
    guest: req.guest!._id,
    game: game._id,
    package: pkg._id,
    nonceHash: sha256(nonce),
    startedAt: now,
    lastActivityAt: now,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
  });
  await Game.updateOne({ _id: game._id }, { $inc: { playCount: 1 } });
  await recordChallengeEvent({ type: 'session_started', guest: req.guest!._id, game: game._id });

  const personalBests = game.scoreMode !== 'none' ? await getPersonalBests(game, req.guest!._id) : [];
  const personalBest = personalBests[0] ? { score: personalBests[0].score, achievedAt: personalBests[0].achievedAt } : null;
  res.status(201).json({
    sessionId: String(session._id),
    nonce,
    gameId: String(game._id),
    scoreMode: game.scoreMode,
    expiresAt: session.expiresAt,
    personalBest,
    personalBests,
  });
}

async function loadSession(req: Request, nonce: string) {
  const id = objectId.parse(req.params.id);
  const session = await GameSession.findOne({ _id: id, guest: req.guest!._id }).select('+nonceHash');
  if (!session) throw notFound('Session not found');
  if (!safeEqual(session.nonceHash, sha256(nonce))) throw new HttpError(403, 'invalid_nonce', 'Session check failed.');
  if (session.expiresAt.getTime() < Date.now()) throw new HttpError(410, 'session_expired', 'This game session has expired.');
  return session;
}

export async function submitScore(req: Request, res: Response) {
  const input = SessionScore.parse(req.body);
  const session = await loadSession(req, input.nonce);
  const game = await Game.findById(session.game);
  if (!game) throw notFound('Game not found');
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
  if (game.scoreMode === 'server') {
    const validator = getServerValidator(game.slug);
    if (!validator) throw new HttpError(503, 'validator_unavailable', 'Score verification is not available for this game.');
    const result = await validator({ gameSlug: game.slug, sessionId: String(session._id), startedAt: session.startedAt, proof: input.proof });
    if (!result.valid) throw new HttpError(422, 'score_rejected', result.reason);
    value = result.value;
    verification = 'server';
  } else {
    const check = checkCasualScore(game, session, value);
    if (!check.ok) throw new HttpError(422, 'score_rejected', check.reason);
  }

  const previousBest = await getPersonalBest(game, req.guest!._id, variant);
  await Score.create({ guest: req.guest!._id, game: game._id, session: session._id, value, variant, verification });

  session.scoreSubmissions += 1;
  session.lastScoreAt = new Date();
  session.lastActivityAt = new Date();
  if (isBetter(game.scoreOrder, value, session.bestScore)) session.bestScore = value;
  await session.save();

  await recordChallengeEvent({ type: 'score', guest: req.guest!._id, game: game._id, value, scoreOrder: game.scoreOrder });

  const isNewBest = isBetter(game.scoreOrder, value, previousBest?.score);
  const rank = await getPlayerRank(game, 'weekly', req.guest!._id, variant);
  res.json({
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

export async function completeSession(req: Request, res: Response) {
  const input = SessionComplete.parse(req.body);
  const session = await loadSession(req, input.nonce);
  if (!session.completed) {
    session.completed = true;
    session.status = 'completed';
    session.endedAt = new Date();
    session.lastActivityAt = new Date();
    await session.save();
    await recordChallengeEvent({ type: 'completed', guest: req.guest!._id, game: session.game });
  }
  res.json({ ok: true });
}

export async function reportError(req: Request, res: Response) {
  const input = SessionError.parse(req.body);
  const session = await loadSession(req, input.nonce);
  session.errorCount += 1;
  session.lastError = input.message.slice(0, 300);
  await session.save();
  res.json({ ok: true });
}

export async function endSession(req: Request, res: Response) {
  const input = SessionNonce.parse(req.body);
  const session = await loadSession(req, input.nonce).catch(() => null);
  if (session && session.status === 'active') {
    session.status = 'ended';
    session.endedAt = new Date();
    await session.save();
  }
  res.json({ ok: true });
}
