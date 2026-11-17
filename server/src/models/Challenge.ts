import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const CHALLENGE_KINDS = [
  /** Start N game sessions (any game, or a specific game). */
  'play_sessions',
  /** Play N different games. */
  'play_distinct_games',
  /** Reach a score of at least `target` (or at most, for ascending games) in a specific game. */
  'reach_score',
  /** Finish N games (CB_GAME_COMPLETE), any game or a specific game. */
  'complete_game',
] as const;
export type ChallengeKind = (typeof CHALLENGE_KINDS)[number];

const ChallengeSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: '', maxlength: 300 },
    kind: { type: String, enum: CHALLENGE_KINDS, required: true },
    target: { type: Number, required: true, min: 1 },
    game: { type: Schema.Types.ObjectId, ref: 'Game', default: null },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    active: { type: Boolean, default: true },
    /** Highlighted as the "daily challenge" on the homepage. */
    featured: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);

ChallengeSchema.index({ active: 1, startsAt: 1, endsAt: 1 });

export type ChallengeT = InferSchemaType<typeof ChallengeSchema>;
export type ChallengeDoc = HydratedDocument<ChallengeT>;
export const Challenge = model('Challenge', ChallengeSchema);

const ChallengeProgressSchema = new Schema(
  {
    challenge: { type: Schema.Types.ObjectId, ref: 'Challenge', required: true },
    guest: { type: Schema.Types.ObjectId, ref: 'GuestPlayer', required: true },
    progress: { type: Number, default: 0 },
    /** For play_distinct_games: which games have been counted. */
    games: { type: [Schema.Types.ObjectId], default: [] },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

ChallengeProgressSchema.index({ challenge: 1, guest: 1 }, { unique: true });
ChallengeProgressSchema.index({ guest: 1 });

export type ChallengeProgressT = InferSchemaType<typeof ChallengeProgressSchema>;
export const ChallengeProgress = model('ChallengeProgress', ChallengeProgressSchema);
