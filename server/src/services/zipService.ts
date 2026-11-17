import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import yauzl from 'yauzl';

/** Only static, browser-side asset types are accepted. No server-side scripts or executables. */
export const ALLOWED_EXTENSIONS = new Set([
  // documents & code that runs in the browser sandbox
  'html', 'htm', 'css', 'js', 'mjs', 'json', 'map', 'wasm', 'txt', 'xml', 'csv', 'md',
  // images
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp',
  // audio & video
  'mp3', 'ogg', 'oga', 'wav', 'm4a', 'aac', 'flac', 'mp4', 'webm', 'ogv',
  // fonts
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  // common game-engine data formats
  'glb', 'gltf', 'bin', 'atlas', 'fnt', 'tmx', 'tsx', 'ktx2', 'basis', 'data', 'pck', 'unityweb', 'br', 'gz',
]);

const IGNORED = [/^__MACOSX\//, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/i, /(^|\/)desktop\.ini$/i];

export interface ZipLimits {
  maxExtractedBytes: number;
  maxFileCount: number;
}

export interface ExtractResult {
  fileCount: number;
  extractedBytes: number;
  htmlFiles: string[];
  suggestedEntry: string | null;
  sha256: string;
  files: string[];
}

export class ZipValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipValidationError';
  }
}

/** Validates a path from inside an archive. Returns the normalized relative path or throws. */
export function sanitizeEntryPath(raw: string): string {
  if (raw.includes('\0')) throw new ZipValidationError('Archive contains an invalid file name.');
  if (raw.includes('\\')) throw new ZipValidationError(`Backslashes are not allowed in file paths: ${raw}`);
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) {
    throw new ZipValidationError(`Absolute paths are not allowed: ${raw}`);
  }
  const segments = raw.split('/');
  for (const seg of segments) {
    if (seg === '..' || seg === '.') throw new ZipValidationError(`Path traversal is not allowed: ${raw}`);
  }
  const clean = segments.filter(Boolean).join('/');
  if (!clean) throw new ZipValidationError('Archive contains an empty file name.');
  if (clean.length > 300) throw new ZipValidationError(`File path is too long: ${clean.slice(0, 60)}…`);
  // Characters that are unsafe in URLs or file systems.
  if (/[<>:"|?*\u0000-\u001f]/.test(clean)) throw new ZipValidationError(`Unsupported characters in file name: ${clean}`);
  return clean;
}

export function isIgnoredEntry(name: string): boolean {
  if (IGNORED.some((re) => re.test(name))) return true;
  // Hidden files/folders (.git, .env, .htaccess …) are never extracted or served.
  return name.split('/').some((seg) => seg.startsWith('.'));
}

function extensionOf(name: string) {
  const base = name.split('/').pop() ?? '';
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
}

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: true, validateEntrySizes: true, strictFileNames: true }, (err, zip) =>
      err ? reject(new ZipValidationError(`Not a valid ZIP archive (${err.message}).`)) : resolve(zip!),
    );
  });
}

async function hashFile(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

/**
 * Validates a game ZIP archive and extracts it into `destDir` (which must not exist yet / be empty).
 * Enforces: file count, actual decompressed size, path traversal, symlinks, encryption and an
 * extension allow-list. On failure, `destDir` is removed.
 */
export async function extractGameArchive(archivePath: string, destDir: string, limits: ZipLimits): Promise<ExtractResult> {
  const root = path.resolve(destDir);
  await fsp.mkdir(root, { recursive: true });
  try {
    const sha256 = await hashFile(archivePath);
    const zip = await openZip(archivePath);
    const files: string[] = [];
    let extractedBytes = 0;
    let declaredBytes = 0;
    const seen = new Set<string>();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        zip.close();
        reject(err);
      };
      zip.on('error', (err) => fail(new ZipValidationError(`Corrupted archive: ${err.message}`)));
      zip.on('end', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });
      zip.on('entry', (entry: yauzl.Entry) => {
        (async () => {
          const rawName = entry.fileName;
          if (rawName.endsWith('/')) return; // directory entry
          if (isIgnoredEntry(rawName)) return;
          const name = sanitizeEntryPath(rawName);

          const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (mode === 0o120000) throw new ZipValidationError(`Symbolic links are not allowed: ${name}`);
          if (entry.isEncrypted()) throw new ZipValidationError('Encrypted archives are not supported.');

          const ext = extensionOf(name);
          if (!ALLOWED_EXTENSIONS.has(ext)) {
            throw new ZipValidationError(`File type not allowed: ${name}. Only static web game assets can be uploaded.`);
          }
          const key = name.toLowerCase();
          if (seen.has(key)) throw new ZipValidationError(`Duplicate file in archive: ${name}`);
          seen.add(key);

          if (files.length + 1 > limits.maxFileCount) {
            throw new ZipValidationError(`Archive contains more than ${limits.maxFileCount} files.`);
          }
          declaredBytes += entry.uncompressedSize;
          if (declaredBytes > limits.maxExtractedBytes) {
            throw new ZipValidationError(
              `Extracted size exceeds the limit of ${Math.round(limits.maxExtractedBytes / 1024 / 1024)} MB.`,
            );
          }

          const target = path.resolve(root, ...name.split('/'));
          if (!target.startsWith(root + path.sep)) throw new ZipValidationError(`Path traversal is not allowed: ${name}`);
          await fsp.mkdir(path.dirname(target), { recursive: true });

          const readStream = await new Promise<NodeJS.ReadableStream>((res, rej) =>
            zip.openReadStream(entry, (err, stream) => (err ? rej(new ZipValidationError(err.message)) : res(stream!))),
          );
          const counter = new Transform({
            transform(chunk: Buffer, _enc, cb) {
              extractedBytes += chunk.length;
              if (extractedBytes > limits.maxExtractedBytes) {
                cb(new ZipValidationError('Extracted size exceeds the configured limit.'));
                return;
              }
              cb(null, chunk);
            },
          });
          await pipeline(readStream, counter, fs.createWriteStream(target, { flags: 'wx' }));
          files.push(name);
        })().then(
          () => {
            if (!settled) zip.readEntry();
          },
          fail,
        );
      });
      zip.readEntry();
    });

    if (files.length === 0) throw new ZipValidationError('The archive does not contain any files.');
    const htmlFiles = files
      .filter((f) => /\.html?$/i.test(f))
      .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
    if (htmlFiles.length === 0) throw new ZipValidationError('The archive must contain at least one HTML file.');
    const suggestedEntry =
      htmlFiles.find((f) => /(^|\/)index\.html?$/i.test(f) && f.split('/').length <= 2) ?? htmlFiles[0] ?? null;

    return { fileCount: files.length, extractedBytes, htmlFiles, suggestedEntry, sha256, files };
  } catch (err) {
    await fsp.rm(root, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}
