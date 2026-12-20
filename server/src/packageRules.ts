/**
 * Rules for game packages. Shared by the admin page (which unzips the .zip in the browser) and the
 * Worker (which checks the file list again and stores the files in R2). No dependencies.
 */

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

export class PackageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PackageError';
  }
}

/** Validates a path from inside an archive. Returns the normalized relative path or throws. */
export function sanitizeEntryPath(raw: string): string {
  if (raw.includes('\0')) throw new PackageError('Archive contains an invalid file name.');
  if (raw.includes('\\')) throw new PackageError(`Backslashes are not allowed in file paths: ${raw}`);
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) throw new PackageError(`Absolute paths are not allowed: ${raw}`);
  const segments = raw.split('/');
  for (const seg of segments) {
    if (seg === '..' || seg === '.') throw new PackageError(`Path traversal is not allowed: ${raw}`);
  }
  const clean = segments.filter(Boolean).join('/');
  if (!clean) throw new PackageError('Archive contains an empty file name.');
  if (clean.length > 300) throw new PackageError(`File path is too long: ${clean.slice(0, 60)}…`);
  // Characters that are unsafe in URLs or file systems.
  if (/[<>:"|?*\u0000-\u001f]/.test(clean)) throw new PackageError(`Unsupported characters in file name: ${clean}`);
  return clean;
}

export function isIgnoredEntry(name: string): boolean {
  if (IGNORED.some((re) => re.test(name))) return true;
  // Hidden files/folders (.git, .env, .htaccess …) are never extracted or served.
  return name.split('/').some((seg) => seg.startsWith('.'));
}

export function extensionOf(name: string) {
  const base = name.split('/').pop() ?? '';
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
}

export interface PackageLimits {
  maxExtractedBytes: number;
  maxFileCount: number;
  maxFileBytes: number;
}

export interface ManifestFile {
  path: string;
  size: number;
}

export interface CheckedManifest {
  files: ManifestFile[];
  fileCount: number;
  extractedBytes: number;
  htmlFiles: string[];
  suggestedEntry: string | null;
}

const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);

/** Checks one file of a package. Returns its clean path, or throws. */
export function checkFile(rawPath: string, size: number, limits: PackageLimits): string {
  const name = sanitizeEntryPath(rawPath);
  if (isIgnoredEntry(name)) throw new PackageError(`Hidden or system files are not allowed: ${name}`);
  if (!ALLOWED_EXTENSIONS.has(extensionOf(name))) {
    throw new PackageError(`File type not allowed: ${name}. Only static web game assets can be uploaded.`);
  }
  if (!Number.isSafeInteger(size) || size < 0) throw new PackageError(`Invalid file size: ${name}`);
  if (size > limits.maxFileBytes) throw new PackageError(`${name} is larger than ${mb(limits.maxFileBytes)} MB.`);
  return name;
}

/** Checks a whole package's file list: types, paths, duplicates, counts and sizes. */
export function checkManifest(files: ManifestFile[], limits: PackageLimits): CheckedManifest {
  if (!files.length) throw new PackageError('The archive does not contain any files.');
  if (files.length > limits.maxFileCount) throw new PackageError(`Archive contains more than ${limits.maxFileCount} files.`);
  const seen = new Set<string>();
  const out: ManifestFile[] = [];
  let extractedBytes = 0;
  for (const f of files) {
    const name = checkFile(f.path, f.size, limits);
    if (name !== f.path) throw new PackageError(`Unsupported file path: ${f.path}`);
    const key = name.toLowerCase();
    if (seen.has(key)) throw new PackageError(`Duplicate file in archive: ${name}`);
    seen.add(key);
    extractedBytes += f.size;
    if (extractedBytes > limits.maxExtractedBytes) {
      throw new PackageError(`Extracted size exceeds the limit of ${mb(limits.maxExtractedBytes)} MB.`);
    }
    out.push({ path: name, size: f.size });
  }
  const htmlFiles = out
    .map((f) => f.path)
    .filter((f) => /\.html?$/i.test(f))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  if (htmlFiles.length === 0) throw new PackageError('The archive must contain at least one HTML file.');
  const suggestedEntry = htmlFiles.find((f) => /(^|\/)index\.html?$/i.test(f) && f.split('/').length <= 2) ?? htmlFiles[0] ?? null;
  return { files: out, fileCount: out.length, extractedBytes, htmlFiles, suggestedEntry };
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  wasm: 'application/wasm',
  txt: 'text/plain; charset=utf-8',
  xml: 'application/xml',
  csv: 'text/csv; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  tmx: 'application/xml',
  tsx: 'application/xml',
  atlas: 'text/plain; charset=utf-8',
  fnt: 'text/plain; charset=utf-8',
  ktx2: 'image/ktx2',
};

export function contentTypeOf(name: string) {
  return TYPES[extensionOf(name)] ?? 'application/octet-stream';
}
