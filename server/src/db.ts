import type { D1Database, D1PreparedStatement } from './platform.js';
import type { ImageAsset } from './constants.js';

/**
 * D1 (SQLite) tables. Created on first use, so a fresh deploy needs no migration step.
 * Times are stored as milliseconds since 1970; booleans as 0/1; lists and objects as JSON text.
 */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    short_description TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', instructions TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'arcade', thumbnail TEXT, orientation TEXT NOT NULL DEFAULT 'any',
    mobile_support TEXT NOT NULL DEFAULT 'full', controls TEXT NOT NULL DEFAULT '["touch"]',
    score_mode TEXT NOT NULL DEFAULT 'none', score_order TEXT NOT NULL DEFAULT 'desc', score_label TEXT NOT NULL DEFAULT 'Score',
    score_format TEXT NOT NULL DEFAULT 'number', score_variants TEXT NOT NULL DEFAULT '[]',
    limits TEXT NOT NULL DEFAULT '{"maxScore":null,"minSessionSeconds":0,"maxScorePerSecond":null}',
    featured INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 0, published_at INTEGER,
    active_package TEXT, sort_order INTEGER NOT NULL DEFAULT 0, play_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS game_packages (
    id TEXT PRIMARY KEY, game_id TEXT NOT NULL, version INTEGER NOT NULL, label TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, entry_file TEXT, html_files TEXT NOT NULL DEFAULT '[]',
    file_count INTEGER NOT NULL DEFAULT 0, extracted_bytes INTEGER NOT NULL DEFAULT 0, archive_bytes INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT '', uploaded_by TEXT, manifest TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(game_id, version))`,
  `CREATE TABLE IF NOT EXISTS guests (
    id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, nickname TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT 'cupcake',
    hidden INTEGER NOT NULL DEFAULT 0, last_active_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS game_sessions (
    id TEXT PRIMARY KEY, guest_id TEXT NOT NULL, game_id TEXT NOT NULL, package_id TEXT NOT NULL, nonce_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active', started_at INTEGER NOT NULL, last_activity_at INTEGER NOT NULL, ended_at INTEGER,
    expires_at INTEGER NOT NULL, score_submissions INTEGER NOT NULL DEFAULT 0, last_score_at INTEGER, best_score REAL,
    completed INTEGER NOT NULL DEFAULT 0, error_count INTEGER NOT NULL DEFAULT 0, last_error TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS scores (
    id TEXT PRIMARY KEY, guest_id TEXT NOT NULL, game_id TEXT NOT NULL, session_id TEXT, value REAL NOT NULL, variant TEXT,
    verification TEXT NOT NULL DEFAULT 'casual', hidden INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS challenges (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, target INTEGER NOT NULL,
    game_id TEXT, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1,
    featured INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS challenge_progress (
    challenge_id TEXT NOT NULL, guest_id TEXT NOT NULL, progress INTEGER NOT NULL DEFAULT 0, games TEXT NOT NULL DEFAULT '[]',
    completed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (challenge_id, guest_id))`,
  `CREATE TABLE IF NOT EXISTS admins (
    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'owner', last_login_at INTEGER, failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (
    id TEXT PRIMARY KEY, admin_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY, admin_id TEXT, admin_name TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '{}', ip TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS menu_categories (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS menu_items (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price REAL, currency TEXT NOT NULL DEFAULT 'INR',
    category_id TEXT, image TEXT, featured INTEGER NOT NULL DEFAULT 0, todays_special INTEGER NOT NULL DEFAULT 0,
    available INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS rate_hits (bucket TEXT NOT NULL, client TEXT NOT NULL, at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS games_list ON games (published, sort_order, published_at)',
  'CREATE INDEX IF NOT EXISTS packages_game ON game_packages (game_id, version)',
  'CREATE INDEX IF NOT EXISTS scores_board ON scores (game_id, variant, hidden, value)',
  'CREATE INDEX IF NOT EXISTS scores_guest ON scores (guest_id, game_id)',
  'CREATE INDEX IF NOT EXISTS scores_time ON scores (created_at)',
  'CREATE INDEX IF NOT EXISTS sessions_guest ON game_sessions (guest_id, started_at)',
  'CREATE INDEX IF NOT EXISTS sessions_game ON game_sessions (game_id, started_at)',
  'CREATE INDEX IF NOT EXISTS sessions_time ON game_sessions (started_at)',
  'CREATE INDEX IF NOT EXISTS sessions_package ON game_sessions (package_id)',
  'CREATE INDEX IF NOT EXISTS progress_guest ON challenge_progress (guest_id)',
  'CREATE INDEX IF NOT EXISTS guests_active ON guests (last_active_at)',
  'CREATE INDEX IF NOT EXISTS admin_sessions_expiry ON admin_sessions (expires_at)',
  'CREATE INDEX IF NOT EXISTS audit_time ON audit_log (created_at)',
  'CREATE INDEX IF NOT EXISTS items_order ON menu_items (sort_order, name)',
  'CREATE INDEX IF NOT EXISTS rate_hits_lookup ON rate_hits (bucket, client, at)',
];

const ready = new WeakMap<D1Database, Promise<unknown>>();

export function ensureSchema(db: D1Database) {
  let p = ready.get(db);
  if (!p) {
    p = db.batch(SCHEMA.map((q) => db.prepare(q))).catch((err) => {
      ready.delete(db);
      throw err;
    });
    ready.set(db, p);
  }
  return p;
}

// ---------------------------------------------------------------------------
// Small query helpers
// ---------------------------------------------------------------------------

export async function one<T = Record<string, unknown>>(db: D1Database, sql: string, ...values: unknown[]): Promise<T | null> {
  return db.prepare(sql).bind(...values).first<T>();
}

export async function all<T = Record<string, unknown>>(db: D1Database, sql: string, ...values: unknown[]): Promise<T[]> {
  return (await db.prepare(sql).bind(...values).all<T>()).results ?? [];
}

export async function run(db: D1Database, sql: string, ...values: unknown[]) {
  return db.prepare(sql).bind(...values).run();
}

export function stmt(db: D1Database, sql: string, ...values: unknown[]): D1PreparedStatement {
  return db.prepare(sql).bind(...values);
}

/** "?, ?, ?" for an IN (…) list. */
export const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

export const iso = (ms: number | null | undefined) => (ms === null || ms === undefined ? null : new Date(ms).toISOString());
export const bool = (v: unknown) => v === 1 || v === true;

function parse<T>(text: unknown, fallback: T): T {
  if (typeof text !== 'string' || !text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Games and packages
// ---------------------------------------------------------------------------

export interface ScoreLimits {
  maxScore: number | null;
  minSessionSeconds: number;
  maxScorePerSecond: number | null;
}

export interface Game {
  id: string;
  slug: string;
  name: string;
  shortDescription: string;
  description: string;
  instructions: string;
  category: string;
  thumbnail: ImageAsset | null;
  orientation: string;
  mobileSupport: string;
  controls: string[];
  scoreMode: 'none' | 'casual' | 'server';
  scoreOrder: 'asc' | 'desc';
  scoreLabel: string;
  scoreFormat: string;
  scoreVariants: { id: string; label: string }[];
  limits: ScoreLimits;
  featured: boolean;
  published: boolean;
  publishedAt: number | null;
  activePackage: string | null;
  sortOrder: number;
  playCount: number;
  createdAt: number;
  updatedAt: number;
}

export type GameRow = Record<string, unknown>;

export function toGame(r: GameRow): Game {
  return {
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    shortDescription: String(r.short_description ?? ''),
    description: String(r.description ?? ''),
    instructions: String(r.instructions ?? ''),
    category: String(r.category),
    thumbnail: parse<ImageAsset | null>(r.thumbnail, null),
    orientation: String(r.orientation),
    mobileSupport: String(r.mobile_support),
    controls: parse<string[]>(r.controls, []),
    scoreMode: r.score_mode as Game['scoreMode'],
    scoreOrder: r.score_order === 'asc' ? 'asc' : 'desc',
    scoreLabel: String(r.score_label),
    scoreFormat: String(r.score_format),
    scoreVariants: parse<{ id: string; label: string }[]>(r.score_variants, []),
    limits: { maxScore: null, minSessionSeconds: 0, maxScorePerSecond: null, ...parse<Partial<ScoreLimits>>(r.limits, {}) },
    featured: bool(r.featured),
    published: bool(r.published),
    publishedAt: (r.published_at as number | null) ?? null,
    activePackage: (r.active_package as string | null) ?? null,
    sortOrder: Number(r.sort_order ?? 0),
    playCount: Number(r.play_count ?? 0),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

/** Columns a game form may set, mapped to the table's names. */
export const GAME_COLUMNS: Record<string, { column: string; json?: boolean; bool?: boolean }> = {
  slug: { column: 'slug' },
  name: { column: 'name' },
  shortDescription: { column: 'short_description' },
  description: { column: 'description' },
  instructions: { column: 'instructions' },
  category: { column: 'category' },
  orientation: { column: 'orientation' },
  mobileSupport: { column: 'mobile_support' },
  controls: { column: 'controls', json: true },
  scoreMode: { column: 'score_mode' },
  scoreOrder: { column: 'score_order' },
  scoreLabel: { column: 'score_label' },
  scoreFormat: { column: 'score_format' },
  scoreVariants: { column: 'score_variants', json: true },
  limits: { column: 'limits', json: true },
  featured: { column: 'featured', bool: true },
  sortOrder: { column: 'sort_order' },
};

export function columnValue(spec: { json?: boolean; bool?: boolean }, value: unknown) {
  if (spec.json) return JSON.stringify(value);
  if (spec.bool) return value ? 1 : 0;
  return value;
}

/** The game as the admin screens see it (every field, plus id). */
export function adminGameJson(g: Game) {
  return {
    _id: g.id,
    id: g.id,
    slug: g.slug,
    name: g.name,
    shortDescription: g.shortDescription,
    description: g.description,
    instructions: g.instructions,
    category: g.category,
    thumbnail: g.thumbnail,
    orientation: g.orientation,
    mobileSupport: g.mobileSupport,
    controls: g.controls,
    scoreMode: g.scoreMode,
    scoreOrder: g.scoreOrder,
    scoreLabel: g.scoreLabel,
    scoreFormat: g.scoreFormat,
    scoreVariants: g.scoreVariants,
    limits: g.limits,
    featured: g.featured,
    published: g.published,
    publishedAt: iso(g.publishedAt),
    activePackage: g.activePackage,
    sortOrder: g.sortOrder,
    playCount: g.playCount,
    createdAt: iso(g.createdAt),
    updatedAt: iso(g.updatedAt),
  };
}

export interface GamePackage {
  id: string;
  gameId: string;
  version: number;
  label: string;
  notes: string;
  status: 'uploading' | 'ready' | 'active' | 'retired';
  entryFile: string | null;
  htmlFiles: string[];
  fileCount: number;
  extractedBytes: number;
  archiveBytes: number;
  sha256: string;
  uploadedBy: string | null;
  createdAt: number;
  updatedAt: number;
}

export function toPackage(r: Record<string, unknown>): GamePackage {
  return {
    id: String(r.id),
    gameId: String(r.game_id),
    version: Number(r.version),
    label: String(r.label ?? ''),
    notes: String(r.notes ?? ''),
    status: r.status as GamePackage['status'],
    entryFile: (r.entry_file as string | null) ?? null,
    htmlFiles: parse<string[]>(r.html_files, []),
    fileCount: Number(r.file_count ?? 0),
    extractedBytes: Number(r.extracted_bytes ?? 0),
    archiveBytes: Number(r.archive_bytes ?? 0),
    sha256: String(r.sha256 ?? ''),
    uploadedBy: (r.uploaded_by as string | null) ?? null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

export function adminPackageJson(p: GamePackage) {
  return {
    _id: p.id,
    id: p.id,
    game: p.gameId,
    version: p.version,
    label: p.label,
    notes: p.notes,
    status: p.status,
    entryFile: p.entryFile,
    htmlFiles: p.htmlFiles,
    fileCount: p.fileCount,
    extractedBytes: p.extractedBytes,
    archiveBytes: p.archiveBytes,
    sha256: p.sha256,
    uploadedBy: p.uploadedBy,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

// ---------------------------------------------------------------------------
// Settings documents (site content, café play)
// ---------------------------------------------------------------------------

export async function getSetting<T>(db: D1Database, key: string, defaults: () => T): Promise<T> {
  const row = await one<{ value: string }>(db, 'SELECT value FROM app_settings WHERE key = ?', key);
  return row ? { ...defaults(), ...parse<Partial<T>>(row.value, {}) } : defaults();
}

export async function putSetting(db: D1Database, key: string, value: unknown) {
  await run(
    db,
    'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    key,
    JSON.stringify(value),
    Date.now(),
  );
}

export { parse as parseJson };
