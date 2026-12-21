/**
 * Local stand-ins for the Cloudflare pieces the Worker uses, so it runs in plain Node for tests and
 * local development: D1 (node:sqlite), R2 (memory or a folder) and static assets (a folder).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import type { D1Database, D1PreparedStatement, D1Result, ExecutionContext, Fetcher, R2Bucket, R2HTTPMetadata, R2Object, R2ObjectBody, R2Range } from '../platform.js';

// ---------------------------------------------------------------------------
// D1
// ---------------------------------------------------------------------------

type Value = null | number | bigint | string | Uint8Array;

function toValue(v: unknown): Value {
  if (v === undefined) throw new Error('D1_TYPE_ERROR: Type undefined is not supported');
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return v as Value;
}

export function createD1(file = ':memory:'): D1Database & { raw: DatabaseSync } {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL');

  const exec = (sql: string, values: Value[]): D1Result => {
    const s = raw.prepare(sql);
    if (s.columns().length > 0) {
      const results = s.all(...values) as Record<string, unknown>[];
      return { results, success: true, meta: { changes: 0 } };
    }
    const info = s.run(...values);
    return { results: [], success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  };

  class Stmt implements D1PreparedStatement {
    constructor(
      readonly sql: string,
      readonly values: Value[] = [],
    ) {}
    bind(...values: unknown[]) {
      return new Stmt(this.sql, values.map(toValue));
    }
    async first<T>(column?: string): Promise<T | null> {
      const row = exec(this.sql, this.values).results[0] as Record<string, unknown> | undefined;
      if (!row) return null;
      return (column ? row[column] : row) as T;
    }
    async all<T>(): Promise<D1Result<T>> {
      return exec(this.sql, this.values) as D1Result<T>;
    }
    async run() {
      return exec(this.sql, this.values);
    }
  }

  return {
    raw,
    prepare: (sql: string) => new Stmt(sql),
    async batch<T>(statements: D1PreparedStatement[]) {
      raw.exec('BEGIN');
      try {
        const out = (statements as Stmt[]).map((s) => exec(s.sql, s.values));
        raw.exec('COMMIT');
        return out as D1Result<T>[];
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// R2
// ---------------------------------------------------------------------------

interface Stored {
  bytes: Uint8Array;
  httpMetadata: R2HTTPMetadata;
  uploaded: Date;
  etag: string;
}

async function toBytes(value: unknown): Promise<Uint8Array> {
  if (value === null || value === undefined) return new Uint8Array(0);
  if (typeof value === 'string') return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  if (value instanceof Blob) return new Uint8Array(await value.arrayBuffer());
  if (value instanceof ReadableStream) return new Uint8Array(await new Response(value).arrayBuffer());
  throw new Error('Unsupported R2 value');
}

/** An R2 bucket kept in memory, or in a folder when `dir` is given (survives restarts). */
export function createR2(dir?: string): R2Bucket & { keys(): string[] } {
  const mem = new Map<string, Stored>();
  const metaFile = (key: string) => path.join(dir!, '.meta', encodeURIComponent(key) + '.json');
  const dataFile = (key: string) => path.join(dir!, 'data', encodeURIComponent(key));

  if (dir) {
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.meta'), { recursive: true });
    for (const name of fs.readdirSync(path.join(dir, 'data'))) {
      const key = decodeURIComponent(name);
      try {
        const meta = JSON.parse(fs.readFileSync(metaFile(key), 'utf8'));
        mem.set(key, { bytes: fs.readFileSync(dataFile(key)), httpMetadata: meta.httpMetadata ?? {}, uploaded: new Date(meta.uploaded), etag: meta.etag });
      } catch {
        /* skip broken entries */
      }
    }
  }

  const objectOf = (key: string, s: Stored, range?: R2Object['range']): R2Object => ({
    key,
    size: s.bytes.byteLength,
    etag: s.etag,
    httpEtag: `"${s.etag}"`,
    uploaded: s.uploaded,
    httpMetadata: { ...s.httpMetadata },
    range,
  });

  return {
    keys: () => [...mem.keys()].sort(),
    async head(key) {
      const s = mem.get(key);
      return s ? objectOf(key, s) : null;
    },
    async get(key, options) {
      const s = mem.get(key);
      if (!s) return null;
      let bytes = s.bytes;
      let range: R2Object['range'];
      const r = options?.range as R2Range | undefined;
      if (r && !(r instanceof Headers)) {
        const size = s.bytes.byteLength;
        let offset = 0;
        let length = size;
        if ('suffix' in r && r.suffix !== undefined) {
          offset = Math.max(0, size - r.suffix);
          length = size - offset;
        } else {
          offset = (r as { offset?: number }).offset ?? 0;
          length = (r as { length?: number }).length ?? size - offset;
        }
        bytes = s.bytes.slice(offset, offset + length);
        range = { offset, length: bytes.byteLength };
      }
      const copy = bytes.slice();
      const body: R2ObjectBody = {
        ...objectOf(key, s, range),
        body: new Blob([copy]).stream() as ReadableStream<Uint8Array>,
        arrayBuffer: async () => copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength) as ArrayBuffer,
      };
      return body;
    },
    async put(key, value, options) {
      const bytes = await toBytes(value);
      const stored: Stored = {
        bytes,
        httpMetadata: options?.httpMetadata ?? {},
        uploaded: new Date(),
        etag: createHash('md5').update(bytes).digest('hex'),
      };
      mem.set(key, stored);
      if (dir) {
        fs.writeFileSync(dataFile(key), bytes);
        fs.writeFileSync(metaFile(key), JSON.stringify({ httpMetadata: stored.httpMetadata, uploaded: stored.uploaded, etag: stored.etag }));
      }
      return objectOf(key, stored);
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        mem.delete(key);
        if (dir) {
          fs.rmSync(dataFile(key), { force: true });
          fs.rmSync(metaFile(key), { force: true });
        }
      }
    },
    async list(options) {
      const prefix = options?.prefix ?? '';
      const limit = Math.min(options?.limit ?? 1000, 1000);
      const all = [...mem.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = options?.cursor ? Number(options.cursor) : 0;
      const page = all.slice(start, start + limit);
      const truncated = start + limit < all.length;
      return { objects: page.map((k) => objectOf(k, mem.get(k)!)), truncated, cursor: truncated ? String(start + limit) : undefined };
    },
  };
}

