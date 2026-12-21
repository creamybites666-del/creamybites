import { HttpError } from './http.js';
import type { D1Database, R2Bucket, R2HTTPMetadata, R2Object, R2ObjectBody, R2Range } from './platform.js';

/**
 * File storage inside the D1 database, used when no R2 bucket is connected (R2 needs a payment
 * card on the Cloudflare account; D1 does not). It behaves like the parts of R2 the app uses:
 * head, get (with byte ranges), put, delete and list.
 *
 *   files       one row per file: key, size, type, upload time, etag
 *   file_parts  the file's bytes in pieces of 1 MB, as base64 text
 *
 * D1 allows at most 2 MB per row, so files are split into pieces. Each piece is one query, and a
 * request on the Workers Free plan may run 50 queries, so files are limited to MAX_FILE_BYTES.
 * Base64 text (not BLOB) because D1 hands BLOBs back as arrays of numbers, which is slow.
 */

export const PART_BYTES = 1_000_000;
export const MAX_FILE_BYTES = 32 * 1024 * 1024;

const ready = new WeakMap<D1Database, Promise<unknown>>();

function init(db: D1Database) {
  let p = ready.get(db);
  if (!p) {
    p = db
      .batch(
        [
          `CREATE TABLE IF NOT EXISTS files (
            key TEXT PRIMARY KEY, size INTEGER NOT NULL, parts INTEGER NOT NULL, etag TEXT NOT NULL,
            uploaded INTEGER NOT NULL, content_type TEXT, cache_control TEXT, custom TEXT)`,
          `CREATE TABLE IF NOT EXISTS file_parts (key TEXT NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (key, idx))`,
        ].map((q) => db.prepare(q)),
      )
      .catch((err) => {
        ready.delete(db);
        throw err;
      });
    ready.set(db, p);
  }
  return p;
}

// --------------------------------------------------------------------------- base64

type B64Array = Uint8Array & { toBase64?: () => string };
type B64Ctor = { fromBase64?: (s: string) => Uint8Array };
type NodeBuffer = { from(a: ArrayBufferLike | string, b?: number | string, c?: number): Uint8Array & { toString(enc: string): string } };
const NodeBuf = (globalThis as unknown as { Buffer?: NodeBuffer }).Buffer;

