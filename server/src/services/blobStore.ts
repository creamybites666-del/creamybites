import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { gameDir, moveDir, packageDir, removeDir } from './storage.js';

/**
 * Where uploaded game files and images live.
 *  - local:  on disk (GAME_STORAGE_PATH / MEDIA_STORAGE_PATH) — needs a persistent disk in production.
 *  - gridfs: inside MongoDB (GridFS) — survives redeploys and restarts on hosts with ephemeral disks
 *            such as Render's free tier.
 */
export interface StoredFile {
  size: number;
  modified: Date;
  etag: string;
  /** Opens the file, optionally a byte range [start, end] (inclusive). */
  open(range?: { start: number; end: number }): Readable;
}

export interface BlobStore {
  readonly kind: 'local' | 'gridfs';
  /** Moves an extracted, validated package from the staging folder into permanent storage. */
  putPackage(gameId: string, pkgId: string, stagingDir: string, files: string[]): Promise<void>;
  removePackage(gameId: string, pkgId: string): Promise<void>;
  removeGame(gameId: string): Promise<void>;
  getGameFile(gameId: string, pkgId: string, rel: string): Promise<StoredFile | null>;
  putMedia(rel: string, data: Buffer): Promise<void>;
  deleteMedia(rel: string): Promise<void>;
  getMedia(rel: string): Promise<StoredFile | null>;
}

function safeRel(rel: string) {
  const parts = rel.split('/');
  if (!rel || rel.includes('\0') || rel.includes('\\') || parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.'))) return null;
  return parts;
}

// ---------------------------------------------------------------------------
// Local disk
// ---------------------------------------------------------------------------

async function statFile(root: string, parts: string[]): Promise<StoredFile | null> {
  const file = path.resolve(root, ...parts);
  if (!file.startsWith(path.resolve(root) + path.sep)) return null;
  const st = await fsp.stat(file).catch(() => null);
  if (!st?.isFile()) return null;
  return {
    size: st.size,
    modified: st.mtime,
    etag: `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`,
    open: (range) => fs.createReadStream(file, range ? { start: range.start, end: range.end } : undefined),
  };
}

const localStore: BlobStore = {
  kind: 'local',
  async putPackage(gameId, pkgId, stagingDir) {
    await moveDir(stagingDir, packageDir(gameId, pkgId));
  },
  async removePackage(gameId, pkgId) {
    await removeDir(packageDir(gameId, pkgId));
  },
  async removeGame(gameId) {
    await removeDir(gameDir(gameId));
  },
  async getGameFile(gameId, pkgId, rel) {
    const parts = safeRel(rel);
    if (!parts) return null;
    let root: string;
    try {
      root = packageDir(gameId, pkgId);
    } catch {
      return null;
    }
    return statFile(root, parts);
  },
  async putMedia(rel, data) {
    const parts = safeRel(rel);
    if (!parts) throw new Error('Invalid media path');
    const file = path.join(env().MEDIA_STORAGE_PATH, ...parts);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, data);
  },
  async deleteMedia(rel) {
    const parts = safeRel(rel);
    if (!parts) return;
    await fsp.rm(path.join(env().MEDIA_STORAGE_PATH, ...parts), { force: true }).catch(() => {});
  },
  async getMedia(rel) {
    const parts = safeRel(rel);
    return parts ? statFile(env().MEDIA_STORAGE_PATH, parts) : null;
  },
};

// ---------------------------------------------------------------------------
// MongoDB GridFS
// ---------------------------------------------------------------------------

type Bucket = InstanceType<typeof mongoose.mongo.GridFSBucket>;
const buckets = new Map<string, Bucket>();

