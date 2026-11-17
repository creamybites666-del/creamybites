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

  const separateGamesPort = env.GAMES_PORT && env.GAMES_PORT !== env.PORT;
  const app = createApp({ mountGamesHost: !separateGamesPort });
  app.listen(env.PORT, () => {
    console.log(`[creamy-bites] API listening on :${env.PORT} (${env.NODE_ENV})`);
  });
  if (separateGamesPort) {
    createGamesApp().listen(env.GAMES_PORT, () => {
      console.log(`[creamy-bites] Isolated game host listening on :${env.GAMES_PORT} (${env.GAMES_PUBLIC_ORIGIN})`);
    });
  } else {
    console.log(`[creamy-bites] Game host served for Host: ${env.gamesHost}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
