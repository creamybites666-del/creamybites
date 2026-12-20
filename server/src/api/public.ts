import { z } from 'zod';
import { AVATARS, GAME_CATEGORIES } from '../constants.js';
import { getSiteContent } from '../content.js';
import { all, bool, iso, marks, one, parseJson, toGame, type Game } from '../db.js';
import { notFound, send, type Ctx } from '../http.js';
import { getLeaderboard, getPersonalBests, resolveVariant } from '../leaderboard.js';
import type { D1Database } from '../platform.js';
import { getPlaySettings } from '../playAccess.js';
import { publicGame, publicGameDetails } from '../serializers.js';
import { periodStart } from '../time.js';
import { PeriodSchema } from '../validators.js';

export const PUBLISHED = 'published = 1 AND active_package IS NOT NULL';
export const GAME_SORT = 'sort_order ASC, published_at DESC, id ASC';

export async function findGames(db: D1Database, where: string, ...values: unknown[]): Promise<Game[]> {
  return (await all(db, `SELECT * FROM games WHERE ${where}`, ...values)).map(toGame);
}

export async function findGame(db: D1Database, where: string, ...values: unknown[]): Promise<Game | null> {
  const row = await one(db, `SELECT * FROM games WHERE ${where} LIMIT 1`, ...values);
  return row ? toGame(row) : null;
}

export async function getConfig(ctx: Ctx) {
  const site = await getSiteContent(ctx.db);
  ctx.headers.set('Cache-Control', 'public, max-age=60');
  return send(ctx, {
    gamesOrigin: ctx.url.origin,
    categories: GAME_CATEGORIES,
    avatars: AVATARS,
    instagramUrl: site.instagramUrl,
    timezone: ctx.cfg.timezone,
    protocolVersion: 1,
  });
}

async function pickFeatured(db: D1Database) {
  return (
    (await findGame(db, `${PUBLISHED} AND featured = 1 ORDER BY ${GAME_SORT}`)) ??
    (await findGame(db, `${PUBLISHED} ORDER BY play_count DESC, ${GAME_SORT}`))
  );
}

export async function activeChallengesWithProgress(db: D1Database, guestId: string | null | undefined) {
  const now = Date.now();
  const rows = await all<Record<string, any>>(
    db,
    `SELECT c.*, g.slug AS game_slug, g.name AS game_name, p.progress AS p_progress, p.completed_at AS p_completed
     FROM challenges c
     LEFT JOIN games g ON g.id = c.game_id
     LEFT JOIN challenge_progress p ON p.challenge_id = c.id AND p.guest_id = ?
     WHERE c.active = 1 AND c.starts_at <= ? AND c.ends_at >= ?
     ORDER BY c.featured DESC, c.sort_order ASC, c.ends_at ASC`,
    guestId ?? '',
    now,
    now,
  );
  return rows.map((c) => ({
    id: String(c.id),
    title: c.title,
    description: c.description,
    kind: c.kind,
    target: c.target,
    game: c.game_slug ? { slug: c.game_slug, name: c.game_name } : null,
    startsAt: iso(c.starts_at),
    endsAt: iso(c.ends_at),
    featured: bool(c.featured),
    progress: c.p_progress !== null && c.p_progress !== undefined ? Math.min(c.p_progress, c.target) : 0,
    completedAt: iso(c.p_completed),
  }));
}

/** Activity in the cafe today (APP_TIMEZONE) — a gentle "others are playing" cue. Cached briefly. */
let todayCache: { db: D1Database; at: number; value: { playsToday: number; playersToday: number } } | null = null;
async function todayStats(db: D1Database, timezone: string) {
  if (todayCache && todayCache.db === db && Date.now() - todayCache.at < 30_000) return todayCache.value;
  const start = periodStart('daily', timezone)!.getTime();
  const row = await one<{ plays: number; players: number }>(
    db,
    'SELECT COUNT(*) AS plays, COUNT(DISTINCT guest_id) AS players FROM game_sessions WHERE started_at >= ?',
    start,
  );
  const value = { playsToday: row?.plays ?? 0, playersToday: row?.players ?? 0 };
  todayCache = { db, at: Date.now(), value };
  return value;
}