export function toBase64(bytes: Uint8Array): string {
  const native = (bytes as B64Array).toBase64;
  if (typeof native === 'function') return native.call(bytes);
  if (NodeBuf) return NodeBuf.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(text: string): Uint8Array {
  const native = (Uint8Array as unknown as B64Ctor).fromBase64;
  if (typeof native === 'function') return native(text);
  if (NodeBuf) return new Uint8Array(NodeBuf.from(text, 'base64'));
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// --------------------------------------------------------------------------- helpers

interface Row {
  key: string;
  size: number;
  parts: number;
  etag: string;
  uploaded: number;
  content_type: string | null;
  cache_control: string | null;
  custom: string | null;
}

function toObject(r: Row): R2Object {
  const httpMetadata: R2HTTPMetadata = {};
  if (r.content_type) httpMetadata.contentType = r.content_type;
  if (r.cache_control) httpMetadata.cacheControl = r.cache_control;
  return {
    key: r.key,
    size: Number(r.size),
    etag: r.etag,
    httpEtag: `"${r.etag}"`,
    uploaded: new Date(Number(r.uploaded)),
    httpMetadata,
    customMetadata: r.custom ? (JSON.parse(r.custom) as Record<string, string>) : {},
  };
}

/** Splits any put() value into pieces of PART_BYTES, reading streams as they arrive. */
async function* pieces(value: unknown): AsyncGenerator<Uint8Array> {
  if (value === null || value === undefined) return;
  let stream: ReadableStream<Uint8Array>;
  if (value instanceof ReadableStream) stream = value as ReadableStream<Uint8Array>;
  else if (typeof value === 'string') stream = new Blob([value]).stream();
  else if (value instanceof Blob) stream = value.stream();
  else if (value instanceof ArrayBuffer) stream = new Blob([value]).stream();
  else if (ArrayBuffer.isView(value)) stream = new Blob([new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice()]).stream();
  else throw new TypeError('Unsupported file value.');

  const reader = stream.getReader();
  let buf = new Uint8Array(PART_BYTES);
  let fill = 0;
  for (;;) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    let off = 0;
    while (off < chunk.length) {
      const n = Math.min(PART_BYTES - fill, chunk.length - off);
      buf.set(chunk.subarray(off, off + n), fill);
      fill += n;
      off += n;
      if (fill === PART_BYTES) {
        yield buf;
        buf = new Uint8Array(PART_BYTES);
        fill = 0;
      }
    }
  }
  if (fill > 0) yield buf.subarray(0, fill);
}

function resolveRange(range: R2Range | Headers | undefined, size: number) {
  if (!range || range instanceof Headers) return { start: 0, end: size - 1 };
  if ('suffix' in range && range.suffix !== undefined) return { start: Math.max(0, size - range.suffix), end: size - 1 };
  const r = range as { offset?: number; length?: number };
  const start = Math.min(r.offset ?? 0, size);
  const end = r.length === undefined ? size - 1 : Math.min(size - 1, start + r.length - 1);
  return { start, end };
}

function randomTag() {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
}

// --------------------------------------------------------------------------- bucket

export function d1Bucket(db: D1Database): R2Bucket & { kind: 'd1' } {
  const meta = (key: string) => db.prepare('SELECT * FROM files WHERE key = ?').bind(key).first<Row>();
  const part = async (key: string, idx: number) => {
    const row = await db.prepare('SELECT data FROM file_parts WHERE key = ? AND idx = ?').bind(key, idx).first<{ data: string }>();
    return row ? fromBase64(row.data) : new Uint8Array(0);
  };
  const removeOne = (key: string) =>
    db.batch([db.prepare('DELETE FROM files WHERE key = ?').bind(key), db.prepare('DELETE FROM file_parts WHERE key = ?').bind(key)]);

  return {
    kind: 'd1',

    async head(key) {
      await init(db);
      const row = await meta(key);
      return row ? toObject(row) : null;
    },

    async get(key, options) {
      await init(db);
      const row = await meta(key);
      if (!row) return null;
      const obj = toObject(row);
      const { start, end } = resolveRange(options?.range, obj.size);
      const first = Math.floor(start / PART_BYTES);
      const last = end < start ? first - 1 : Math.floor(end / PART_BYTES);
      let idx = first;
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (idx > last) return controller.close();
          const bytes = await part(key, idx);
          const base = idx * PART_BYTES;
          const from = Math.max(0, start - base);
          const to = Math.min(bytes.length, end - base + 1);
          idx++;
          if (to > from) controller.enqueue(bytes.subarray(from, to));
          if (idx > last) controller.close();
        },
      });
      const out: R2ObjectBody = {
        ...obj,
        range: { offset: start, length: Math.max(0, end - start + 1) },
        body,
        arrayBuffer: () => new Response(body).arrayBuffer(),
      };
      return out;
    },

    async put(key, value, options) {
      await init(db);
      await removeOne(key);
      let size = 0;
      let idx = 0;
      try {
        for await (const bytes of pieces(value)) {
          size += bytes.length;
          if (size > MAX_FILE_BYTES) {
            throw new HttpError(413, 'file_too_large', `Files can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
          }
          await db.prepare('INSERT INTO file_parts (key, idx, data) VALUES (?, ?, ?)').bind(key, idx++, toBase64(bytes)).run();
        }
        const row: Row = {
          key,
          size,
          parts: idx,
          etag: randomTag(),
          uploaded: Date.now(),
          content_type: options?.httpMetadata?.contentType ?? null,
          cache_control: options?.httpMetadata?.cacheControl ?? null,
          custom: options?.customMetadata ? JSON.stringify(options.customMetadata) : null,
        };
        await db
          .prepare('INSERT INTO files (key, size, parts, etag, uploaded, content_type, cache_control, custom) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(row.key, row.size, row.parts, row.etag, row.uploaded, row.content_type, row.cache_control, row.custom)
          .run();
        return toObject(row);
      } catch (err) {
        await removeOne(key).catch(() => {});
        throw err;
      }
    },

    async delete(keys) {
      await init(db);
      const list = Array.isArray(keys) ? keys : [keys];
      for (let i = 0; i < list.length; i += 50) {
        const group = list.slice(i, i + 50);
        const marks = group.map(() => '?').join(', ');
        await db.batch([
          db.prepare(`DELETE FROM files WHERE key IN (${marks})`).bind(...group),
          db.prepare(`DELETE FROM file_parts WHERE key IN (${marks})`).bind(...group),
        ]);
      }
    },

    async list(options) {
      await init(db);
      const prefix = options?.prefix ?? '';
      const limit = Math.max(1, Math.min(options?.limit ?? 1000, 1000));
      const after = options?.cursor ?? '';
      const { results } = await db
        .prepare('SELECT * FROM files WHERE key >= ? AND key < ? AND key > ? ORDER BY key LIMIT ?')
        .bind(prefix, prefix + '\u{10FFFF}', after, limit + 1)
        .all<Row>();
      const truncated = results.length > limit;
      const objects = results.slice(0, limit).map(toObject);
      return { objects, truncated, cursor: truncated ? objects[objects.length - 1]!.key : undefined };
    },
  };
}
