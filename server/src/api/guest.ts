import { clearGuestCookie, issueGuestCookie, refreshGuestCookie } from '../auth.js';
import { newId } from '../crypto.js';
import { all, bool, iso, marks, one, run, stmt, type Game } from '../db.js';
import { badRequest, send, type Ctx, type GuestRow } from '../http.js';
import { publicGame, publicPlayer } from '../serializers.js';
import { GuestCreate, GuestUpdate } from '../validators.js';
import { findGames } from './public.js';

function assertAllowedNickname(ctx: Ctx, name: string) {
  const lower = name.toLowerCase();
  if (ctx.cfg.blockedWords.some((w) => lower.includes(w))) throw badRequest('Please choose a different name.');
}

function me(guest: GuestRow) {
  return { ...publicPlayer(guest), createdAt: iso(guest.created_at) };
}

/** Creates a guest identity (or updates the existing one) — no account, email or password. */
export async function createGuest(ctx: Ctx) {
  const input = GuestCreate.parse(await ctx.body());
  assertAllowedNickname(ctx, input.nickname);
  const now = Date.now();
  if (ctx.guest) {
    await run(ctx.db, 'UPDATE guests SET nickname = ?, avatar = ?, updated_at = ? WHERE id = ?', input.nickname, input.avatar, now, ctx.guest.id);
    ctx.guest.nickname = input.nickname;
    ctx.guest.avatar = input.avatar;
    refreshGuestCookie(ctx);
    return send(ctx, { player: me(ctx.guest) });
  }
  const { tokenHash } = await issueGuestCookie(ctx);
  const guest: GuestRow = { id: newId(), token_hash: tokenHash, nickname: input.nickname, avatar: input.avatar, hidden: 0, last_active_at: now, created_at: now };
  await run(
    ctx.db,
    'INSERT INTO guests (id, token_hash, nickname, avatar, hidden, last_active_at, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)',
    guest.id,
    tokenHash,
    guest.nickname,
    guest.avatar,
    now,
    now,
    now,
  );
  return send(ctx, { player: me(guest) }, 201);
}

export async function getMe(ctx: Ctx) {
  ctx.headers.set('Cache-Control', 'no-store');
  if (ctx.guest) refreshGuestCookie(ctx);
  return send(ctx, { player: ctx.guest ? me(ctx.guest) : null });
}

export async function updateMe(ctx: Ctx) {
  const input = GuestUpdate.parse(await ctx.body());
  const guest = ctx.guest!;
  if (input.nickname !== undefined) {
    assertAllowedNickname(ctx, input.nickname);
    guest.nickname = input.nickname;
  }
  if (input.avatar !== undefined) guest.avatar = input.avatar;
  await run(ctx.db, 'UPDATE guests SET nickname = ?, avatar = ?, updated_at = ? WHERE id = ?', guest.nickname, guest.avatar, Date.now(), guest.id);
  return send(ctx, { player: me(guest) });
}

/** Everything stored about one player (used by "delete my profile" and admin deletion). */
export function deletePlayerData(ctx: Ctx, guestId: string) {
  return ctx.db.batch([
    stmt(ctx.db, 'DELETE FROM scores WHERE guest_id = ?', guestId),
    stmt(ctx.db, 'DELETE FROM game_sessions WHERE guest_id = ?', guestId),
    stmt(ctx.db, 'DELETE FROM challenge_progress WHERE guest_id = ?', guestId),
    stmt(ctx.db, 'DELETE FROM guests WHERE id = ?', guestId),
  ]);
}

/** Permanently removes the guest profile and all associated play data. */
export async function deleteMe(ctx: Ctx) {
  await deletePlayerData(ctx, ctx.guest!.id);
  clearGuestCookie(ctx);
  return send(ctx, { deleted: true });
}

export async function getProfile(ctx: Ctx) {
  ctx.headers.set('Cache-Control', 'no-store');
  const db = ctx.db;
  const guestId = ctx.guest!.id;

  const [count, perGame, recentSessions, completed, bests] = await Promise.all([
    one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM game_sessions WHERE guest_id = ?', guestId),
    all<{ game_id: string; n: number; last: number }>(
      db,
      'SELECT game_id, COUNT(*) AS n, MAX(started_at) AS last FROM game_sessions WHERE guest_id = ? GROUP BY game_id ORDER BY n DESC, last DESC',
      guestId,
    ),
    all<{ game_id: string; started_at: number; best_score: number | null; completed: number }>(
      db,
      'SELECT game_id, started_at, best_score, completed FROM game_sessions WHERE guest_id = ? ORDER BY started_at DESC LIMIT 10',
      guestId,
    ),
    one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM challenge_progress WHERE guest_id = ? AND completed_at IS NOT NULL', guestId),
    all<{ game_id: string; variant: string | null; max: number; min: number; last_at: number }>(
      db,
      'SELECT game_id, variant, MAX(value) AS max, MIN(value) AS min, MAX(created_at) AS last_at FROM scores WHERE guest_id = ? GROUP BY game_id, variant',
      guestId,
    ),
  ]);

  const ids = [...new Set([...perGame.map((g) => g.game_id), ...bests.map((b) => b.game_id), ...recentSessions.map((s) => s.game_id)])];
  const games = ids.length ? await findGames(db, `id IN (${marks(ids.length)})`, ...ids) : [];
  const byId = new Map(games.map((g) => [g.id, g]));
  const visible = (id: string): Game | null => {
    const g = byId.get(id);
    return g && g.published ? g : null;
  };

  const favourite = perGame.map((p) => visible(p.game_id)).find(Boolean) ?? null;

  return send(ctx, {
    player: me(ctx.guest!),
    stats: {
      gamesPlayed: count?.n ?? 0,
      differentGames: perGame.length,
      challengesCompleted: completed?.n ?? 0,
    },
    favouriteGame: favourite ? publicGame(favourite) : null,
    personalBests: bests
      .map((b) => {
        const g = visible(b.game_id);
        if (!g || g.scoreMode === 'none') return null;
        const variantLabel = b.variant ? (g.scoreVariants.find((v) => v.id === b.variant)?.label ?? b.variant) : null;
        return {
          game: publicGame(g),
          variant: b.variant ?? null,
          variantLabel,
          score: g.scoreOrder === 'asc' ? b.min : b.max,
          lastPlayedAt: iso(b.last_at),
        };
      })
      .filter(Boolean),
    recent: recentSessions
      .map((s) => {
        const g = visible(s.game_id);
        if (!g) return null;
        return { game: publicGame(g), startedAt: iso(s.started_at), bestScore: s.best_score ?? null, completed: bool(s.completed) };
      })
      .filter(Boolean),
    recentlyPlayed: [...perGame]
      .sort((a, b) => b.last - a.last)
      .map((p) => visible(p.game_id))
      .filter((g): g is Game => !!g)
      .slice(0, 6)
      .map(publicGame),
  });
}
