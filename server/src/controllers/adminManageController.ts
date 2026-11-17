import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AuditLog } from '../models/Admin.js';
import { Challenge, ChallengeProgress } from '../models/Challenge.js';
import { Game } from '../models/Game.js';
import { GameSession } from '../models/GameSession.js';
import { GuestPlayer } from '../models/GuestPlayer.js';
import { Score } from '../models/Score.js';
import { notFound } from '../middleware/errors.js';
import { audit } from '../services/audit.js';
import { dayKey } from '../services/time.js';
import { ChallengeInput, objectId, PlayerModeration, ScoreModeration } from '../validators/schemas.js';

const Paging = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  q: z.string().trim().max(60).optional(),
  game: objectId.optional().catch(undefined),
});

const PAGE_SIZE = 25;

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

export async function listPlayers(req: Request, res: Response) {
  const { page, q } = Paging.parse(req.query);
  const filter = q ? { nickname: new RegExp(escapeRegex(q), 'i') } : {};
  const [players, total] = await Promise.all([
    GuestPlayer.find(filter)
      .sort({ lastActiveAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean(),
    GuestPlayer.countDocuments(filter),
  ]);
  const ids = players.map((p) => p._id);
  const sessions = await GameSession.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { guest: { $in: ids } } },
    { $group: { _id: '$guest', n: { $sum: 1 } } },
  ]);
  const byId = new Map(sessions.map((s) => [String(s._id), s.n]));
  res.json({
    players: players.map((p) => ({
      id: String(p._id),
      nickname: p.nickname,
      avatar: p.avatar,
      hidden: p.hidden,
      createdAt: p.createdAt,
      lastActiveAt: p.lastActiveAt,
      sessions: byId.get(String(p._id)) ?? 0,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
  });
}

export async function moderatePlayer(req: Request, res: Response) {
  const input = PlayerModeration.parse(req.body);
  const player = await GuestPlayer.findById(objectId.parse(req.params.id));
  if (!player) throw notFound('Player not found');
  const before = { nickname: player.nickname, hidden: player.hidden };
  player.set(input);
  await player.save();
  await audit(req, 'player.moderate', { type: 'player', id: player._id }, { before, after: input });
  res.json({ ok: true });
}

export async function deletePlayer(req: Request, res: Response) {
  const id = objectId.parse(req.params.id);
  const player = await GuestPlayer.findById(id);
  if (!player) throw notFound('Player not found');
  await Promise.all([
    Score.deleteMany({ guest: player._id }),
    GameSession.deleteMany({ guest: player._id }),
    ChallengeProgress.deleteMany({ guest: player._id }),
  ]);
  await player.deleteOne();
  await audit(req, 'player.delete', { type: 'player', id }, { nickname: player.nickname });
  res.json({ deleted: true });
}

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------

export async function listScores(req: Request, res: Response) {
  const { page, game } = Paging.parse(req.query);
  const filter = game ? { game: new Types.ObjectId(game) } : {};
  const [scores, total] = await Promise.all([
    Score.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate<{ guest: { nickname: string; avatar: string } | null }>('guest', 'nickname avatar')
      .populate<{ game: { name: string; slug: string; scoreFormat: string } | null }>('game', 'name slug scoreFormat')
      .lean(),
    Score.countDocuments(filter),
  ]);
  res.json({
    scores: scores.map((s) => ({
      id: String(s._id),
      value: s.value,
      variant: s.variant ?? null,
      verification: s.verification,
      hidden: s.hidden,
      createdAt: s.createdAt,
      player: s.guest ? { nickname: s.guest.nickname, avatar: s.guest.avatar } : null,
      game: s.game ? { name: s.game.name, slug: s.game.slug, scoreFormat: s.game.scoreFormat } : null,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
  });
}

export async function moderateScore(req: Request, res: Response) {
  const { hidden } = ScoreModeration.parse(req.body);
  const score = await Score.findByIdAndUpdate(objectId.parse(req.params.id), { hidden }, { returnDocument: 'after' });
  if (!score) throw notFound('Score not found');
  await audit(req, hidden ? 'score.hide' : 'score.unhide', { type: 'score', id: score._id }, { value: score.value });
  res.json({ ok: true });
}

export async function deleteScore(req: Request, res: Response) {
  const score = await Score.findByIdAndDelete(objectId.parse(req.params.id));
  if (!score) throw notFound('Score not found');
  await audit(req, 'score.delete', { type: 'score', id: score._id }, { value: score.value, game: String(score.game) });
  res.json({ deleted: true });
}

// ---------------------------------------------------------------------------
// Challenges
// ---------------------------------------------------------------------------

function adminChallenge(c: Record<string, any>) {
  return { ...c, id: String(c._id), game: c.game ? String(c.game) : null };
}

export async function listChallenges(_req: Request, res: Response) {
  const challenges = await Challenge.find().sort({ endsAt: -1 }).limit(200).lean();
  const completions = await ChallengeProgress.aggregate<{ _id: Types.ObjectId; players: number; completed: number }>([
    { $match: { challenge: { $in: challenges.map((c) => c._id) } } },
    {
      $group: {
        _id: '$challenge',
        players: { $sum: 1 },
        completed: { $sum: { $cond: [{ $ne: ['$completedAt', null] }, 1, 0] } },
      },
    },
  ]);
  const byId = new Map(completions.map((c) => [String(c._id), c]));
  res.json({
    challenges: challenges.map((c) => ({
      ...adminChallenge(c),
      players: byId.get(String(c._id))?.players ?? 0,
      completed: byId.get(String(c._id))?.completed ?? 0,
    })),
  });
}

export async function createChallenge(req: Request, res: Response) {
  const input = ChallengeInput.parse(req.body);
  if (input.game && !(await Game.exists({ _id: input.game }))) throw notFound('Game not found');
  const challenge = await Challenge.create(input);
  await audit(req, 'challenge.create', { type: 'challenge', id: challenge._id }, { title: challenge.title });
  res.status(201).json({ challenge: adminChallenge(challenge.toObject()) });
}

export async function updateChallenge(req: Request, res: Response) {
  const input = ChallengeInput.parse(req.body);
  const challenge = await Challenge.findByIdAndUpdate(objectId.parse(req.params.id), input, { returnDocument: 'after', runValidators: true });
  if (!challenge) throw notFound('Challenge not found');
  await audit(req, 'challenge.update', { type: 'challenge', id: challenge._id });
  res.json({ challenge: adminChallenge(challenge.toObject()) });
}

export async function deleteChallenge(req: Request, res: Response) {
  const id = objectId.parse(req.params.id);
  const challenge = await Challenge.findByIdAndDelete(id);
  if (!challenge) throw notFound('Challenge not found');
  await ChallengeProgress.deleteMany({ challenge: id });
  await audit(req, 'challenge.delete', { type: 'challenge', id }, { title: challenge.title });
  res.json({ deleted: true });
}

// ---------------------------------------------------------------------------
// Analytics & audit
// ---------------------------------------------------------------------------

export async function analytics(_req: Request, res: Response) {
  const tz = env().APP_TIMEZONE;
  const now = new Date();
  const since14 = new Date(now.getTime() - 13 * 24 * 60 * 60 * 1000);
  const since30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const since7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [players, activePlayers7d, sessions, sessions7d, scores, publishedGames, totalGames, perDay, topGames] = await Promise.all([
    GuestPlayer.estimatedDocumentCount(),
    GuestPlayer.countDocuments({ lastActiveAt: { $gte: since7 } }),
    GameSession.estimatedDocumentCount(),
    GameSession.countDocuments({ startedAt: { $gte: since7 } }),
    Score.estimatedDocumentCount(),
    Game.countDocuments({ published: true }),
    Game.estimatedDocumentCount(),
    GameSession.aggregate<{ _id: string; n: number }>([
      { $match: { startedAt: { $gte: since14 } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$startedAt', timezone: tz } }, n: { $sum: 1 } } },
    ]),
    GameSession.aggregate<{ _id: Types.ObjectId; n: number; players: Types.ObjectId[] }>([
      { $match: { startedAt: { $gte: since30 } } },
      { $group: { _id: '$game', n: { $sum: 1 }, players: { $addToSet: '$guest' } } },
      { $sort: { n: -1 } },
      { $limit: 10 },
    ]),
  ]);

  const dayMap = new Map(perDay.map((d) => [d._id, d.n]));
  const days: { date: string; sessions: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const key = dayKey(new Date(now.getTime() - i * 24 * 60 * 60 * 1000), tz);
    days.push({ date: key, sessions: dayMap.get(key) ?? 0 });
  }
  const games = await Game.find({ _id: { $in: topGames.map((t) => t._id) } }, 'name slug').lean();
  const nameById = new Map(games.map((g) => [String(g._id), g]));

  res.json({
    totals: { players, activePlayers7d, sessions, sessions7d, scores, publishedGames, totalGames },
    sessionsPerDay: days,
    topGames: topGames.map((t) => ({
      name: nameById.get(String(t._id))?.name ?? 'Deleted game',
      slug: nameById.get(String(t._id))?.slug ?? '',
      sessions: t.n,
      players: t.players.length,
    })),
    timezone: tz,
  });
}

export async function auditLog(req: Request, res: Response) {
  const { page } = Paging.parse(req.query);
  const [entries, total] = await Promise.all([
    AuditLog.find()
      .sort({ createdAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean(),
    AuditLog.estimatedDocumentCount(),
  ]);
  res.json({
    entries: entries.map((e) => ({
      id: String(e._id),
      action: e.action,
      adminName: e.adminName,
      targetType: e.targetType,
      targetId: e.targetId,
      details: e.details,
      createdAt: e.createdAt,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
  });
}
