import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { env } from '../config/env.js';
import { Admin, Challenge, Game, GamePackage } from '../models/index.js';
import { hashPassword } from '../services/crypto.js';
import { storeImage } from '../services/imageService.js';
import { newStagingDir } from '../services/storage.js';
import { blobStore } from '../services/blobStore.js';
import { extractGameArchive } from '../services/zipService.js';
import { zipDir } from './zipDir.js';

const COLORS = ['#F8D3E0', '#FCE4EC', '#FFF0F5', '#F3E1C7', '#EBD9F2', '#D9EEF2'];

/**
 * E2E-only seed: an admin account and several published copies of the protocol test harness
 * (clearly labelled "Test Game") so responsive tests can exercise populated layouts.
 */
export async function seedE2E(harnessDir: string) {
  while (mongoose.connection.readyState !== 1) await new Promise((r) => setTimeout(r, 100));
  const password = process.env.ADMIN_PASSWORD ?? 'e2e-password-12345';
  await Admin.create({ username: 'e2e-admin', displayName: 'E2E Admin', passwordHash: await hashPassword(password) });

  const zipPath = path.join(os.tmpdir(), `harness-${Date.now()}.zip`);
  await zipDir(harnessDir, zipPath);
  const count = Number(process.env.E2E_GAME_COUNT ?? 6);
  const categories = ['arcade', 'puzzle', 'memory', 'reflex', 'quiz', 'creative'] as const;
  for (let i = 1; i <= count; i++) {
    const game = await Game.create({
      slug: `test-game-${i}`,
      name: i === 1 ? 'Protocol Test Harness' : `Test Game ${i}`,
      shortDescription: 'Automated-test fixture that exercises the game protocol.',
      description: 'This entry exists only in the end-to-end test database.',
      instructions: 'Tap +10 points, then Submit score.',
      category: categories[(i - 1) % categories.length],
      orientation: i === 3 ? 'landscape' : 'any',
      controls: i === 2 ? ['dpad', 'keyboard', 'touch'] : ['tap', 'pointer'],
      scoreMode: 'casual',
      featured: i === 1,
      sortOrder: i,
    });
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="${COLORS[i % COLORS.length]}"/><text x="400" y="330" font-size="64" text-anchor="middle" fill="#542B3A" font-family="sans-serif">Test ${i}</text></svg>`,
    );
    game.thumbnail = await storeImage(await sharp(svg).png().toBuffer(), { folder: 'games', aspect: [4, 3], widths: [240, 480, 800] });
    const staging = await newStagingDir('seed');
    const result = await extractGameArchive(zipPath, staging, {
      maxExtractedBytes: env().MAX_GAME_EXTRACTED_MB * 1024 * 1024,
      maxFileCount: env().MAX_GAME_FILE_COUNT,
    });
    const pkg = new GamePackage({
      game: game._id,
      version: 1,
      status: 'active',
      entryFile: result.suggestedEntry,
      htmlFiles: result.htmlFiles,
      fileCount: result.fileCount,
      extractedBytes: result.extractedBytes,
      archiveBytes: (await fsp.stat(zipPath)).size,
      sha256: result.sha256,
    });
    await blobStore().putPackage(String(game._id), String(pkg._id), staging, result.files);
    await pkg.save();
    game.activePackage = pkg._id;
    game.published = true;
    game.publishedAt = new Date();
    await game.save();
  }
  const now = Date.now();
  await Challenge.create({
    title: 'Play 3 games today',
    description: 'Warm up with any three games.',
    kind: 'play_sessions',
    target: 3,
    startsAt: new Date(now - 60 * 60 * 1000),
    endsAt: new Date(now + 24 * 60 * 60 * 1000),
    featured: true,
  });
  await fsp.rm(zipPath, { force: true });
  console.log('[dev:memory] E2E seed complete');
}
