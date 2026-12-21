import { ZodError } from 'zod';
import type { Config } from './config.js';
import type { Bindings, D1Database, R2Bucket } from './platform.js';

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message?: string, details?: unknown) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) => new HttpError(400, 'bad_request', message, details);
export const notFound = (message = 'Not found') => new HttpError(404, 'not_found', message);
export const forbidden = (message = 'Forbidden') => new HttpError(403, 'forbidden', message);
export const unauthorized = (code = 'unauthorized', message = 'Authentication required') => new HttpError(401, code, message);
export const conflict = (message: string) => new HttpError(409, 'conflict', message);

export interface GuestRow {
  id: string;
  token_hash: string;
  nickname: string;
  avatar: string;
  hidden: number;
  last_active_at: number;
  created_at: number;
}

export interface AdminRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: string;
  failed_attempts: number;
  locked_until: number | null;
  last_login_at: number | null;
}

/** Everything a request handler needs. */
export interface Ctx {
  req: Request;
  url: URL;
  env: Bindings;
  cfg: Config;
  db: D1Database;
  bucket: R2Bucket | null;
  params: Record<string, string>;
  query: URLSearchParams;
  /** Response headers added to whatever the handler returns (cookies, caching). */
  headers: Headers;
  /** The visitor's address as Cloudflare saw it. */
  ip: string | null;
  /** Running on localhost (local development and tests). */
  local: boolean;
  guest: GuestRow | null;
  admin: AdminRow | null;
  waitUntil(promise: Promise<unknown>): void;
  body(): Promise<unknown>;
}

const JSON_LIMIT = 100 * 1024;

export async function readJson(req: Request, limit = JSON_LIMIT): Promise<unknown> {
  const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json' && !type.endsWith('+json')) return undefined;
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > limit) throw new HttpError(413, 'payload_too_large', 'Request body too large.');
  const text = await req.text();
  if (text.length > limit) throw new HttpError(413, 'payload_too_large', 'Request body too large.');
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'bad_json', 'Malformed JSON body.');
  }
}

export function send(ctx: Ctx, data: unknown, status = 200): Response {
  const res = Response.json(data, { status });
  ctx.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    res.headers.set(key, value);
  });
  for (const cookie of getSetCookies(ctx.headers)) res.headers.append('Set-Cookie', cookie);
  return res;
}

function getSetCookies(headers: Headers): string[] {
  const h = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof h.getSetCookie === 'function') return h.getSetCookie();
  const v = headers.get('set-cookie');
  return v ? [v] : [];
}

/** Adds the context's headers (cookies, caching) to a response built elsewhere. */
export function withHeaders(ctx: Ctx, res: Response): Response {
  const out = new Response(res.body, res);
  ctx.headers.forEach((value, key) => {
    if (key.toLowerCase() !== 'set-cookie') out.headers.set(key, value);
  });
  for (const cookie of getSetCookies(ctx.headers)) out.headers.append('Set-Cookie', cookie);
  return out;
}

export function errorResponse(err: unknown, method = '', path = ''): Response {
  if (err instanceof ZodError) {
    return Response.json(
      {
        error: 'validation_error',
        message: err.issues[0]?.message ?? 'Invalid input',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
      { status: 400 },
    );
  }
  if (err instanceof HttpError) {
    return Response.json({ error: err.code, message: err.message, details: err.details }, { status: err.status });
  }
  const message = err instanceof Error ? err.message : String(err);
  if (/UNIQUE constraint failed/i.test(message)) {
    return Response.json({ error: 'conflict', message: 'That value is already in use.' }, { status: 409 });
  }
  console.error(`[error] ${method} ${path}`, err);
  return Response.json({ error: 'server_error', message: 'Something went wrong. Please try again.' }, { status: 500 });
}

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get('cookie') ?? '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) {
      try {
        return decodeURIComponent(part.slice(i + 1));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export interface CookieOptions {
  maxAgeMs?: number;
  sameSite: 'Lax' | 'Strict';
}

export function setCookie(ctx: Ctx, name: string, value: string, opts: CookieOptions) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', `SameSite=${opts.sameSite}`];
  if (ctx.url.protocol === 'https:') parts.push('Secure');
  if (opts.maxAgeMs !== undefined) {
    parts.push(`Max-Age=${Math.floor(opts.maxAgeMs / 1000)}`);
    parts.push(`Expires=${new Date(Date.now() + opts.maxAgeMs).toUTCString()}`);
  }
  ctx.headers.append('Set-Cookie', parts.join('; '));
}

export function clearCookie(ctx: Ctx, name: string, sameSite: 'Lax' | 'Strict') {
  const parts = [`${name}=`, 'Path=/', 'HttpOnly', `SameSite=${sameSite}`, 'Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'];
  if (ctx.url.protocol === 'https:') parts.push('Secure');
  ctx.headers.append('Set-Cookie', parts.join('; '));
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

export type Handler = (ctx: Ctx) => Promise<Response> | Response;
export type Guard = (ctx: Ctx) => Promise<void> | void;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  guards: Guard[];
  handler: Handler;
}

export class Router {
  private routes: Route[] = [];

  add(method: string, path: string, guards: Guard[], handler: Handler) {
    const keys: string[] = [];
    const source = path
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          keys.push(seg.slice(1));
          return '([^/]+)';
        }
        // "*name" (last segment only) matches the rest of the path, slashes included.
        if (seg.startsWith('*')) {
          keys.push(seg.slice(1));
          return '(.+)';
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    this.routes.push({ method, pattern: new RegExp(`^${source}/?$`), keys, guards, handler });
    return this;
  }

  get(path: string, ...fns: [...Guard[], Handler]) {
    return this.add('GET', path, fns.slice(0, -1) as Guard[], fns.at(-1) as Handler);
  }
  post(path: string, ...fns: [...Guard[], Handler]) {
    return this.add('POST', path, fns.slice(0, -1) as Guard[], fns.at(-1) as Handler);
  }
  put(path: string, ...fns: [...Guard[], Handler]) {
    return this.add('PUT', path, fns.slice(0, -1) as Guard[], fns.at(-1) as Handler);
  }
  patch(path: string, ...fns: [...Guard[], Handler]) {
    return this.add('PATCH', path, fns.slice(0, -1) as Guard[], fns.at(-1) as Handler);
  }
  delete(path: string, ...fns: [...Guard[], Handler]) {
    return this.add('DELETE', path, fns.slice(0, -1) as Guard[], fns.at(-1) as Handler);
  }

  match(method: string, pathname: string): { route: Route; params: Record<string, string> } | null {
    const m = method === 'HEAD' ? 'GET' : method;
    for (const route of this.routes) {
      if (route.method !== m) continue;
      const hit = route.pattern.exec(pathname);
      if (!hit) continue;
      const params: Record<string, string> = {};
      try {
        route.keys.forEach((k, i) => (params[k] = decodeURIComponent(hit[i + 1]!)));
      } catch {
        return null;
      }
      return { route, params };
    }
    return null;
  }
}
