/** Web Crypto helpers (the same API on Cloudflare Workers and Node). */

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(s: string) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** URL-safe random token with `bytes` bytes of entropy. */
export function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** 24-hex id: 4 bytes of time (sortable, like a MongoDB ObjectId) + 8 random bytes. */
export function newId(): string {
  const time = Math.floor(Date.now() / 1000).toString(16).padStart(8, '0');
  return time + hex(crypto.getRandomValues(new Uint8Array(8)));
}

export async function sha256(value: string | Uint8Array): Promise<string> {
  const data = typeof value === 'string' ? encoder.encode(value) : value;
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>)));
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

const hmacKeys = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string) {
  let key = hmacKeys.get(secret);
  if (!key) {
    key = crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    hmacKeys.set(secret, key);
  }
  return key;
}

export async function hmac(secret: string, value: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(value));
  return base64url(new Uint8Array(sig));
}

// ---------------------------------------------------------------------------
// Admin passwords: PBKDF2-SHA256. The iteration count is stored with each hash so it can be raised
// later. It is kept low enough to fit the Workers Free plan (10 ms of CPU per request); passwords
// must be 12+ characters and sign-in locks after repeated failures.
// ---------------------------------------------------------------------------

export const PASSWORD_ITERATIONS = 10_000;

async function pbkdf2(password: string, salt: Uint8Array, iterations: number, bytes: number) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as Uint8Array<ArrayBuffer>, iterations }, key, bytes * 8);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = PASSWORD_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await pbkdf2(password, salt, iterations, 32);
  return `pbkdf2$${iterations}$${base64(salt)}$${base64(key)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, saltB64, keyB64] = stored.split('$');
  const iterations = Number(n);
  if (algo !== 'pbkdf2' || !saltB64 || !keyB64 || !Number.isInteger(iterations) || iterations < 1 || iterations > 100_000) return false;
  const expected = fromBase64(keyB64);
  const key = await pbkdf2(password, fromBase64(saltB64), iterations, expected.length);
  return safeEqual(base64(key), base64(expected));
}

// ---------------------------------------------------------------------------
// Signed, expiring game links
// ---------------------------------------------------------------------------

/** Admin preview of any uploaded version. */
export function signPreview(secret: string, gameId: string, versionId: string, expiresAt: number) {
  return hmac(secret, `preview:${gameId}:${versionId}:${expiresAt}`);
}

export async function verifyPreview(secret: string, gameId: string, versionId: string, expiresAt: number, sig: string) {
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
  return safeEqual(await signPreview(secret, gameId, versionId, expiresAt), sig);
}

/** Game launch link (café-only mode). */
export function signLaunch(secret: string, gameId: string, versionId: string, expiresAt: number) {
  return hmac(secret, `launch:${gameId}:${versionId}:${expiresAt}`);
}

export async function verifyLaunch(secret: string, gameId: string, versionId: string, expiresAt: number, sig: string) {
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
  return safeEqual(await signLaunch(secret, gameId, versionId, expiresAt), sig);
}
