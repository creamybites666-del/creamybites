import { HttpError, type Ctx } from './http.js';
import type { R2Bucket } from './platform.js';

/**
 * R2 storage layout (one bucket, binding BUCKET):
 *   games/<gameId>/<packageId>/<path>   uploaded game files
 *   media/<folder>/<name>-<width>.webp  thumbnails, menu and brand photos
 *   <uuid>.<ext>                        3D menu photos and models (see cloudflare/menu.mjs)
 */

export function requireBucket(ctx: Ctx): R2Bucket {
  if (!ctx.bucket) {
    throw new HttpError(503, 'storage_unavailable', 'File storage is not connected. Add the R2 bucket binding BUCKET (see docs/cloudflare.md).');
  }
  return ctx.bucket;
}

export const gamePrefix = (gameId: string, pkgId?: string) => (pkgId ? `games/${gameId}/${pkgId}/` : `games/${gameId}/`);

/** A relative path made only of safe segments, or null. */
export function safeRel(rel: string) {
  const parts = rel.split('/');
  if (!rel || rel.includes('\0') || rel.includes('\\') || parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.'))) return null;
  return rel;
}

export async function deletePrefix(bucket: R2Bucket, prefix: string) {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    const keys = page.objects.map((o) => o.key);
    if (keys.length) await bucket.delete(keys);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

export async function listPrefix(bucket: R2Bucket, prefix: string) {
  const out = new Map<string, number>();
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    for (const o of page.objects) out.set(o.key.slice(prefix.length), o.size);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out;
}

/**
 * Sends a stored file with ETag validation and single-range support (audio and video elements
 * use Range requests).
 */
export async function serveObject(
  req: Request,
  bucket: R2Bucket,
  key: string,
  opts: { contentType: string; cacheControl: string; headers?: Record<string, string> },
): Promise<Response | null> {
  const headers = new Headers(opts.headers);
  headers.set('Content-Type', opts.contentType);
  headers.set('Cache-Control', opts.cacheControl);
  headers.set('Accept-Ranges', 'bytes');
  const rangeHeader = req.headers.get('range');

  if (!rangeHeader) {
    const obj = req.method === 'HEAD' ? await bucket.head(key) : await bucket.get(key);
    if (!obj) return null;
    headers.set('ETag', obj.httpEtag);
    headers.set('Last-Modified', obj.uploaded.toUTCString());
    if (req.headers.get('if-none-match') === obj.httpEtag) {
      if ('body' in obj) await (obj as { body: ReadableStream }).body.cancel().catch(() => {});
      return new Response(null, { status: 304, headers });
    }
    headers.set('Content-Length', String(obj.size));
    return new Response(req.method === 'HEAD' || !('body' in obj) ? null : (obj as { body: ReadableStream }).body, { status: 200, headers });
  }

  const head = await bucket.head(key);
  if (!head) return null;
  headers.set('ETag', head.httpEtag);
  headers.set('Last-Modified', head.uploaded.toUTCString());
  const size = head.size;
  let range: { start: number; end: number } | undefined;
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : size - Number(m[2]);
    let end = m[1] && m[2] ? Number(m[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start <= end) range = { start, end };
  }
  if (!range) {
    headers.set('Content-Range', `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
  headers.set('Content-Length', String(range.end - range.start + 1));
  if (req.method === 'HEAD') return new Response(null, { status: 206, headers });
  const obj = await bucket.get(key, { range: { offset: range.start, length: range.end - range.start + 1 } });
  if (!obj) return null;
  return new Response(obj.body, { status: 206, headers });
}
