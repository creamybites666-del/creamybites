import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getSiteContent, MenuCategory, MenuItem } from '../models/Bakery.js';
import { Challenge, ChallengeProgress } from '../models/Challenge.js';
import { Game } from '../models/Game.js';
import { GamePackage } from '../models/GamePackage.js';
import { GameSession } from '../models/GameSession.js';
import { periodStart } from '../services/time.js';
import { getPlaySettings } from '../services/playAccess.js';
import { AVATARS, GAME_CATEGORIES } from '../models/shared.js';
import { notFound } from '../middleware/errors.js';
import { activeChallengeFilter } from '../services/challengeService.js';
import { getLeaderboard, getPersonalBests, resolveVariant } from '../services/leaderboard.js';
import { publicGame, publicGameDetails } from '../services/serializers.js';
import { PeriodSchema } from '../validators/schemas.js';

const PUBLISHED = { published: true, activePackage: { $ne: null } };
const GAME_SORT = { sortOrder: 1, publishedAt: -1, _id: 1 } as const;

export async function getConfig(_req: Request, res: Response) {
  const site = await getSiteContent();
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({
    gamesOrigin: env().GAMES_PUBLIC_ORIGIN,
    categories: GAME_CATEGORIES,
    avatars: AVATARS,
    instagramUrl: site.instagramUrl,
    timezone: env().APP_TIMEZONE,
    protocolVersion: 1,
  });
}

async function pickFeatured() {
  return (
    (await Game.findOne({ ...PUBLISHED, featured: true }).sort(GAME_SORT).lean()) ??
    (await Game.findOne(PUBLISHED).sort({ playCount: -1, ...GAME_SORT }).lean())
  );
}

async function activeChallengesWithProgress(guestId: unknown) {
  const challenges = await Challenge.find(activeChallengeFilter())
    .sort({ featured: -1, sortOrder: 1, endsAt: 1 })
    .populate<{ game: { slug: string; name: string } | null }>('game', 'slug name')
    .lean();
  const progress = guestId
    ? await ChallengeProgress.find({ guest: guestId, challenge: { $in: challenges.map((c) => c._id) } }).lean()
    : [];
  const byId = new Map(progress.map((p) => [String(p.challenge), p]));
  return challenges.map((c) => {
    const p = byId.get(String(c._id));
    return {
      id: String(c._id),
      title: c.title,
      description: c.description,
      kind: c.kind,
      target: c.target,
      game: c.game ? { slug: c.game.slug, name: c.game.name } : null,
      startsAt: c.startsAt,
      endsAt: c.endsAt,
      featured: c.featured,
      progress: p ? Math.min(p.progress, c.target) : 0,
      completedAt: p?.completedAt ?? null,
    };
  });
}

/** Activity in the cafe today (APP_TIMEZONE) — a gentle "others are playing" cue. Cached briefly. */
let todayCache: { at: number; value: { playsToday: number; playersToday: number } } | null = null;
async function todayStats() {
  if (todayCache && Date.now() - todayCache.at < 30_000) return todayCache.value;
  const start = periodStart('daily', env().APP_TIMEZONE)!;
  const [row] = await GameSession.aggregate<{ plays: number; players: number }>([
    { $match: { startedAt: { $gte: start } } },
    { $group: { _id: null, plays: { $sum: 1 }, players: { $addToSet: '$guest' } } },
    { $project: { plays: 1, players: { $size: '$players' } } },
  ]);
  const value = { playsToday: row?.plays ?? 0, playersToday: row?.players ?? 0 };
  todayCache = { at: Date.now(), value };
  return value;
}

/** Up to 6 published games the guest played most recently. */
async function continueGames(guestId: unknown) {
  if (!guestId) return [];
  const recent = await GameSession.aggregate<{ _id: unknown; last: Date }>([
    { $match: { guest: guestId } },
    { $group: { _id: '$game', last: { $max: '$startedAt' } } },
    { $sort: { last: -1 } },
    { $limit: 12 },
  ]);
  const games = await Game.find({ _id: { $in: recent.map((r) => r._id) }, ...PUBLISHED }).lean();
  const byId = new Map(games.map((g) => [String(g._id), g]));
  return recent
    .map((r) => byId.get(String(r._id)))
    .filter((g): g is NonNullable<typeof g> => !!g)
    .slice(0, 6)
    .map(publicGame);
}

