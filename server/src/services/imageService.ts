import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { env } from '../config/env.js';
import { randomToken } from './crypto.js';
import { badRequest } from '../middleware/errors.js';
import type { ImageAsset } from '../models/shared.js';

export interface ImageOptions {
  /** Media sub-folder, e.g. "games", "menu", "brand". */
  folder: 'games' | 'menu' | 'brand' | 'banners';
  /** Optional crop aspect ratio [w, h]; the image is centre-cropped (cover). */
  aspect?: [number, number];
  widths?: number[];
  alt?: string;
}

const DEFAULT_WIDTHS = [240, 480, 960];

/**
 * Decodes an uploaded image with sharp (which rejects anything that is not a real image),
 * strips metadata, and writes responsive WebP variants. Returns the stored asset descriptor.
 */
export async function storeImage(buffer: Buffer, opts: ImageOptions): Promise<ImageAsset> {
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    meta = await sharp(buffer, { limitInputPixels: 40_000_000 }).metadata();
  } catch {
    throw badRequest('The uploaded file is not a supported image.');
  }
  if (!meta.width || !meta.height || !['jpeg', 'png', 'webp', 'avif', 'gif', 'heif'].includes(meta.format ?? '')) {
    throw badRequest('Please upload a JPEG, PNG, WebP or AVIF image.');
  }

  const orientedSwap = (meta.orientation ?? 1) >= 5;
  const srcW = orientedSwap ? meta.height : meta.width;
  const srcH = orientedSwap ? meta.width : meta.height;
  let outW = srcW;
  let outH = srcH;
  if (opts.aspect) {
    const [aw, ah] = opts.aspect;
    if (srcW / srcH > aw / ah) {
      outW = Math.round((srcH * aw) / ah);
    } else {
      outH = Math.round((srcW * ah) / aw);
    }
  }

  const name = `${Date.now().toString(36)}-${randomToken(6)}`;
  const dir = path.join(env().MEDIA_STORAGE_PATH, opts.folder);
  await fsp.mkdir(dir, { recursive: true });

  const requested = (opts.widths ?? DEFAULT_WIDTHS).filter((w) => w <= outW);
  const widths = requested.length ? requested : [Math.min(outW, (opts.widths ?? DEFAULT_WIDTHS)[0]!)];

  try {
    for (const w of widths) {
      const h = Math.round((w * outH) / outW);
      await sharp(buffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(w, h, { fit: 'cover', position: 'attention' })
        .webp({ quality: 80, effort: 4 })
        .toFile(path.join(dir, `${name}-${w}.webp`));
    }
  } catch {
    await Promise.all(widths.map((w) => fsp.rm(path.join(dir, `${name}-${w}.webp`), { force: true })));
    throw badRequest('This image could not be processed. Please try a different file.');
  }

  return {
    base: `/media/${opts.folder}/${name}`,
    widths,
    width: outW,
    height: outH,
    alt: opts.alt ?? '',
  };
}

export async function deleteImage(asset: ImageAsset | null | undefined) {
  if (!asset?.base?.startsWith('/media/')) return;
  const rel = asset.base.slice('/media/'.length);
  if (rel.includes('..')) return;
  await Promise.all(
    asset.widths.map((w) =>
      fsp.rm(path.join(env().MEDIA_STORAGE_PATH, ...rel.split('/')) + `-${w}.webp`, { force: true }).catch(() => {}),
    ),
  );
}
