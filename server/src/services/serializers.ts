import type { GameT } from '../models/Game.js';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { gameLaunchPath } from './storage.js';

type WithId<T> = T & { _id: Types.ObjectId };
type Variants = { scoreVariants?: Iterable<{ id: string; label: string }> | null };
type GameLike = WithId<Omit<GameT, 'scoreVariants'>> & Variants;

/** Public game card / details shape. Never includes internal fields such as limits or package ids. */
export function publicGame(g: GameLike) {
  return {
    id: String(g._id),
    slug: g.slug,
    name: g.name,
    shortDescription: g.shortDescription,
    category: g.category,
    thumbnail: g.thumbnail ?? null,
    orientation: g.orientation,
    mobileSupport: g.mobileSupport,
    controls: g.controls,
    scoreMode: g.scoreMode,
    scoreOrder: g.scoreOrder,
    scoreLabel: g.scoreLabel,
    scoreFormat: g.scoreFormat,
    featured: g.featured,
    scoreVariants: [...(g.scoreVariants ?? [])].map((v) => ({ id: v.id, label: v.label })),
    playCount: g.playCount ?? 0,
    /** Published in the last 14 days. */
    isNew: !!g.publishedAt && Date.now() - new Date(g.publishedAt).getTime() < NEW_FOR_MS,
  };
}

const NEW_FOR_MS = 14 * 24 * 60 * 60 * 1000;

export function publicGameDetails(g: GameLike, entry: { packageId: string; entryFile: string } | null) {
  return {
    ...publicGame(g),
    description: g.description,
    instructions: g.instructions,
    launchUrl: entry ? env().GAMES_PUBLIC_ORIGIN + gameLaunchPath(String(g._id), entry.packageId, entry.entryFile) : null,
  };
}

export function publicPlayer(p: { nickname: string; avatar?: string | null }) {
  return { nickname: p.nickname, avatar: p.avatar ?? 'cupcake' };
}
