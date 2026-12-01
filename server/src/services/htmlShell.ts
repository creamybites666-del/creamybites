import fs from 'node:fs';
import path from 'node:path';
import { Game } from '../models/Game.js';
import type { ImageAsset } from '../models/shared.js';

/**
 * Serves the built SPA index.html. For the homepage it injects a high-priority preload for the
 * featured game's thumbnail (the usual LCP element), so the image downloads in parallel with the
 * JavaScript instead of waiting for React to render.
 */
let template: { file: string; html: string; mtime: number } | null = null;
let featuredCache: { at: number; tag: string } | null = null;
const CACHE_MS = 60_000;

// Must match the client: desktop HeroSlides first slide (>= 1024px) and MobileFeaturedGame below that.
const FEATURED_SIZES = '(min-width: 1280px) 640px, (min-width: 1024px) 52vw, (min-width: 640px) 240px, 42vw';

function readTemplate(dist: string) {
  const file = path.join(dist, 'index.html');
  const mtime = fs.statSync(file).mtimeMs;
  if (!template || template.file !== file || template.mtime !== mtime) {
    template = { file, html: fs.readFileSync(file, 'utf8'), mtime };
  }
  return template.html;
}

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

async function featuredPreloadTag() {
  if (featuredCache && Date.now() - featuredCache.at < CACHE_MS) return featuredCache.tag;
  const base = { published: true, activePackage: { $ne: null } };
  const game =
    (await Game.findOne({ ...base, featured: true }, 'thumbnail').sort({ sortOrder: 1, publishedAt: -1, _id: 1 }).lean()) ??
    (await Game.findOne(base, 'thumbnail').sort({ playCount: -1, sortOrder: 1, publishedAt: -1, _id: 1 }).lean());
  const img = game?.thumbnail as ImageAsset | null | undefined;
  let tag = '';
  if (img?.base?.startsWith('/media/') && img.widths?.length) {
    const srcset = img.widths.map((w) => `${img.base}-${w}.webp ${w}w`).join(', ');
    tag = `<link rel="preload" as="image" type="image/webp" imagesrcset="${escapeAttr(srcset)}" imagesizes="${FEATURED_SIZES}" fetchpriority="high">`;
  }
  featuredCache = { at: Date.now(), tag };
  return tag;
}

export function invalidateShellCache() {
  featuredCache = null;
}

export async function renderIndexHtml(dist: string, pathname: string) {
  const html = readTemplate(dist);
  if (pathname !== '/') return html;
  try {
    const tag = await featuredPreloadTag();
    return tag ? html.replace('</head>', `    ${tag}\n  </head>`) : html;
  } catch {
    return html;
  }
}
