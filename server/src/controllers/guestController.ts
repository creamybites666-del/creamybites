import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { env } from '../config/env.js';
import { ChallengeProgress } from '../models/Challenge.js';
import { Game } from '../models/Game.js';
import { GameSession } from '../models/GameSession.js';
import { GuestPlayer } from '../models/GuestPlayer.js';
import { Score } from '../models/Score.js';
import { badRequest } from '../middleware/errors.js';
import { clearGuestCookie, issueGuestCookie, refreshGuestCookie } from '../middleware/auth.js';
import { publicGame, publicPlayer } from '../services/serializers.js';
import { GuestCreate, GuestUpdate } from '../validators/schemas.js';

function assertAllowedNickname(name: string) {
  const lower = name.toLowerCase();
  if (env().blockedWords.some((w) => lower.includes(w))) {
    throw badRequest('Please choose a different name.');
  }
}

function me(guest: NonNullable<Request['guest']>) {
  return { ...publicPlayer(guest), createdAt: guest.createdAt };
}

/** Creates a guest identity (or updates the existing one) — no account, email or password. */
export async function createGuest(req: Request, res: Response) {
  const input = GuestCreate.parse(req.body);
  assertAllowedNickname(input.nickname);
  if (req.guest) {
    req.guest.nickname = input.nickname;
    req.guest.avatar = input.avatar;
    await req.guest.save();
    refreshGuestCookie(req, res);
    res.json({ player: me(req.guest) });
    return;
  }
  const { tokenHash } = issueGuestCookie(res);
  const guest = await GuestPlayer.create({ tokenHash, nickname: input.nickname, avatar: input.avatar });
  res.status(201).json({ player: me(guest) });
}

export async function getMe(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.guest) refreshGuestCookie(req, res);
  res.json({ player: req.guest ? me(req.guest) : null });
}

export async function updateMe(req: Request, res: Response) {
  const input = GuestUpdate.parse(req.body);
  const guest = req.guest!;
  if (input.nickname !== undefined) {
    assertAllowedNickname(input.nickname);
    guest.nickname = input.nickname;
  }
  if (input.avatar !== undefined) guest.avatar = input.avatar;
  await guest.save();
  res.json({ player: me(guest) });
}

/** Permanently removes the guest profile and all associated play data. */
export async function deleteMe(req: Request, res: Response) {
  const id = req.guest!._id;
  await Promise.all([
    Score.deleteMany({ guest: id }),
    GameSession.deleteMany({ guest: id }),
    ChallengeProgress.deleteMany({ guest: id }),
  ]);
  await GuestPlayer.deleteOne({ _id: id });
  clearGuestCookie(res);
  res.json({ deleted: true });
}

export async function getProfile(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  const guestId = req.guest!._id as Types.ObjectId;

  const [sessionsCount, perGame, recentSessions, completedChallenges, bests] = await Promise.all([
    GameSession.countDocuments({ guest: guestId }),
    GameSession.aggregate<{ _id: Types.ObjectId; n: number; last: Date }>([
      { $match: { guest: guestId } },
      { $group: { _id: '$game', n: { $sum: 1 }, last: { $max: '$startedAt' } } },
      { $sort: { n: -1, last: -1 } },
    ]),
    GameSession.find({ guest: guestId }).sort({ startedAt: -1 }).limit(10).lean(),
    ChallengeProgress.countDocuments({ guest: guestId, completedAt: { $ne: null } }),
    Score.aggregate<{ _id: { game: Types.ObjectId; variant: string | null }; max: number; min: number; lastAt: Date }>([
      { $match: { guest: guestId } },
      { $group: { _id: { game: '$game', variant: '$variant' }, max: { $max: '$value' }, min: { $min: '$value' }, lastAt: { $max: '$createdAt' } } },
    ]),
  ]);

  const gameIds = new Set<string>([
    ...perGame.map((g) => String(g._id)),
    ...bests.map((b) => String(b._id.game)),
  ]);
  const games = await Game.find({ _id: { $in: [...gameIds].map((id) => new Types.ObjectId(id)) } }).lean();
  const gameById = new Map(games.map((g) => [String(g._id), g]));
  const isVisible = (id: unknown) => {
    const g = gameById.get(String(id));
    return g && g.published ? g : null;
  };

  const favourite = perGame.map((p) => isVisible(p._id)).find(Boolean) ?? null;

  res.json({
    player: me(req.guest!),
    stats: {
      gamesPlayed: sessionsCount,
      differentGames: perGame.length,
      challengesCompleted: completedChallenges,
    },
    favouriteGame: favourite ? publicGame(favourite) : null,
    personalBests: bests
      .map((b) => {
        const g = isVisible(b._id.game);
        if (!g || g.scoreMode === 'none') return null;
        const variantLabel = b._id.variant ? (g.scoreVariants ?? []).find((v) => v.id === b._id.variant)?.label ?? b._id.variant : null;
        return { game: publicGame(g), variant: b._id.variant ?? null, variantLabel, score: g.scoreOrder === 'asc' ? b.min : b.max, lastPlayedAt: b.lastAt };
      })
      .filter(Boolean),
    recent: recentSessions
      .map((s) => {
        const g = isVisible(s.game);
        if (!g) return null;
        return { game: publicGame(g), startedAt: s.startedAt, bestScore: s.bestScore, completed: s.completed };
      })
      .filter(Boolean),
    recentlyPlayed: perGame
      .sort((a, b) => b.last.getTime() - a.last.getTime())
      .map((p) => isVisible(p._id))
      .filter(Boolean)
      .slice(0, 6)
      .map((g) => publicGame(g!)),
  });
}
