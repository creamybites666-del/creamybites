import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const ScoreSchema = new Schema(
  {
    guest: { type: Schema.Types.ObjectId, ref: 'GuestPlayer', required: true },
    game: { type: Schema.Types.ObjectId, ref: 'Game', required: true },
    session: { type: Schema.Types.ObjectId, ref: 'GameSession', required: true },
    value: { type: Number, required: true },
    /** Leaderboard variant (e.g. difficulty level) or null when the game has a single board. */
    variant: { type: String, default: null },
    /** casual = client-reported, plausibility-checked. server = validated server-side. */
    verification: { type: String, enum: ['casual', 'server'], required: true },
    hidden: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ScoreSchema.index({ game: 1, variant: 1, hidden: 1, createdAt: -1 });
ScoreSchema.index({ game: 1, variant: 1, hidden: 1, value: -1 });
ScoreSchema.index({ guest: 1, game: 1, variant: 1, value: -1 });
ScoreSchema.index({ session: 1 });

export type ScoreT = InferSchemaType<typeof ScoreSchema>;
export type ScoreDoc = HydratedDocument<ScoreT>;
export const Score = model('Score', ScoreSchema);
