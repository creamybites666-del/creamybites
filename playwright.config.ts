import { defineConfig, devices } from '@playwright/test';

const PORT = 4100;
export const BASE_URL = `http://localhost:${PORT}`;

/**
 * End-to-end + responsive tests against the real Cloudflare Worker (cloudflare/worker.mjs) running
 * in Node with local stand-ins for D1, R2 and static assets (server/src/dev). The site is built for
 * production first. Data is in memory, seeded with protocol test-harness games (not real games).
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
    command: 'npm run build && npm run dev:seed',
    url: `${BASE_URL}/api/health`,
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: 'pipe',
    env: {
      PORT: String(PORT),
      SESSION_SECRET: 'e2e-session-secret-e2e-session-secret-1234',
      ADMIN_PASSWORD: 'e2e-password-12345',
    },
  },
});
