/**
 * Admin uploads, prepared in the browser so the Cloudflare Worker (Free plan, ~10 ms of work per
 * request) only has to check and store files:
 *   - photos are cropped and resized here and sent as WebP in the sizes the site uses;
 *   - game .zip packages are opened here and each file is uploaded on its own.
 */
import { unzipSync } from 'fflate';
import { checkManifest, isIgnoredEntry, PackageError, sanitizeEntryPath } from '../../../server/src/packageRules';
import { api, ApiError } from './api';

// ---------------------------------------------------------------------------
// Photos (must match server/src/images.ts)
// ---------------------------------------------------------------------------

const IMAGE_PRESETS = {
  games: { aspect: [4, 3], widths: [240, 480, 800] },
  menu: { aspect: [1, 1], widths: [240, 480, 720] },
  brand: { aspect: null, widths: [480, 960, 1440] },
  banners: { aspect: [16, 9], widths: [480, 960] },
} as const;
export type ImageFolder = keyof typeof IMAGE_PRESETS;

const UNREADABLE = 'This image could not be read. Please try a JPEG, PNG or WebP file.';

async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  } catch {
    throw new ApiError(400, 'bad_image', UNREADABLE);
  }
}

async function encode(source: ImageBitmap, crop: { x: number; y: number; w: number; h: number }, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) throw new ApiError(400, 'bad_image', UNREADABLE);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height);
  const toBlob = (type: string, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  // Browsers that cannot write WebP fall back to JPEG; the server accepts both.
  let blob = await toBlob('image/webp', 0.82);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', 0.85);
  if (!blob) throw new ApiError(400, 'bad_image', UNREADABLE);
  return blob;
}

/** Builds the upload form for a photo: cropped to the folder's shape and resized to its widths. */
export async function imageForm(file: File, folder: ImageFolder, alt = ''): Promise<FormData> {
  const bitmap = await decode(file);
  try {
    const preset = IMAGE_PRESETS[folder];
    let crop = { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
    if (preset.aspect) {
      const ratio = preset.aspect[0] / preset.aspect[1];
      if (crop.w / crop.h > ratio) {
        const w = Math.round(crop.h * ratio);
        crop = { x: Math.round((crop.w - w) / 2), y: 0, w, h: crop.h };
      } else {
        const h = Math.round(crop.w / ratio);
        crop = { x: 0, y: Math.round((crop.h - h) / 2), w: crop.w, h };
      }
    }
    const largest = preset.widths[preset.widths.length - 1]!;
    const width = Math.min(crop.w, largest);
    const height = Math.max(1, Math.round((width * crop.h) / crop.w));
    const fit = preset.widths.filter((w) => w <= width);
    const widths = fit.length ? fit : [Math.min(width, preset.widths[0]!)];

    const form = new FormData();
    form.append('width', String(width));
    form.append('height', String(height));
    if (alt) form.append('alt', alt);
    for (const w of widths) {
      const h = Math.max(1, Math.round((w * crop.h) / crop.w));
      form.append(`w${w}`, await encode(bitmap, crop, w, h), `w${w}.webp`);
    }
    return form;
  } finally {
    bitmap.close();
  }
}

// ---------------------------------------------------------------------------
// Game packages
// ---------------------------------------------------------------------------

export interface UploadLimits {
  maxExtractedBytes: number;
  maxFileCount: number;
  maxFileBytes: number;
}

const DEFAULT_LIMITS: UploadLimits = { maxExtractedBytes: 150 * 1024 * 1024, maxFileCount: 2000, maxFileBytes: 50 * 1024 * 1024 };
const PARALLEL = 6;

async function sha256Hex(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function invalid(message: string) {
  return new ApiError(422, 'invalid_package', message);
}

/** Opens a game .zip and returns its files, applying the same rules the server checks. */
export function readGameZip(bytes: Uint8Array, limits: UploadLimits = DEFAULT_LIMITS) {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, { filter: (f) => !f.name.endsWith('/') && !isIgnoredEntry(f.name) });
  } catch {
    throw invalid('This file is not a valid .zip archive (or it is encrypted).');
  }
  try {
    const files = Object.entries(entries).map(([name, data]) => ({ path: sanitizeEntryPath(name), data }));
    const checked = checkManifest(
      files.map((f) => ({ path: f.path, size: f.data.byteLength })),
      limits,
    );
    return { files, checked };
  } catch (err) {
    if (err instanceof PackageError) throw invalid(err.message);
    throw err;
  }
}

const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

async function putFile(url: string, data: Uint8Array, signal?: AbortSignal) {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'PUT',
        body: data as Uint8Array<ArrayBuffer>,
        headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' },
        credentials: 'same-origin',
        signal,
      });
    } catch (err) {
      if (signal?.aborted) throw new ApiError(0, 'aborted', 'Upload cancelled.');
      if (attempt < 3) continue;
      throw new ApiError(0, 'network', 'Upload failed — check your connection.');
    }
    if (res.ok) return;
    const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    if (res.status >= 500 && attempt < 3) continue;
    throw new ApiError(res.status, body?.error ?? 'error', body?.message ?? 'Upload failed. Please try again.');
  }
}

/**
 * Uploads a game .zip as a new version: the file list first, then every file, then a final check.
 * `onProgress` gets the share of bytes sent (0–1) and the current step.
 */
export async function uploadGamePackage<T>(
  gameId: string,
  zip: File,
  label: string,
  onProgress?: (fraction: number, step: 'reading' | 'uploading' | 'checking') => void,
  signal?: AbortSignal,
): Promise<T> {
  onProgress?.(0, 'reading');
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const { files, checked } = readGameZip(bytes);
  const sha256 = await sha256Hex(bytes);
  if (signal?.aborted) throw new ApiError(0, 'aborted', 'Upload cancelled.');

  const start = await api.post<{ package: { id: string }; uploadPath: string }>(`/api/admin/games/${gameId}/packages`, {
    label,
    archiveBytes: zip.size,
    sha256,
    files: files.map((f) => ({ path: f.path, size: f.data.byteLength })),
  });
  const pkgUrl = `/api/admin/games/${gameId}/packages/${start.package.id}`;

  try {
    const total = Math.max(1, checked.extractedBytes);
    let sent = 0;
    onProgress?.(0, 'uploading');
    const queue = [...files].sort((a, b) => b.data.byteLength - a.data.byteLength);
    let failed = false;
    const worker = async () => {
      for (let f = queue.shift(); f && !failed; f = queue.shift()) {
        await putFile(start.uploadPath + encodePath(f.path), f.data, signal).catch((err) => {
          failed = true;
          throw err;
        });
        sent += f.data.byteLength;
        onProgress?.(sent / total, 'uploading');
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, files.length) }, worker));
    onProgress?.(1, 'checking');
    return await api.post<T>(`${pkgUrl}/finish`);
  } catch (err) {
    // Tidy away the unfinished version (best effort).
    void api.delete(pkgUrl).catch(() => {});
    throw err;
  }
}
