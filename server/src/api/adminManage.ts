import { z } from 'zod';
import { audit } from '../auth.js';
import { newId } from '../crypto.js';
import { all, bool, iso, one, parseJson, run, stmt } from '../db.js';
import { notFound, send, type Ctx } from '../http.js';
import { dayKey } from '../time.js';
import { ChallengeInput, objectId, PlayerModeration, ScoreModeration } from '../validators.js';
import { likePattern } from './public.js';
import { deletePlayerData } from './guest.js';

const PAGE_SIZE = 25;
const DAY = 24 * 60 * 60 * 1000;

function paging(ctx: Ctx) {
  const page = z.coerce.number().int().min(1).max(10_000).catch(1).parse(ctx.query.get('page') ?? 1);
  const q = (ctx.query.get('q') ?? '').trim().slice(0, 60);
  const game = objectId.optional().catch(undefined).parse(ctx.query.get('game') ?? undefined);
  return { page, q, game, offset: (page - 1) * PAGE_SIZE };
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

export async function listPlayers(ctx: Ctx) {
  const { page, q, offset } = paging(ctx);
  const where = q ? "WHERE nickname LIKE ? ESCAPE '\\'" : '';
  const args = q ? [likePattern(q)] : [];
  const [players, total] = await Promise.all([
    all<Record<string, any>>(
      ctx.db,
      `SELECT g.*, (SELECT COUNT(*) FROM game_sessions s WHERE s.guest_id = g.id) AS sessions
       FROM guests g ${where} ORDER BY last_active_at DESC LIMIT ? OFFSET ?`,
      ...args,
      PAGE_SIZE,
      offset,
    ),
    one<{ n: number }>(ctx.db, `SELECT COUNT(*) AS n FROM guests ${where}`, ...args),
  ]);
  return send(ctx, {
    players: players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      avatar: p.avatar,
      hidden: bool(p.hidden),
      createdAt: iso(p.created_at),
      lastActiveAt: iso(p.last_active_at),
      sessions: Number(p.sessions ?? 0),
    })),
    total: Number(total?.n ?? 0),
    page,
    pageSize: PAGE_SIZE,
  });
}

export async function moderatePlayer(ctx: Ctx) {
  const input = PlayerModeration.parse(await ctx.body());
  const id = objectId.parse(ctx.params.id);
  const player = await one<{ nickname: string; hidden: number }>(ctx.db, 'SELECT nickname, hidden FROM guests WHERE id = ?', id);
  if (!player) throw notFound('Player not found');
  await run(
    ctx.db,
    'UPDATE guests SET nickname = ?, hidden = ?, updated_at = ? WHERE id = ?',
    input.nickname ?? player.nickname,
    input.hidden === undefined ? player.hidden : input.hidden ? 1 : 0,
    Date.now(),
    id,
  );
  await audit(ctx, 'player.moderate', { type: 'player', id }, { before: { nickname: player.nickname, hidden: bool(player.hidden) }, after: input });
  return send(ctx, { ok: true });
}

export async function deletePlayer(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const player = await one<{ nickname: string }>(ctx.db, 'SELECT nickname FROM guests WHERE id = ?', id);
  if (!player) throw notFound('Player not found');
  await deletePlayerData(ctx, id);
  await audit(ctx, 'player.delete', { type: 'player', id }, { nickname: player.nickname });
  return send(ctx, { deleted: true });
}

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------

export async function listScores(ctx: Ctx) {
  const { page, game, offset } = paging(ctx);
  const where = game ? 'WHERE s.game_id = ?' : '';
  const args = game ? [game] : [];
  const [scores, total] = await Promise.all([
    all<Record<string, any>>(
      ctx.db,
      `SELECT s.*, p.nickname, p.avatar, g.name AS game_name, g.slug AS game_slug, g.score_format
       FROM scores s LEFT JOIN guests p ON p.id = s.guest_id LEFT JOIN games g ON g.id = s.game_id
       ${where} ORDER BY s.created_at DESC LIMIT ? OFFSET ?`,
      ...args,
      PAGE_SIZE,
      offset,
    ),
    one<{ n: number }>(ctx.db, `SELECT COUNT(*) AS n FROM scores s ${where}`, ...args),
  ]);
  return send(ctx, {
    scores: scores.map((s) => ({
      id: s.id,
      value: s.value,
      variant: s.variant ?? null,
      verification: s.verification,
      hidden: bool(s.hidden),
      createdAt: iso(s.created_at),
      player: s.nickname ? { nickname: s.nickname, avatar: s.avatar } : null,
      game: s.game_name ? { name: s.game_name, slug: s.game_slug, scoreFormat: s.score_format } : null,
    })),
    total: Number(total?.n ?? 0),
    page,
    pageSize: PAGE_SIZE,
  });
}

