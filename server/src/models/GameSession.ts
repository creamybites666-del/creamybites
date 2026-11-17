import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const GameSessionSchema = new Schema(
  {
    guest: { type: Schema.Types.ObjectId, ref: 'GuestPlayer', required: true },
    game: { type: Schema.Types.ObjectId, ref: 'Game', required: true },
    package: { type: Schema.Types.ObjectId, ref: 'GamePackage', required: true },
    nonceHash: { type: String, required: true, select: false },
    status: { type: String, enum: ['active', 'completed', 'ended'], default: 'active' },
    startedAt: { type: Date, default: () => new Date() },
    lastActivityAt: { type: Date, default: () => new Date() },
    endedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    scoreSubmissions: { type: Number, default: 0 },
    lastScoreAt: { type: Date, default: null },
    bestScore: { type: Number, default: null },
    completed: { type: Boolean, default: false },
    errorCount: { type: Number, default: 0 },
    lastError: { type: String, default: null, maxlength: 300 },
  },
  { timestamps: true },
);

GameSessionSchema.index({ guest: 1, startedAt: -1 });
GameSessionSchema.index({ game: 1, startedAt: -1 });
GameSessionSchema.index({ startedAt: -1 });

export type GameSessionT = InferSchemaType<typeof GameSessionSchema>;
export type GameSessionDoc = HydratedDocument<GameSessionT>;
export const GameSession = model('GameSession', GameSessionSchema);
