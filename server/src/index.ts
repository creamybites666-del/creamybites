import 'dotenv/config';
import { loadEnv, setEnv } from './config/env.js';
import { connectDatabase } from './config/db.js';
import { createApp } from './app.js';
import { createGamesApp } from './gamesApp.js';
import { ensureStorageDirs } from './services/storage.js';

async function main() {
  const env = loadEnv();
  setEnv(env);
  await ensureStorageDirs();
  await connectDatabase(env.MONGODB_URI);

  const separateGamesPort = env.gameIsolation === 'origin' && !!env.GAMES_PORT && env.GAMES_PORT !== env.PORT;
  const app = createApp({ mountGamesHost: !separateGamesPort });
  app.listen(env.PORT, () => {
    console.log(`[creamy-bites] API listening on :${env.PORT} (${env.NODE_ENV})`);
  });
  if (separateGamesPort) {
    createGamesApp().listen(env.GAMES_PORT, () => {
      console.log(`[creamy-bites] Isolated game host listening on :${env.GAMES_PORT} (${env.GAMES_PUBLIC_ORIGIN})`);
    });
  } else if (env.gameIsolation === 'sandbox') {
    console.log(`[creamy-bites] Games served from ${env.APP_ORIGIN}/g/… in an opaque-origin sandbox`);
  } else {
    console.log(`[creamy-bites] Game host served for Host: ${env.gamesHost}`);
  }
  console.log(`[creamy-bites] App origin ${env.APP_ORIGIN} · storage: ${env.GAME_STORAGE_PROVIDER}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