/** Up to 6 published games the guest played most recently. */
async function continueGames(db: D1Database, guestId: string | undefined) {
  if (!guestId) return [];
  const recent = await all<{ game_id: string }>(
    db,
    'SELECT game_id, MAX(started_at) AS last FROM game_sessions WHERE guest_id = ? GROUP BY game_id ORDER BY last DESC LIMIT 12',
    guestId,
  );
  if (!recent.length) return [];
  const games = await findGames(db, `id IN (${marks(recent.length)}) AND ${PUBLISHED}`, ...recent.map((r) => r.game_id));
  const byId = new Map(games.map((g) => [g.id, g]));
  return recent
    .map((r) => byId.get(r.game_id))
    .filter((g): g is Game => !!g)
    .slice(0, 6)
    .map(publicGame);
}

export async function getHome(ctx: Ctx) {
  const db = ctx.db;
  const guestId = ctx.guest?.id;
  const [site, featured, games, spotlightRaw, stats, recent, challenges] = await Promise.all([
    getSiteContent(db),
    pickFeatured(db),
    findGames(db, `${PUBLISHED} ORDER BY ${GAME_SORT} LIMIT 8`),
    findGames(db, `${PUBLISHED} AND featured = 1 ORDER BY ${GAME_SORT} LIMIT 5`),
    todayStats(db, ctx.cfg.timezone),
    continueGames(db, guestId),
    activeChallengesWithProgress(db, guestId),
  ]);
  // Spotlight carousel: featured games first, topped up with the most played ones.
  let spotlight = spotlightRaw;
  if (spotlight.length < 3) {
    const ids = spotlight.map((g) => g.id);
    const extra = await findGames(
      db,
      `${PUBLISHED}${ids.length ? ` AND id NOT IN (${marks(ids.length)})` : ''} ORDER BY play_count DESC, ${GAME_SORT} LIMIT ?`,
      ...ids,
      3 - spotlight.length,
    );
    spotlight = [...spotlight, ...extra];
  }
  const scoredGame =
    featured && featured.scoreMode !== 'none' ? featured : await findGame(db, `${PUBLISHED} AND score_mode != 'none' ORDER BY ${GAME_SORT}`);
  const homeVariant = scoredGame ? resolveVariant(scoredGame) : null;
  const leaderboard = scoredGame
    ? {
        game: publicGame(scoredGame),
        period: 'weekly' as const,
        variant: homeVariant,
        ...(await getLeaderboard(db, scoredGame, 'weekly', ctx.cfg.timezone, { pageSize: 5, guestId, variant: homeVariant })),
      }
    : null;

  return send(ctx, {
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
      .map((b) => ({ id: b.id, title: b.title, text: b.text, image: b.image, linkPath: b.linkPath, linkLabel: b.linkLabel })),
    instagramUrl: site.instagramUrl,
  });
}

const ListQuery = z.object({
  category: z.enum(GAME_CATEGORIES).optional().catch(undefined),
  q: z.string().trim().max(60).optional(),
});

export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function listGames(ctx: Ctx) {
  const { category, q } = ListQuery.parse(Object.fromEntries(ctx.query));
  const where = [PUBLISHED];
  const values: unknown[] = [];
  if (category) {
    where.push('category = ?');
    values.push(category);
  }
  if (q) {
    where.push("(name LIKE ? ESCAPE '\\' OR short_description LIKE ? ESCAPE '\\')");
    values.push(likePattern(q), likePattern(q));
  }
  const games = await findGames(ctx.db, `${where.join(' AND ')} ORDER BY ${GAME_SORT} LIMIT 200`, ...values);
  return send(ctx, { games: games.map(publicGame) });
}

async function activeEntry(db: D1Database, game: Game) {
  return one<{ id: string; entry_file: string | null }>(
    db,
    "SELECT id, entry_file FROM game_packages WHERE id = ? AND game_id = ? AND status = 'active'",
    game.activePackage,
    game.id,
  );
}

