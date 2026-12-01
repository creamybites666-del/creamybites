import { defineConfig, devices } from '@playwright/test';

const PORT = 4100;
const GAMES_PORT = 4101;
export const BASE_URL = `http://localhost:${PORT}`;

/**
 * End-to-end + responsive tests. The client is built for production and served by the API server
 * (same origin, like production); games are served from a separate origin on GAMES_PORT.
 * Data lives in an in-memory MongoDB seeded with protocol test-harness games (not real games).
 */
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  outputDir: 'test-results/artifacts',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  projects: [
    { name: 'site', testIgnore: /cafe-play\.spec/ },
    // Switches café-only play on for the whole site, so it runs after everything else.
    { name: 'cafe', testMatch: /cafe-play\.spec/, dependencies: ['site'] },
  ],
  webServer: {
    command: 'npm run build --workspace client && npm run dev:seed --workspace server',
    url: `${BASE_URL}/api/health`,
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: 'pipe',
    env: {
      PORT: String(PORT),
      GAMES_PORT: String(GAMES_PORT),
      APP_ORIGIN: BASE_URL,
      API_ORIGIN: BASE_URL,
      GAMES_PUBLIC_ORIGIN: `http://localhost:${GAMES_PORT}`,
      CLIENT_DIST_PATH: '../client/dist',
      SESSION_SECRET: 'e2e-session-secret-e2e-session-secret-1234',
      ADMIN_PASSWORD: 'e2e-password-12345',
    },
  },
});
