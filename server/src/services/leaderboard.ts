import { Types, type PipelineStage } from 'mongoose';
import { Score } from '../models/Score.js';
import { env } from '../config/env.js';
import { periodStart, type Period } from './time.js';

interface LeaderboardGame {
  _id: Types.ObjectId;
  scoreOrder: 'asc' | 'desc' | string;
}

export interface LeaderboardRow {
  rank: number;
  nickname: string;
  avatar: string;
  score: number;
  achievedAt: Date;
  isMe: boolean;
}

function baseMatch(game: LeaderboardGame, period: Period, variant: string | null) {
  const start = periodStart(period, env().APP_TIMEZONE);
  const match: Record<string, unknown> = { game: game._id, variant, hidden: false };
  if (start) match.createdAt = { $gte: start };
  return match;
}

/** Best score per player for one game within a period. Hidden players are excluded. */
function bestPerPlayer(game: LeaderboardGame, period: Period, variant: string | null): PipelineStage[] {
  const dir = game.scoreOrder === 'asc' ? 1 : -1;
  return [
    { $match: baseMatch(game, period, variant) },
    { $sort: { value: dir, createdAt: 1 } },
    { $group: { _id: '$guest', value: { $first: '$value' }, at: { $first: '$createdAt' } } },
    {
      $lookup: {
        from: 'guestplayers',
        localField: '_id',
        foreignField: '_id',
        as: 'player',
        pipeline: [{ $match: { hidden: false } }, { $project: { nickname: 1, avatar: 1 } }],
      },
    },
    { $unwind: '$player' },
  ];
}

export async function getLeaderboard(
  game: LeaderboardGame,
  period: Period,
  opts: { page?: number; pageSize?: number; guestId?: Types.ObjectId | null; variant?: string | null } = {},
) {
  const pageSize = Math.min(Math.max(opts.pageSize ?? 20, 1), 50);
  const page = Math.max(opts.page ?? 1, 1);
  const dir = game.scoreOrder === 'asc' ? 1 : -1;
  const variant = opts.variant ?? null;

  const [result] = await Score.aggregate<{
    rows: { _id: Types.ObjectId; value: number; at: Date; player: { nickname: string; avatar: string } }[];
    total: { n: number }[];
  }>([
    ...bestPerPlayer(game, period, variant),
    { $sort: { value: dir, at: 1, _id: 1 } },
    {
      $facet: {
        rows: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize }],
        total: [{ $count: 'n' }],
      },
    },
  ]);

  const total = result?.total[0]?.n ?? 0;
  const guestKey = opts.guestId ? String(opts.guestId) : null;
  const rows: LeaderboardRow[] = (result?.rows ?? []).map((r, i) => ({
    rank: (page - 1) * pageSize + i + 1,
    nickname: r.player.nickname,
    avatar: r.player.avatar,
    score: r.value,
    achievedAt: r.at,
    isMe: guestKey !== null && String(r._id) === guestKey,
  }));

  let me: { rank: number; score: number } | null = null;
  if (opts.guestId) me = await getPlayerRank(game, period, opts.guestId, variant);

  return { rows, total, page, pageSize, hasMore: page * pageSize < total, me };
}

export async function getPlayerRank(game: LeaderboardGame, period: Period, guestId: Types.ObjectId, variant: string | null = null) {
  const dir = game.scoreOrder === 'asc' ? 1 : -1;
  const match = baseMatch(game, period, variant);
  const [mine] = await Score.find({ ...match, guest: guestId })
    .sort({ value: dir, createdAt: 1 })
    .limit(1)
    .lean();
  if (!mine) return null;
  const better = await Score.aggregate<{ n: number }>([
    ...bestPerPlayer(game, period, variant),
    { $match: { value: dir === -1 ? { $gt: mine.value } : { $lt: mine.value } } },
    { $count: 'n' },
  ]);
  return { rank: (better[0]?.n ?? 0) + 1, score: mine.value };
}

export async function getPersonalBest(game: LeaderboardGame, guestId: Types.ObjectId, variant: string | null = null) {
  const dir = game.scoreOrder === 'asc' ? 1 : -1;
  const best = await Score.findOne({ game: game._id, guest: guestId, variant }).sort({ value: dir, createdAt: 1 }).lean();
  return best ? { score: best.value, achievedAt: best.createdAt } : null;
}

/** Resolves a requested variant id against the game's declared variants (first one by default). */
export function resolveVariant(game: { scoreVariants?: { id: string }[] | null }, requested?: unknown): string | null {
  const variants = game.scoreVariants ?? [];
  if (!variants.length) return null;
  const found = typeof requested === 'string' ? variants.find((v) => v.id === requested) : undefined;
  return (found ?? variants[0]!).id;
}

/** Personal best for every variant of a game (or the single board). */
export async function getPersonalBests(game: LeaderboardGame & { scoreVariants?: { id: string; label: string }[] | null }, guestId: Types.ObjectId) {
  const variants = game.scoreVariants?.length ? game.scoreVariants : [{ id: null as string | null, label: '' }];
  const out = [];
  for (const v of variants) {
    const best = await getPersonalBest(game, guestId, v.id);
    if (best) out.push({ variant: v.id, label: v.label, ...best });
  }
  return out;
}

export function isBetter(order: string, a: number, b: number | null | undefined) {
  if (b === null || b === undefined) return true;
  return order === 'asc' ? a < b : a > b;
}
