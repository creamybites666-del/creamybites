import fsp from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { randomToken } from './crypto.js';

/**
 * Local persistent storage. In production, mount GAME_STORAGE_PATH / MEDIA_STORAGE_PATH on a
 * persistent volume. The interface is intentionally small so an object-storage provider can be
 * added later (GAME_STORAGE_PROVIDER).
 */
export function packageDir(gameId: string, packageId: string) {
  return path.join(env().GAME_STORAGE_PATH, safeId(gameId), safeId(packageId));
}

export function gameDir(gameId: string) {
  return path.join(env().GAME_STORAGE_PATH, safeId(gameId));
}

export async function newStagingDir(prefix: string) {
  const dir = path.join(env().UPLOAD_STAGING_PATH, `${prefix}-${randomToken(9)}`);
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

export async function moveDir(from: string, to: string) {
  await fsp.mkdir(path.dirname(to), { recursive: true });
  try {
    await fsp.rename(from, to);
  } catch {
    // Different devices: copy then delete.
    await fsp.cp(from, to, { recursive: true, errorOnExist: true });
    await fsp.rm(from, { recursive: true, force: true });
  }
}

export async function removeDir(dir: string) {
  await fsp.rm(dir, { recursive: true, force: true });
}

export async function ensureStorageDirs() {
  const e = env();
  await Promise.all(
    [e.GAME_STORAGE_PATH, e.MEDIA_STORAGE_PATH, e.UPLOAD_STAGING_PATH].map((d) => fsp.mkdir(d, { recursive: true })),
  );
}

function safeId(id: string) {
  if (!/^[a-f0-9]{24}$/i.test(id)) throw new Error('Invalid storage id');
  return id;
}

export function gameLaunchPath(gameId: string, packageId: string, entryFile: string) {
  return `/g/${gameId}/${packageId}/${encodePath(entryFile)}`;
}

export function encodePath(p: string) {
  return p.split('/').map(encodeURIComponent).join('/');
}
