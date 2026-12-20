/**
 * The small part of the Cloudflare Workers platform this app uses (D1, R2, static assets).
 * Written out here so the same code runs on Cloudflare and in the local Node shims (src/dev).
 */

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: { changes?: number; last_row_id?: number; [key: string]: unknown };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export interface R2HTTPMetadata {
  contentType?: string;
  cacheControl?: string;
}

export interface R2Object {
  key: string;
  size: number;
  etag: string;
  httpEtag: string;
  uploaded: Date;
  httpMetadata?: R2HTTPMetadata;
  customMetadata?: Record<string, string>;
  range?: { offset?: number; length?: number; suffix?: number };
}

export interface R2ObjectBody extends R2Object {
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type R2Range = { offset: number; length?: number } | { offset?: number; length: number } | { suffix: number };

export interface R2Bucket {
  head(key: string): Promise<R2Object | null>;
  get(key: string, options?: { range?: R2Range | Headers }): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
    options?: { httpMetadata?: R2HTTPMetadata; customMetadata?: Record<string, string> },
  ): Promise<R2Object | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{ objects: R2Object[]; truncated: boolean; cursor?: string }>;
}

export interface Fetcher {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

/** Worker bindings and settings (wrangler.jsonc "vars", secrets and bindings). */
export interface Bindings {
  DB: D1Database;
  /** Game files, uploaded photos and 3D menu media. */
  BUCKET?: R2Bucket;
  ASSETS: Fetcher;
  /** Signs game links and admin previews. At least 32 characters. Secret. */
  SESSION_SECRET?: string;
  /** Lets the first admin account be created at /admin. Secret. */
  ADMIN_BOOTSTRAP_TOKEN?: string;
  APP_TIMEZONE?: string;
  BLOCKED_NICKNAME_WORDS?: string;
  MAX_GAME_EXTRACTED_MB?: string;
  MAX_GAME_FILE_COUNT?: string;
  MAX_GAME_FILE_MB?: string;
  MAX_IMAGE_UPLOAD_MB?: string;
  /** "1" switches the rate limits off (automated tests only). */
  DISABLE_RATE_LIMITS?: string;
  MENU_ADMIN_PASSWORD?: string;
  MENU_ADMIN_USERNAME?: string;
}
