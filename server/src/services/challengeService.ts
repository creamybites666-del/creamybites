import type { Types } from 'mongoose';
import { Challenge, ChallengeProgress, type ChallengeKind } from '../models/Challenge.js';

type ChallengeEvent =
  | { type: 'session_started'; guest: Types.ObjectId; game: Types.ObjectId }
  | { type: 'score'; guest: Types.ObjectId; game: Types.ObjectId; value: number; scoreOrder: string }
  | { type: 'completed'; guest: Types.ObjectId; game: Types.ObjectId };

export function activeChallengeFilter(now = new Date()) {
  return { active: true, startsAt: { $lte: now }, endsAt: { $gte: now } };
}

/** Updates personal challenge progress. Challenges carry no prizes — progress is for fun only. */
export async function recordChallengeEvent(event: ChallengeEvent) {
  const kinds: ChallengeKind[] =
    event.type === 'session_started'
      ? ['play_sessions', 'play_distinct_games']
      : event.type === 'score'
        ? ['reach_score']
        : ['complete_game'];

  const challenges = await Challenge.find({
    ...activeChallengeFilter(),
    kind: { $in: kinds },
    $or: [{ game: null }, { game: event.game }],
  }).lean();

  for (const ch of challenges) {
    if (ch.kind === 'reach_score') {
      if (!ch.game || event.type !== 'score') continue;
      const reached = event.scoreOrder === 'asc' ? event.value <= ch.target : event.value >= ch.target;
      const progressValue = event.scoreOrder === 'asc' ? (reached ? ch.target : 0) : Math.min(event.value, ch.target);
      await ChallengeProgress.updateOne(
        { challenge: ch._id, guest: event.guest },
        { $max: { progress: progressValue } },
        { upsert: true },
      );
      if (reached) {
        await ChallengeProgress.updateOne(
          { challenge: ch._id, guest: event.guest, completedAt: null },
          { $set: { completedAt: new Date(), progress: ch.target } },
        );
      }
      continue;
    }

    if (ch.kind === 'play_distinct_games') {
      const doc = await ChallengeProgress.findOneAndUpdate(
        { challenge: ch._id, guest: event.guest },
        { $addToSet: { games: event.game } },
        { upsert: true, returnDocument: 'after' },
      );
      const progress = Math.min(doc.games.length, ch.target);
      await ChallengeProgress.updateOne(
        { _id: doc._id },
        { $set: { progress, ...(progress >= ch.target && !doc.completedAt ? { completedAt: new Date() } : {}) } },
      );
      continue;
    }

    // play_sessions / complete_game: simple counters
    const doc = await ChallengeProgress.findOneAndUpdate(
      { challenge: ch._id, guest: event.guest, completedAt: null },
      { $inc: { progress: 1 } },
      { returnDocument: 'after' },
    );
    if (doc) {
      if (doc.progress >= ch.target) {
        await ChallengeProgress.updateOne({ _id: doc._id }, { $set: { completedAt: new Date(), progress: ch.target } });
      }
    } else {
      // First progress for this challenge (or it was already completed — upsert is a no-op then).
      await ChallengeProgress.updateOne(
        { challenge: ch._id, guest: event.guest },
        {
          $setOnInsert: {
            progress: Math.min(1, ch.target),
            completedAt: ch.target <= 1 ? new Date() : null,
          },
        },
        { upsert: true },
      );
    }
  }
}