export async function moderateScore(ctx: Ctx) {
  const { hidden } = ScoreModeration.parse(await ctx.body());
  const id = objectId.parse(ctx.params.id);
  const score = await one<{ value: number }>(ctx.db, 'SELECT value FROM scores WHERE id = ?', id);
  if (!score) throw notFound('Score not found');
  await run(ctx.db, 'UPDATE scores SET hidden = ? WHERE id = ?', hidden ? 1 : 0, id);
  await audit(ctx, hidden ? 'score.hide' : 'score.unhide', { type: 'score', id }, { value: score.value });
  return send(ctx, { ok: true });
}

export async function deleteScore(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const score = await one<{ value: number; game_id: string }>(ctx.db, 'SELECT value, game_id FROM scores WHERE id = ?', id);
  if (!score) throw notFound('Score not found');
  await run(ctx.db, 'DELETE FROM scores WHERE id = ?', id);
  await audit(ctx, 'score.delete', { type: 'score', id }, { value: score.value, game: score.game_id });
  return send(ctx, { deleted: true });
}

// ---------------------------------------------------------------------------
// Challenges
// ---------------------------------------------------------------------------

function challengeJson(c: Record<string, any>) {
  return {
    _id: c.id,
    id: c.id,
    title: c.title,
    description: c.description,
    kind: c.kind,
    target: Number(c.target),
    game: c.game_id ?? null,
    startsAt: iso(c.starts_at),
    endsAt: iso(c.ends_at),
    active: bool(c.active),
    featured: bool(c.featured),
    sortOrder: Number(c.sort_order ?? 0),
    createdAt: iso(c.created_at),
    updatedAt: iso(c.updated_at),
  };
}

export async function listChallenges(ctx: Ctx) {
  const rows = await all<Record<string, any>>(
    ctx.db,
    `SELECT c.*,
       (SELECT COUNT(*) FROM challenge_progress p WHERE p.challenge_id = c.id) AS players,
       (SELECT COUNT(*) FROM challenge_progress p WHERE p.challenge_id = c.id AND p.completed_at IS NOT NULL) AS completed
     FROM challenges c ORDER BY c.ends_at DESC LIMIT 200`,
  );
  return send(ctx, {
    challenges: rows.map((c) => ({ ...challengeJson(c), players: Number(c.players ?? 0), completed: Number(c.completed ?? 0) })),
  });
}

async function challengeValues(ctx: Ctx) {
  const input = ChallengeInput.parse(await ctx.body());
  if (input.game && !(await one(ctx.db, 'SELECT id FROM games WHERE id = ?', input.game))) throw notFound('Game not found');
  return input;
}

