import type { ChallengeKind } from './constants.js';
import { all, marks, one, parseJson, run } from './db.js';
import type { D1Database } from './platform.js';

type ChallengeEvent =
  | { type: 'session_started'; guest: string; game: string }
  | { type: 'score'; guest: string; game: string; value: number; scoreOrder: string }
  | { type: 'completed'; guest: string; game: string };

interface ChallengeRow {
  id: string;
  kind: ChallengeKind;
  target: number;
  game_id: string | null;
}

/** SQL for challenges running right now (bind `now` twice). */
export const ACTIVE_CHALLENGES = 'active = 1 AND starts_at <= ? AND ends_at >= ?';

const UPSERT = `INSERT INTO challenge_progress (challenge_id, guest_id, progress, games, completed_at, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)`;

/** Updates personal challenge progress. Challenges carry no prizes — progress is for fun only. */
export async function recordChallengeEvent(db: D1Database, event: ChallengeEvent) {
  const kinds: ChallengeKind[] =
    event.type === 'session_started' ? ['play_sessions', 'play_distinct_games'] : event.type === 'score' ? ['reach_score'] : ['complete_game'];
  const now = Date.now();
  const challenges = await all<ChallengeRow>(
    db,
    `SELECT id, kind, target, game_id FROM challenges WHERE ${ACTIVE_CHALLENGES} AND kind IN (${marks(kinds.length)}) AND (game_id IS NULL OR game_id = ?)`,
    now,
    now,
    ...kinds,
    event.game,
  );

  for (const ch of challenges) {
    if (ch.kind === 'reach_score') {
      if (!ch.game_id || event.type !== 'score') continue;
      const reached = event.scoreOrder === 'asc' ? event.value <= ch.target : event.value >= ch.target;
      const progressValue = event.scoreOrder === 'asc' ? (reached ? ch.target : 0) : Math.min(event.value, ch.target);
      await run(
        db,
        `${UPSERT} ON CONFLICT (challenge_id, guest_id) DO UPDATE SET progress = MAX(progress, excluded.progress), updated_at = excluded.updated_at`,
        ch.id,
        event.guest,
        progressValue,
        '[]',
        null,
        now,
        now,
      );
      if (reached) {
        await run(
          db,
          'UPDATE challenge_progress SET completed_at = ?, progress = ?, updated_at = ? WHERE challenge_id = ? AND guest_id = ? AND completed_at IS NULL',
          now,
          ch.target,
          now,
          ch.id,
          event.guest,
        );
      }
      continue;
    }

    if (ch.kind === 'play_distinct_games') {
      const row = await one<{ games: string; completed_at: number | null }>(
        db,
        'SELECT games, completed_at FROM challenge_progress WHERE challenge_id = ? AND guest_id = ?',
        ch.id,
        event.guest,
      );
      const games = new Set(parseJson<string[]>(row?.games, []));
      games.add(event.game);
      const progress = Math.min(games.size, ch.target);
      const completedAt = row?.completed_at ?? (progress >= ch.target ? now : null);
      await run(
        db,
        `${UPSERT} ON CONFLICT (challenge_id, guest_id) DO UPDATE SET progress = excluded.progress, games = excluded.games,
          completed_at = excluded.completed_at, updated_at = excluded.updated_at`,
        ch.id,
        event.guest,
        progress,
        JSON.stringify([...games]),
        completedAt,
        now,
        now,
      );
      continue;
    }

    // play_sessions / complete_game: simple counters
    const bumped = await one<{ progress: number }>(
      db,
      'UPDATE challenge_progress SET progress = progress + 1, updated_at = ? WHERE challenge_id = ? AND guest_id = ? AND completed_at IS NULL RETURNING progress',
      now,
      ch.id,
      event.guest,
    );
    if (bumped) {
      if (bumped.progress >= ch.target) {
        await run(
          db,
          'UPDATE challenge_progress SET completed_at = ?, progress = ?, updated_at = ? WHERE challenge_id = ? AND guest_id = ?',
          now,
          ch.target,
          now,
          ch.id,
          event.guest,
        );
      }
    } else {
      // First progress for this challenge (or it was already completed — then this does nothing).
      await run(
        db,
        `${UPSERT} ON CONFLICT (challenge_id, guest_id) DO NOTHING`,
        ch.id,
        event.guest,
        Math.min(1, ch.target),
        '[]',
        ch.target <= 1 ? now : null,
        now,
        now,
      );
    }
  }
}