// ---------------------------------------------------------------------------
// Static assets (the built site in dist/cloudflare)
// ---------------------------------------------------------------------------

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  woff: 'font/woff',
  txt: 'text/plain; charset=utf-8',
  wasm: 'application/wasm',
  glb: 'model/gltf-binary',
  usdz: 'model/vnd.usdz+zip',
  mind: 'application/octet-stream',
};

/** Serves files from a folder like Cloudflare's asset binding with html_handling "none". */
export function createAssets(dir: string): Fetcher {
  const root = path.resolve(dir);
  return {
    async fetch(input) {
      const url = new URL(input instanceof Request ? input.url : String(input));
      let rel: string;
      try {
        rel = decodeURIComponent(url.pathname);
      } catch {
        return new Response('Not found', { status: 404 });
      }
      const file = path.resolve(root, '.' + rel);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        return new Response('Not found', { status: 404 });
      }
      const ext = path.extname(file).slice(1).toLowerCase();
      return new Response(fs.readFileSync(file), {
        headers: { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', ETag: `"${fs.statSync(file).mtimeMs}"` },
      });
    },
  };
}

/** Background work is awaited at the end of each request in tests (like Cloudflare keeps it alive). */
export function createExecutionContext(): ExecutionContext & { settle(): Promise<void> } {
  const pending: Promise<unknown>[] = [];
  return {
    waitUntil: (p) => void pending.push(p.catch(() => {})),
    async settle() {
      while (pending.length) await pending.shift();
    },
  };
}
