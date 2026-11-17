import { Schema } from 'mongoose';

/** A responsive image stored as WebP variants: `${base}-${width}.webp`. */
export interface ImageAsset {
  base: string;
  widths: number[];
  width: number;
  height: number;
  alt?: string;
}

export const ImageSchema = new Schema<ImageAsset>(
  {
    base: { type: String, required: true },
    widths: { type: [Number], required: true },
    width: { type: Number, required: true },
    height: { type: Number, required: true },
    alt: { type: String, default: '' },
  },
  { _id: false },
);

export const GAME_CATEGORIES = [
  'arcade',
  'puzzle',
  'memory',
  'racing',
  'strategy',
  'quiz',
  'reflex',
  'creative',
  'music',
  'adventure',
  'cooking',
] as const;
export type GameCategory = (typeof GAME_CATEGORIES)[number];

export const GAME_CONTROLS = ['touch', 'tap', 'swipe', 'dpad', 'keyboard', 'pointer'] as const;
export type GameControl = (typeof GAME_CONTROLS)[number];

export const ORIENTATIONS = ['any', 'portrait', 'landscape'] as const;
export const MOBILE_SUPPORT = ['full', 'partial', 'desktop-only'] as const;

/**
 * none    – the platform does not track scores for this game.
 * casual  – the game reports scores via postMessage; the server applies plausibility checks
 *           but cannot prove them. Shown as "casual" scores.
 * server  – scores are accepted only through a registered server-side validator for this game.
 */
export const SCORE_MODES = ['none', 'casual', 'server'] as const;
export type ScoreMode = (typeof SCORE_MODES)[number];

export const AVATARS = [
  'cupcake',
  'donut',
  'cookie',
  'cake',
  'strawberry',
  'icecream',
  'croissant',
  'chocolate',
  'lollipop',
  'cherry',
  'pancake',
  'pudding',
] as const;
export type Avatar = (typeof AVATARS)[number];
