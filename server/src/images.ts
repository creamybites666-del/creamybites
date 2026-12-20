import type { ImageAsset } from './constants.js';
import { randomToken } from './crypto.js';
import { badRequest, HttpError, type Ctx } from './http.js';
import { requireBucket } from './storage.js';

/**
 * Uploaded photos. The admin page resizes and crops each photo in the browser and sends the WebP
 * sizes listed here (image work is too heavy for the Workers Free plan). The Worker checks the
 * sizes and file signatures, then stores them in R2 under media/.
 */
export const IMAGE_PRESETS = {
  games: { aspect: [4, 3] as [number, number], widths: [240, 480, 800] },
  menu: { aspect: [1, 1] as [number, number], widths: [240, 480, 720] },
  brand: { aspect: null, widths: [480, 960, 1440] },
  banners: { aspect: [16, 9] as [number, number], widths: [480, 960] },
} as const;
export type ImageFolder = keyof typeof IMAGE_PRESETS;

/** The widths the browser must send for an image `width` pixels wide. */
export function expectedWidths(folder: ImageFolder, width: number) {
  const preset = IMAGE_PRESETS[folder].widths;
  const fit = preset.filter((w) => w <= width);
  return fit.length ? fit : [Math.min(width, preset[0]!)];
}

function sniff(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  return null;
}

export async function storeImage(ctx: Ctx, folder: ImageFolder, alt = ''): Promise<ImageAsset> {
  const bucket = requireBucket(ctx);
  const preset = IMAGE_PRESETS[folder];
  const declared = Number(ctx.req.headers.get('content-length') ?? 0);
  if (declared > ctx.cfg.maxImageBytes * preset.widths.length + 64 * 1024) {
    throw new HttpError(413, 'file_too_large', 'The uploaded file is too large.');
  }
  if (!(ctx.req.headers.get('content-type') ?? '').startsWith('multipart/form-data')) throw badRequest('Choose an image to upload.');
  let form: FormData;
  try {
    form = await ctx.req.formData();
  } catch {
    throw badRequest('Choose an image to upload.');
  }
  const width = Number(form.get('width'));
  const height = Number(form.get('height'));
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 12_000 || height > 12_000) {
    throw badRequest('Choose an image to upload.');
  }
  if (preset.aspect) {
    const [aw, ah] = preset.aspect;
    if (Math.abs(width / height - aw / ah) > (aw / ah) * 0.02) throw badRequest(`The image must be cropped to ${aw}:${ah}.`);
  }
  const widths = expectedWidths(folder, width);
  const files: { w: number; bytes: Uint8Array; type: string }[] = [];
  for (const w of widths) {
    const file = form.get(`w${w}`);
    if (!file || typeof file === 'string') throw badRequest('This image could not be processed. Please try a different file.');
    if (file.size > ctx.cfg.maxImageBytes) throw new HttpError(413, 'file_too_large', 'The uploaded file is too large.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniff(bytes);
    if (!type) throw badRequest('Please upload a JPEG, PNG, WebP or AVIF image.');
    files.push({ w, bytes, type });
  }

  const name = `${Date.now().toString(36)}-${randomToken(6)}`;
  const keys = files.map((f) => `media/${folder}/${name}-${f.w}.webp`);
  try {
    await Promise.all(
      files.map((f, i) =>
        bucket.put(keys[i]!, f.bytes, { httpMetadata: { contentType: f.type, cacheControl: 'public, max-age=31536000, immutable' } }),
      ),
    );
  } catch {
    await bucket.delete(keys).catch(() => {});
    throw badRequest('This image could not be processed. Please try a different file.');
  }
  return { base: `/media/${folder}/${name}`, widths, width, height, alt: (alt || String(form.get('alt') ?? '')).slice(0, 120) };
}

export async function deleteImage(ctx: Ctx, asset: ImageAsset | null | undefined) {
  if (!asset?.base?.startsWith('/media/') || !ctx.bucket) return;
  const rel = asset.base.slice('/media/'.length);
  if (rel.includes('..')) return;
  await ctx.bucket.delete(asset.widths.map((w) => `media/${rel}-${w}.webp`)).catch(() => {});
}