export async function getGame(ctx: Ctx) {
  const db = ctx.db;
  const game = await findGame(db, `slug = ? AND ${PUBLISHED}`, ctx.params.slug!.toLowerCase());
  if (!game) throw notFound('Game not found');
  const pkg = await activeEntry(db, game);
  if (!pkg?.entry_file) throw notFound('Game not available');

  const related = await findGames(db, `${PUBLISHED} AND id != ? ORDER BY ${GAME_SORT} LIMIT 24`, game.id);
  const relatedSorted = [...related.filter((g) => g.category === game.category), ...related.filter((g) => g.category !== game.category)].slice(0, 4);

  const personalBests = ctx.guest && game.scoreMode !== 'none' ? await getPersonalBests(db, game, ctx.guest.id) : [];
  const personalBest = personalBests[0] ? { score: personalBests[0].score, achievedAt: personalBests[0].achievedAt } : null;
  // In café-only mode the open link is withheld; the player asks /api/play/launch for a signed one.
  const cafeOnly = (await getPlaySettings(db)).cafeOnly;

  return send(ctx, {
    game: publicGameDetails(game, cafeOnly ? null : { packageId: pkg.id, entryFile: pkg.entry_file }, ctx.url.origin),
    related: relatedSorted.map(publicGame),
    personalBest,
    personalBests,
  });
}

export async function getGameLeaderboard(ctx: Ctx) {
  const game = await findGame(ctx.db, `slug = ? AND ${PUBLISHED}`, ctx.params.slug!.toLowerCase());
  if (!game) throw notFound('Game not found');
  if (game.scoreMode === 'none') {
    return send(ctx, { game: publicGame(game), rows: [], total: 0, page: 1, pageSize: 20, hasMore: false, me: null, period: 'all' });
  }
  const period = PeriodSchema.parse(ctx.query.get('period') ?? undefined);
  const page = z.coerce.number().int().min(1).max(500).catch(1).parse(ctx.query.get('page') ?? 1);
  const variant = resolveVariant(game, ctx.query.get('variant') ?? undefined);
  const board = await getLeaderboard(ctx.db, game, period, ctx.cfg.timezone, { page, pageSize: 20, guestId: ctx.guest?.id, variant });
  return send(ctx, { game: publicGame(game), period, variant, ...board });
}

export async function listChallenges(ctx: Ctx) {
  return send(ctx, { challenges: await activeChallengesWithProgress(ctx.db, ctx.guest?.id) });
}

export async function getSite(ctx: Ctx) {
  const site = await getSiteContent(ctx.db);
  ctx.headers.set('Cache-Control', 'public, max-age=60');
  return send(ctx, {
    hero: site.hero,
    instagramUrl: site.instagramUrl,
    menuIntro: site.menuIntro,
    about: { story: site.about?.story ?? '', images: site.about?.images ?? [] },
    visit: site.visit,
  });
}

export async function getMenu(ctx: Ctx) {
  const [categories, items, site] = await Promise.all([
    all<Record<string, any>>(ctx.db, 'SELECT * FROM menu_categories WHERE active = 1 ORDER BY sort_order ASC, name ASC'),
    all<Record<string, any>>(ctx.db, 'SELECT * FROM menu_items ORDER BY sort_order ASC, name ASC'),
    getSiteContent(ctx.db),
  ]);
  const activeCats = new Set(categories.map((c) => String(c.id)));
  const visible = items.filter((i) => !i.category_id || activeCats.has(String(i.category_id)));
  ctx.headers.set('Cache-Control', 'public, max-age=60');
  return send(ctx, {
    intro: site.menuIntro,
    categories: categories.map((c) => ({ id: String(c.id), name: c.name, slug: c.slug, description: c.description })),
    items: visible.map((i) => ({
      id: String(i.id),
      name: i.name,
      description: i.description,
      price: i.price ?? null,
      currency: i.currency,
      categoryId: i.category_id ?? null,
      image: parseJson(i.image, null),
      featured: bool(i.featured),
      todaysSpecial: bool(i.todays_special),
      available: bool(i.available),
    })),
  });
}
