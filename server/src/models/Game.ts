import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { GAME_CATEGORIES, GAME_CONTROLS, ImageSchema, MOBILE_SUPPORT, ORIENTATIONS, SCORE_MODES } from './shared.js';

const GameSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    shortDescription: { type: String, default: '', maxlength: 140 },
    description: { type: String, default: '', maxlength: 2000 },
    instructions: { type: String, default: '', maxlength: 2000 },
    category: { type: String, enum: GAME_CATEGORIES, default: 'arcade' },
    thumbnail: { type: ImageSchema, default: null },
    orientation: { type: String, enum: ORIENTATIONS, default: 'any' },
    mobileSupport: { type: String, enum: MOBILE_SUPPORT, default: 'full' },
    controls: { type: [String], enum: GAME_CONTROLS, default: ['touch'] },
    scoreMode: { type: String, enum: SCORE_MODES, default: 'none' },
    /** desc: higher is better (points). asc: lower is better (e.g. fastest time). */
    scoreOrder: { type: String, enum: ['desc', 'asc'], default: 'desc' },
    scoreLabel: { type: String, default: 'Score', maxlength: 20 },
    scoreFormat: { type: String, enum: ['number', 'time-ms'], default: 'number' },
    /**
     * Optional separate leaderboards inside one game, e.g. difficulty levels
     * [{ id: 'easy', label: 'Easy' }, …]. The game reports the variant with each score.
     */
    scoreVariants: {
      type: [{ _id: false, id: { type: String, required: true }, label: { type: String, required: true } }],
      default: [],
    },
    /** Plausibility limits applied to casual scores. 0/null = not enforced. */
    limits: {
      maxScore: { type: Number, default: null },
      minSessionSeconds: { type: Number, default: 0 },
      maxScorePerSecond: { type: Number, default: null },
    },
    featured: { type: Boolean, default: false },
    published: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
    activePackage: { type: Schema.Types.ObjectId, ref: 'GamePackage', default: null },
    sortOrder: { type: Number, default: 0 },
    playCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

GameSchema.index({ published: 1, sortOrder: 1, createdAt: -1 });
GameSchema.index({ published: 1, featured: 1 });
GameSchema.index({ published: 1, category: 1 });

export type GameT = InferSchemaType<typeof GameSchema>;
export type GameDoc = HydratedDocument<GameT>;
export const Game = model('Game', GameSchema);
