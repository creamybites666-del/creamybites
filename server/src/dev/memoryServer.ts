/**
 * Local development / end-to-end test server backed by an in-memory MongoDB.
 * Data is discarded when the process exits. Never used in production.
 *
 *   npm run dev:memory
 *
 * Environment:
 *   E2E_SEED=1   creates an admin (e2e-admin / ADMIN_PASSWORD) and publishes the protocol
 *                test-harness fixture so automated tests have something to launch. The fixture is
 *                a protocol test harness, not a real game.
 */
import 'dotenv/config';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const here = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const mongo = await MongoMemoryServer.create();
  const storage = await fsp.mkdtemp(path.join(os.tmpdir(), 'creamy-bites-dev-'));
  process.env.MONGODB_URI = mongo.getUri('creamy-bites');
  process.env.SESSION_SECRET ??= 'dev-only-session-secret-change-me-0123456789';
  process.env.GAMES_PORT ??= '4001';
  process.env.GAMES_PUBLIC_ORIGIN ??= 'http://localhost:4001';
  process.env.GAME_STORAGE_PATH ??= path.join(storage, 'games');
  process.env.MEDIA_STORAGE_PATH ??= path.join(storage, 'media');
  process.env.UPLOAD_STAGING_PATH ??= path.join(storage, 'staging');
  process.env.ADMIN_BOOTSTRAP_TOKEN ??= 'dev-bootstrap-token-0123456789';
  console.log(`[dev:memory] MongoDB: ${process.env.MONGODB_URI}`);
  console.log(`[dev:memory] Storage: ${storage}`);

  await import('../index.js');

  if (process.env.E2E_SEED === '1' || process.argv.includes('--seed')) {
    const { seedE2E } = await import('./seedE2E.js');
    // Give the server a moment to connect.
    setTimeout(() => {
      seedE2E(path.resolve(here, '../../test/fixtures/protocol-harness')).catch((err) => {
        console.error('[dev:memory] seed failed', err);
        process.exit(1);
      });
    }, 500);
  }

  const shutdown = async () => {
    await mongo.stop();
    await fsp.rm(storage, { recursive: true, force: true }).catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