function bucket(name: 'gamefiles' | 'media'): Bucket {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected');
  let b = buckets.get(name);
  if (!b) {
    b = new mongoose.mongo.GridFSBucket(db, { bucketName: name, chunkSizeBytes: 255 * 1024 });
    buckets.set(name, b);
  }
  return b;
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function gridGet(name: 'gamefiles' | 'media', filename: string): Promise<StoredFile | null> {
  const b = bucket(name);
  const [doc] = await b.find({ filename }).sort({ uploadDate: -1 }).limit(1).toArray();
  if (!doc) return null;
  return {
    size: doc.length,
    modified: doc.uploadDate,
    etag: `"${String(doc._id)}"`,
    open: (range) => b.openDownloadStream(doc._id, range ? { start: range.start, end: range.end + 1 } : undefined),
  };
}

async function gridPut(name: 'gamefiles' | 'media', filename: string, source: Readable | Buffer) {
  const b = bucket(name);
  // Replace any previous file with the same name.
  for (const old of await b.find({ filename }).toArray()) await b.delete(old._id).catch(() => {});
  const upload = b.openUploadStream(filename);
  if (Buffer.isBuffer(source)) {
    await new Promise<void>((resolve, reject) => {
      upload.once('finish', () => resolve());
      upload.once('error', reject);
      upload.end(source);
    });
  } else {
    await pipeline(source, upload);
  }
}

async function gridDeletePrefix(name: 'gamefiles' | 'media', prefix: string) {
  const b = bucket(name);
  const docs = await b.find({ filename: { $regex: `^${escapeRegex(prefix)}` } }, { projection: { _id: 1 } }).toArray();
  for (const d of docs) await b.delete(d._id).catch(() => {});
}

const gridStore: BlobStore = {
  kind: 'gridfs',
  async putPackage(gameId, pkgId, stagingDir, files) {
    try {
      for (const rel of files) {
        const parts = safeRel(rel);
        if (!parts) continue;
        await gridPut('gamefiles', `${gameId}/${pkgId}/${rel}`, fs.createReadStream(path.join(stagingDir, ...parts)));
      }
    } catch (err) {
      await gridDeletePrefix('gamefiles', `${gameId}/${pkgId}/`);
      throw err;
    } finally {
      await removeDir(stagingDir);
    }
  },
  removePackage: (gameId, pkgId) => gridDeletePrefix('gamefiles', `${gameId}/${pkgId}/`),
  removeGame: (gameId) => gridDeletePrefix('gamefiles', `${gameId}/`),
  async getGameFile(gameId, pkgId, rel) {
    if (!safeRel(rel) || !/^[a-f0-9]{24}$/.test(gameId) || !/^[a-f0-9]{24}$/.test(pkgId)) return null;
    return gridGet('gamefiles', `${gameId}/${pkgId}/${rel}`);
  },
  async putMedia(rel, data) {
    if (!safeRel(rel)) throw new Error('Invalid media path');
    await gridPut('media', rel, data);
  },
  async deleteMedia(rel) {
    if (!safeRel(rel)) return;
    await gridDeletePrefix('media', rel);
  },
  async getMedia(rel) {
    return safeRel(rel) ? gridGet('media', rel) : null;
  },
};

export function blobStore(): BlobStore {
  return env().GAME_STORAGE_PROVIDER === 'gridfs' ? gridStore : localStore;
}

/**
 * Streams a stored file with ETag / Last-Modified validation and single-range support
 * (audio and video elements use Range requests).
 */
export async function sendStoredFile(
  req: import('express').Request,
  res: import('express').Response,
  file: StoredFile,
  filename: string,
  cacheControl: string,
) {
  res.type(path.extname(filename) || 'application/octet-stream');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', file.etag);
  res.setHeader('Last-Modified', file.modified.toUTCString());
  res.setHeader('Accept-Ranges', 'bytes');
  if (req.headers['if-none-match'] === file.etag) {
    res.status(304).end();
    return;
  }
  let range: { start: number; end: number } | undefined;
  const header = req.headers.range;
  if (header) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(header);
    if (m && (m[1] || m[2])) {
      let start = m[1] ? Number(m[1]) : file.size - Number(m[2]);
      let end = m[1] && m[2] ? Number(m[2]) : file.size - 1;
      start = Math.max(0, start);
      end = Math.min(file.size - 1, end);
      if (start <= end) range = { start, end };
    }
    if (!range) {
      res.status(416).setHeader('Content-Range', `bytes */${file.size}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${file.size}`);
  }
  res.setHeader('Content-Length', String(range ? range.end - range.start + 1 : file.size));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  try {
    await pipeline(file.open(range), res);
  } catch {
    if (!res.headersSent) res.status(500).end();
    else res.destroy();
  }
}
