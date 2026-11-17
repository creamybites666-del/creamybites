import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { loadEnv, setEnv } from '../src/config/env.js';
import { connectDatabase } from '../src/config/db.js';
import { ensureStorageDirs } from '../src/services/storage.js';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const HARNESS_DIR = path.join(here, 'fixtures', 'protocol-harness');
export const APP_ORIGIN = 'http://app.test';
export const GAMES_ORIGIN = 'http://games.test';

export async function setupTestEnv(overrides: Record<string, string> = {}) {
  const mongo = await MongoMemoryServer.create();
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cb-test-'));
  const env = loadEnv({
    NODE_ENV: 'test',
    MONGODB_URI: mongo.getUri('cb-test'),
    SESSION_SECRET: 'test-secret-test-secret-test-secret-123',
    APP_ORIGIN,
    API_ORIGIN: APP_ORIGIN,
    GAMES_PUBLIC_ORIGIN: GAMES_ORIGIN,
    GAME_STORAGE_PATH: path.join(dir, 'games'),
    MEDIA_STORAGE_PATH: path.join(dir, 'media'),
    UPLOAD_STAGING_PATH: path.join(dir, 'staging'),
    ADMIN_BOOTSTRAP_TOKEN: 'bootstrap-token-for-tests-1234',
    MAX_GAME_ARCHIVE_MB: '5',
    MAX_GAME_EXTRACTED_MB: '5',
    MAX_GAME_FILE_COUNT: '50',
    ...overrides,
  } as NodeJS.ProcessEnv);
  setEnv(env);
  await ensureStorageDirs();
  await connectDatabase(env.MONGODB_URI);
  return {
    env,
    dir,
    async teardown() {
      await mongoose.disconnect();
      await mongo.stop();
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

/** Rewrites a same-length placeholder file name inside a ZIP to craft malicious archives. */
export async function patchZipName(file: string, from: string, to: string) {
  if (from.length !== to.length) throw new Error('names must have equal length');
  const buf = await fsp.readFile(file);
  const a = Buffer.from(from);
  const b = Buffer.from(to);
  let idx = buf.indexOf(a);
  let n = 0;
  while (idx !== -1) {
    b.copy(buf, idx);
    n++;
    idx = buf.indexOf(a, idx + a.length);
  }
  if (!n) throw new Error('placeholder not found');
  await fsp.writeFile(file, buf);
}
