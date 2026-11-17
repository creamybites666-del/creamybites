import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { AVATARS } from './shared.js';

const GuestPlayerSchema = new Schema(
  {
    /** sha256 of the secret guest token stored in the httpOnly cookie. Never exposed. */
    tokenHash: { type: String, required: true, unique: true, select: false },
    nickname: { type: String, required: true, trim: true, maxlength: 20 },
    avatar: { type: String, enum: AVATARS, default: 'cupcake' },
    /** Hidden players are excluded from public leaderboards (moderation). */
    hidden: { type: Boolean, default: false },
    lastActiveAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true },
);

GuestPlayerSchema.index({ lastActiveAt: -1 });
GuestPlayerSchema.index({ nickname: 1 });

export type GuestPlayerT = InferSchemaType<typeof GuestPlayerSchema>;
export type GuestPlayerDoc = HydratedDocument<GuestPlayerT>;
export const GuestPlayer = model('GuestPlayer', GuestPlayerSchema);
