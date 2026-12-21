/**
 * Test-only seed: an admin account and several published copies of the protocol test harness
 * (clearly labelled "Test Game") so automated tests have populated pages. Never used in production.
 */
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword, newId } from '../crypto.js';
import { ensureSchema, run } from '../db.js';
import { checkManifest, contentTypeOf } from '../packageRules.js';
import type { D1Database, R2Bucket } from '../platform.js';

const COLORS = ['#F8D3E0', '#FCE4EC', '#FFF0F5', '#F3E1C7', '#EBD9F2', '#D9EEF2'];
const CATEGORIES = ['arcade', 'puzzle', 'memory', 'reflex', 'quiz', 'creative'];

function walk(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    return d.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

export async function seedTestData(db: D1Database, bucket: R2Bucket, opts: { harnessDir: string; adminPassword: string; gameCount?: number }) {
  await ensureSchema(db);
  const now = Date.now();
  await run(
    db,
    'INSERT INTO admins (id, username, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    newId(),
    'e2e-admin',
    'E2E Admin',
    await hashPassword(opts.adminPassword),
    'owner',
    now,
    now,
  );

  const files = walk(opts.harnessDir).map((p) => ({ path: p, size: fs.statSync(path.join(opts.harnessDir, p)).size }));
  const checked = checkManifest(files, { maxExtractedBytes: 150 * 1024 * 1024, maxFileCount: 2000, maxFileBytes: 50 * 1024 * 1024 });
  const { default: sharp } = await import('sharp');

  for (let i = 1; i <= (opts.gameCount ?? 6); i++) {
    const gameId = newId();
    const pkgId = newId();
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="${COLORS[i % COLORS.length]}"/><text x="400" y="330" font-size="64" text-anchor="middle" fill="#542B3A" font-family="sans-serif">Test ${i}</text></svg>`,
    );
    const name = `seed-${i}-${gameId.slice(-6)}`;
    const widths = [240, 480, 800];
    for (const w of widths) {
      const bytes = await sharp(svg).resize(w, Math.round((w * 3) / 4)).webp({ quality: 80 }).toBuffer();
      await bucket.put(`media/games/${name}-${w}.webp`, bytes, { httpMetadata: { contentType: 'image/webp' } });
    }
    const thumbnail = { base: `/media/games/${name}`, widths, width: 800, height: 600, alt: `Test ${i}` };
    for (const f of checked.files) {
      await bucket.put(`games/${gameId}/${pkgId}/${f.path}`, fs.readFileSync(path.join(opts.harnessDir, f.path)), {
        httpMetadata: { contentType: contentTypeOf(f.path) },
      });
    }
    await db.batch([
      db
        .prepare(
          `INSERT INTO games (id, slug, name, short_description, description, instructions, category, thumbnail, orientation, controls,
             score_mode, featured, published, published_at, active_package, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'casual', ?, 1, ?, ?, ?, ?, ?)`,
        )
        .bind(
          gameId,
          `test-game-${i}`,
          i === 1 ? 'Protocol Test Harness' : `Test Game ${i}`,
          'Automated-test fixture that exercises the game protocol.',
          'This entry exists only in the end-to-end test database.',
          'Tap +10 points, then Submit score.',
          CATEGORIES[(i - 1) % CATEGORIES.length]!,
          JSON.stringify(thumbnail),
          i === 3 ? 'landscape' : 'any',
          JSON.stringify(i === 2 ? ['dpad', 'keyboard', 'touch'] : ['tap', 'pointer']),
          i === 1 ? 1 : 0,
          now,
          pkgId,
          i,
          now,
          now,
        ),
      db
        .prepare(
          `INSERT INTO game_packages (id, game_id, version, status, entry_file, html_files, file_count, extracted_bytes, created_at, updated_at)
           VALUES (?, ?, 1, 'active', ?, ?, ?, ?, ?, ?)`,
        )
        .bind(pkgId, gameId, checked.suggestedEntry, JSON.stringify(checked.htmlFiles), checked.fileCount, checked.extractedBytes, now, now),
    ]);
  }

  await run(
    db,
    `INSERT INTO challenges (id, title, description, kind, target, starts_at, ends_at, active, featured, created_at, updated_at)
     VALUES (?, 'Play 3 games today', 'Warm up with any three games.', 'play_sessions', 3, ?, ?, 1, 1, ?, ?)`,
    newId(),
    now - 60 * 60 * 1000,
    now + 24 * 60 * 60 * 1000,
    now,
    now,
  );
}