export async function createChallenge(ctx: Ctx) {
  const input = await challengeValues(ctx);
  const id = newId();
  const now = Date.now();
  await run(
    ctx.db,
    `INSERT INTO challenges (id, title, description, kind, target, game_id, starts_at, ends_at, active, featured, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.title,
    input.description,
    input.kind,
    input.target,
    input.game,
    input.startsAt.getTime(),
    input.endsAt.getTime(),
    input.active ? 1 : 0,
    input.featured ? 1 : 0,
    input.sortOrder,
    now,
    now,
  );
  await audit(ctx, 'challenge.create', { type: 'challenge', id }, { title: input.title });
  return send(ctx, { challenge: challengeJson((await one(ctx.db, 'SELECT * FROM challenges WHERE id = ?', id))!) }, 201);
}

export async function updateChallenge(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const input = await challengeValues(ctx);
  const res = await run(
    ctx.db,
    `UPDATE challenges SET title = ?, description = ?, kind = ?, target = ?, game_id = ?, starts_at = ?, ends_at = ?, active = ?,
       featured = ?, sort_order = ?, updated_at = ? WHERE id = ?`,
    input.title,
    input.description,
    input.kind,
    input.target,
    input.game,
    input.startsAt.getTime(),
    input.endsAt.getTime(),
    input.active ? 1 : 0,
    input.featured ? 1 : 0,
    input.sortOrder,
    Date.now(),
    id,
  );
  if (!res.meta.changes) throw notFound('Challenge not found');
  await audit(ctx, 'challenge.update', { type: 'challenge', id });
  return send(ctx, { challenge: challengeJson((await one(ctx.db, 'SELECT * FROM challenges WHERE id = ?', id))!) });
}

export async function deleteChallenge(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const challenge = await one<{ title: string }>(ctx.db, 'SELECT title FROM challenges WHERE id = ?', id);
  if (!challenge) throw notFound('Challenge not found');
  await ctx.db.batch([
    stmt(ctx.db, 'DELETE FROM challenge_progress WHERE challenge_id = ?', id),
    stmt(ctx.db, 'DELETE FROM challenges WHERE id = ?', id),
  ]);
  await audit(ctx, 'challenge.delete', { type: 'challenge', id }, { title: challenge.title });
  return send(ctx, { deleted: true });
}

// ---------------------------------------------------------------------------
// Analytics and audit log
// ---------------------------------------------------------------------------

/** Minutes the zone's clock is ahead of UTC right now. */
function zoneOffsetMs(timeZone: string, now: Date) {
  const key = dayKey(now, timeZone);
  const p = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(now);
  const h = Number(p.find((x) => x.type === 'hour')?.value ?? 0);
  const m = Number(p.find((x) => x.type === 'minute')?.value ?? 0);
  const [y, mo, d] = key.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(y, mo - 1, d, h, m);
  return Math.round((wall - now.getTime()) / 60_000) * 60_000;
}

export async function analytics(ctx: Ctx) {
  const tz = ctx.cfg.timezone;
  const now = new Date();
  const t = now.getTime();
  const offset = zoneOffsetMs(tz, now);
  const [counts, perDay, top] = await ctx.db.batch<Record<string, any>>([
    stmt(
      ctx.db,
      `SELECT
         (SELECT COUNT(*) FROM guests) AS players,
         (SELECT COUNT(*) FROM guests WHERE last_active_at >= ?) AS active7,
         (SELECT COUNT(*) FROM game_sessions) AS sessions,
         (SELECT COUNT(*) FROM game_sessions WHERE started_at >= ?) AS sessions7,
         (SELECT COUNT(*) FROM scores) AS scores,
         (SELECT COUNT(*) FROM games WHERE published = 1) AS published,
         (SELECT COUNT(*) FROM games) AS games`,
      t - 7 * DAY,
      t - 7 * DAY,
    ),
    stmt(
      ctx.db,
      `SELECT strftime('%Y-%m-%d', (started_at + ?) / 1000, 'unixepoch') AS day, COUNT(*) AS n
       FROM game_sessions WHERE started_at >= ? GROUP BY day`,
      offset,
      t - 14 * DAY,
    ),
    stmt(
      ctx.db,
      `SELECT s.game_id, COUNT(*) AS n, COUNT(DISTINCT s.guest_id) AS players, g.name, g.slug
       FROM game_sessions s LEFT JOIN games g ON g.id = s.game_id
       WHERE s.started_at >= ? GROUP BY s.game_id ORDER BY n DESC LIMIT 10`,
      t - 30 * DAY,
    ),
  ]);
  const c = counts!.results[0] ?? {};
  const dayMap = new Map(perDay!.results.map((d) => [String(d.day), Number(d.n)]));
  const days: { date: string; sessions: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const key = dayKey(new Date(t - i * DAY), tz);
    days.push({ date: key, sessions: dayMap.get(key) ?? 0 });
  }
  return send(ctx, {
    totals: {
      players: Number(c.players ?? 0),
      activePlayers7d: Number(c.active7 ?? 0),
      sessions: Number(c.sessions ?? 0),
      sessions7d: Number(c.sessions7 ?? 0),
      scores: Number(c.scores ?? 0),
      publishedGames: Number(c.published ?? 0),
      totalGames: Number(c.games ?? 0),
    },
    sessionsPerDay: days,
    topGames: top!.results.map((g) => ({
      name: g.name ?? 'Deleted game',
      slug: g.slug ?? '',
      sessions: Number(g.n),
      players: Number(g.players),
    })),
    timezone: tz,
  });
}

export async function auditLog(ctx: Ctx) {
  const { page, offset } = paging(ctx);
  const [entries, total] = await Promise.all([
    all<Record<string, any>>(ctx.db, 'SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ? OFFSET ?', PAGE_SIZE, offset),
    one<{ n: number }>(ctx.db, 'SELECT COUNT(*) AS n FROM audit_log'),
  ]);
  return send(ctx, {
    entries: entries.map((e) => ({
      id: e.id,
      action: e.action,
      adminName: e.admin_name,
      targetType: e.target_type,
      targetId: e.target_id,
      details: parseJson(e.details, {}),
      createdAt: iso(e.created_at),
    })),
    total: Number(total?.n ?? 0),
    page,
    pageSize: PAGE_SIZE,
  });
}


