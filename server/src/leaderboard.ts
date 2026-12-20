import { all, iso, one } from './db.js';
import type { D1Database } from './platform.js';
import { periodStart, type Period } from './time.js';

interface BoardGame {
  id: string;
  scoreOrder: 'asc' | 'desc' | string;
}

export interface LeaderboardRow {
  rank: number;
  nickname: string;
  avatar: string;
  score: number;
  achievedAt: string | null;
  isMe: boolean;
}

const dirOf = (g: BoardGame) => (g.scoreOrder === 'asc' ? 'ASC' : 'DESC');

/** Each player's best score for one game and period (hidden scores and players left out). */
function bestSql(game: BoardGame) {
  const dir = dirOf(game);
  return `
    WITH ranked AS (
      SELECT s.guest_id, s.value, s.created_at,
        ROW_NUMBER() OVER (PARTITION BY s.guest_id ORDER BY s.value ${dir}, s.created_at ASC) AS rn
      FROM scores s
      WHERE s.game_id = ? AND s.variant IS ? AND s.hidden = 0 AND s.created_at >= ?
    ),
    best AS (
      SELECT r.guest_id, r.value, r.created_at, g.nickname, g.avatar
      FROM ranked r JOIN guests g ON g.id = r.guest_id AND g.hidden = 0
      WHERE r.rn = 1
    )`;
}

function since(period: Period, timezone: string) {
  return periodStart(period, timezone)?.getTime() ?? 0;
}

export async function getLeaderboard(
  db: D1Database,
  game: BoardGame,
  period: Period,
  timezone: string,
  opts: { page?: number; pageSize?: number; guestId?: string | null; variant?: string | null } = {},
) {
  const pageSize = Math.min(Math.max(opts.pageSize ?? 20, 1), 50);
  const page = Math.max(opts.page ?? 1, 1);
  const variant = opts.variant ?? null;
  const start = since(period, timezone);
  const dir = dirOf(game);

  const rows = await all<{ guest_id: string; value: number; created_at: number; nickname: string; avatar: string; total: number }>(
    db,
    `${bestSql(game)}
    SELECT b.*, COUNT(*) OVER () AS total FROM best b
    ORDER BY b.value ${dir}, b.created_at ASC, b.guest_id ASC LIMIT ? OFFSET ?`,
    game.id,
    variant,
    start,
    pageSize,
    (page - 1) * pageSize,
  );
  let total = rows[0]?.total ?? 0;
  if (!rows.length && page > 1) {
    total = (await one<{ n: number }>(db, `${bestSql(game)} SELECT COUNT(*) AS n FROM best`, game.id, variant, start))?.n ?? 0;
  }

  const out: LeaderboardRow[] = rows.map((r, i) => ({
    rank: (page - 1) * pageSize + i + 1,
    nickname: r.nickname,
    avatar: r.avatar,
    score: r.value,
    achievedAt: iso(r.created_at),
    isMe: !!opts.guestId && r.guest_id === opts.guestId,
  }));

  const me = opts.guestId ? await getPlayerRank(db, game, period, timezone, opts.guestId, variant) : null;
  return { rows: out, total, page, pageSize, hasMore: page * pageSize < total, me };
}

export async function getPlayerRank(
  db: D1Database,
  game: BoardGame,
  period: Period,
  timezone: string,
  guestId: string,
  variant: string | null = null,
) {
  const start = since(period, timezone);
  const agg = game.scoreOrder === 'asc' ? 'MIN' : 'MAX';
  const cmp = game.scoreOrder === 'asc' ? '<' : '>';
  const row = await one<{ mine: number | null; better: number }>(
    db,
    `WITH mine AS (
       SELECT ${agg}(value) AS v FROM scores WHERE game_id = ? AND variant IS ? AND hidden = 0 AND created_at >= ? AND guest_id = ?
     ),
     best AS (
       SELECT s.guest_id, ${agg}(s.value) AS v FROM scores s JOIN guests g ON g.id = s.guest_id AND g.hidden = 0
       WHERE s.game_id = ? AND s.variant IS ? AND s.hidden = 0 AND s.created_at >= ? GROUP BY s.guest_id
     )
     SELECT (SELECT v FROM mine) AS mine, (SELECT COUNT(*) FROM best, mine WHERE best.v ${cmp} mine.v) AS better`,
    game.id,
    variant,
    start,
    guestId,
    game.id,
    variant,
    start,
  );
  if (!row || row.mine === null || row.mine === undefined) return null;
  return { rank: (row.better ?? 0) + 1, score: row.mine };
}

export async function getPersonalBest(db: D1Database, game: BoardGame, guestId: string, variant: string | null = null) {
  const best = await one<{ value: number; created_at: number }>(
    db,
    `SELECT value, created_at FROM scores WHERE game_id = ? AND guest_id = ? AND variant IS ? ORDER BY value ${dirOf(game)}, created_at ASC LIMIT 1`,
    game.id,
    guestId,
    variant,
  );
  return best ? { score: best.value, achievedAt: iso(best.created_at) } : null;
}

/** Resolves a requested variant id against the game's declared variants (first one by default). */
export function resolveVariant(game: { scoreVariants?: { id: string }[] | null }, requested?: unknown): string | null {
  const variants = game.scoreVariants ?? [];
  if (!variants.length) return null;
  const found = typeof requested === 'string' ? variants.find((v) => v.id === requested) : undefined;
  return (found ?? variants[0]!).id;
}

/** Personal best for every variant of a game (or the single board). */
export async function getPersonalBests(db: D1Database, game: BoardGame & { scoreVariants?: { id: string; label: string }[] | null }, guestId: string) {
  const variants = game.scoreVariants?.length ? game.scoreVariants : [{ id: null as string | null, label: '' }];
  const out = [];
  for (const v of variants) {
    const best = await getPersonalBest(db, game, guestId, v.id);
    if (best) out.push({ variant: v.id, label: v.label, ...best });
  }
  return out;
}

export function isBetter(order: string, a: number, b: number | null | undefined) {
  if (b === null || b === undefined) return true;
  return order === 'asc' ? a < b : a > b;
}