export async function getHome(req: Request, res: Response) {
  const [site, featured, games, spotlightRaw, stats, recent] = await Promise.all([
    getSiteContent(),
    pickFeatured(),
    Game.find(PUBLISHED).sort(GAME_SORT).limit(8).lean(),
    Game.find({ ...PUBLISHED, featured: true }).sort(GAME_SORT).limit(5).lean(),
    todayStats(),
    continueGames(req.guest?._id),
  ]);
  // Spotlight carousel: featured games first, topped up with the most played ones.
  let spotlight = spotlightRaw;
  if (spotlight.length < 3) {
    const extra = await Game.find({ ...PUBLISHED, _id: { $nin: spotlight.map((g) => g._id) } })
      .sort({ playCount: -1, ...GAME_SORT })
      .limit(3 - spotlight.length)
      .lean();
    spotlight = [...spotlight, ...extra];
  }
  const challenges = await activeChallengesWithProgress(req.guest?._id);
  const scoredGame =
    featured && featured.scoreMode !== 'none' ? featured : await Game.findOne({ ...PUBLISHED, scoreMode: { $ne: 'none' } }).sort(GAME_SORT).lean();
  const homeVariant = scoredGame ? resolveVariant(scoredGame) : null;
  const leaderboard = scoredGame
    ? {
        game: publicGame(scoredGame),
        period: 'weekly' as const,
        variant: homeVariant,
        ...(await getLeaderboard(scoredGame, 'weekly', { pageSize: 5, guestId: req.guest?._id, variant: homeVariant })),
      }
    : null;

  res.json({
    hero: site.hero,
    featuredGame: featured ? publicGame(featured) : null,
    spotlight: spotlight.map(publicGame),
    games: games.map(publicGame),
    stats,
    continueGames: recent,
    dailyChallenge: challenges.find((c) => c.featured) ?? challenges[0] ?? null,
    leaderboard,
    banners: site.banners
      .filter((b) => b.active)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((b) => ({ id: String(b._id), title: b.title, text: b.text, image: b.image, linkPath: b.linkPath, linkLabel: b.linkLabel })),
    instagramUrl: site.instagramUrl,
  });
}

const ListQuery = z.object({
  category: z.enum(GAME_CATEGORIES).optional().catch(undefined),
  q: z.string().trim().max(60).optional(),
});

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listGames(req: Request, res: Response) {
  const { category, q } = ListQuery.parse(req.query);
  const filter: Record<string, unknown> = { ...PUBLISHED };
  if (category) filter.category = category;
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: re }, { shortDescription: re }];
  }
  const games = await Game.find(filter).sort(GAME_SORT).limit(200).lean();
  res.json({ games: games.map(publicGame) });
}

export async function getGame(req: Request, res: Response) {
  const game = await Game.findOne({ slug: String(req.params.slug).toLowerCase(), ...PUBLISHED }).lean();
  if (!game) throw notFound('Game not found');
  const pkg = await GamePackage.findOne({ _id: game.activePackage, status: 'active' }).lean();
  if (!pkg?.entryFile) throw notFound('Game not available');

  const related = await Game.find({ ...PUBLISHED, _id: { $ne: game._id } })
    .sort(GAME_SORT)
    .limit(24)
    .lean();
  const relatedSorted = [...related.filter((g) => g.category === game.category), ...related.filter((g) => g.category !== game.category)].slice(0, 4);

  const personalBests = req.guest && game.scoreMode !== 'none' ? await getPersonalBests(game, req.guest._id) : [];
  const personalBest = personalBests[0] ? { score: personalBests[0].score, achievedAt: personalBests[0].achievedAt } : null;

  res.json({
    // In café-only mode the open link is withheld; the player asks /api/play/launch for a signed one.
    game: publicGameDetails(game, (await getPlaySettings()).cafeOnly ? null : { packageId: String(pkg._id), entryFile: pkg.entryFile }),
    related: relatedSorted.map(publicGame),
    personalBest,
    personalBests,
  });
}

export async function getGameLeaderboard(req: Request, res: Response) {
  const game = await Game.findOne({ slug: String(req.params.slug).toLowerCase(), ...PUBLISHED }).lean();
  if (!game) throw notFound('Game not found');
  if (game.scoreMode === 'none') {
    res.json({ game: publicGame(game), rows: [], total: 0, page: 1, pageSize: 20, hasMore: false, me: null, period: 'all' });
    return;
  }
  const period = PeriodSchema.parse(req.query.period ?? undefined);
  const page = z.coerce.number().int().min(1).max(500).catch(1).parse(req.query.page ?? 1);
  const variant = resolveVariant(game, req.query.variant);
  const board = await getLeaderboard(game, period, { page, pageSize: 20, guestId: req.guest?._id, variant });
  res.json({ game: publicGame(game), period, variant, ...board });
}

export async function listChallenges(req: Request, res: Response) {
  res.json({ challenges: await activeChallengesWithProgress(req.guest?._id) });
}

export async function getSite(_req: Request, res: Response) {
  const site = await getSiteContent();
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({
    hero: site.hero,
    instagramUrl: site.instagramUrl,
    menuIntro: site.menuIntro,
    about: { story: site.about?.story ?? '', images: site.about?.images ?? [] },
    visit: site.visit,
  });
}

export async function getMenu(_req: Request, res: Response) {
  const [categories, items, site] = await Promise.all([
    MenuCategory.find({ active: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    MenuItem.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
    getSiteContent(),
  ]);
  const activeCats = new Set(categories.map((c) => String(c._id)));
  const visible = items.filter((i) => !i.category || activeCats.has(String(i.category)));
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({
    intro: site.menuIntro,
    categories: categories.map((c) => ({ id: String(c._id), name: c.name, slug: c.slug, description: c.description })),
    items: visible.map((i) => ({
      id: String(i._id),
      name: i.name,
      description: i.description,
      price: i.price,
      currency: i.currency,
      categoryId: i.category ? String(i.category) : null,
      image: i.image,
      featured: i.featured,
      todaysSpecial: i.todaysSpecial,
      available: i.available,
    })),
  });
}
