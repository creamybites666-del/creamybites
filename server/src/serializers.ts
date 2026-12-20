import type { Game } from './db.js';

const NEW_FOR_MS = 14 * 24 * 60 * 60 * 1000;

export function encodePath(p: string) {
  return p.split('/').map(encodeURIComponent).join('/');
}

export function gameLaunchPath(gameId: string, packageId: string, entryFile: string) {
  return `/g/${gameId}/${packageId}/${encodePath(entryFile)}`;
}

/** Public game card / details shape. Never includes internal fields such as limits or package ids. */
export function publicGame(g: Game) {
  return {
    id: g.id,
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
    scoreVariants: g.scoreVariants.map((v) => ({ id: v.id, label: v.label })),
    playCount: g.playCount ?? 0,
    /** Published in the last 14 days. */
    isNew: !!g.publishedAt && Date.now() - g.publishedAt < NEW_FOR_MS,
  };
}

export function publicGameDetails(g: Game, entry: { packageId: string; entryFile: string } | null, gamesOrigin: string) {
  return {
    ...publicGame(g),
    description: g.description,
    instructions: g.instructions,
    launchUrl: entry ? gamesOrigin + gameLaunchPath(g.id, entry.packageId, entry.entryFile) : null,
  };
}

export function publicPlayer(p: { nickname: string; avatar?: string | null }) {
  return { nickname: p.nickname, avatar: p.avatar ?? 'cupcake' };
}
