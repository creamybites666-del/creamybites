/**
 * Runs the Cloudflare Worker (cloudflare/worker.mjs) in plain Node, for local development and the
 * browser tests. D1 is a SQLite file (or memory) and also holds uploaded files, like production
 * (FILE_STORAGE=r2 uses a folder standing in for R2 instead); assets come from dist/cloudflare.
 *
 *   npm run dev:local                 data kept in .local-data/
 *   npm run dev:seed                  fresh in-memory data with test games (e2e tests)
 *
 * Settings come from .dev.vars at the project root (KEY=value lines) and the environment.
 * Production runs on Cloudflare (npx wrangler deploy); this file is never deployed.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Bindings } from '../platform.js';
import { createAssets, createD1, createExecutionContext, createR2 } from './shims.js';
import { d1Bucket } from '../d1Files.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const seed = process.argv.includes('--seed') || process.env.E2E_SEED === '1';

function readDevVars(file: string) {
  const out: Record<string, string> = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

async function main() {
  const vars = { ...(seed ? {} : readDevVars(path.join(root, '.dev.vars'))), ...process.env } as Record<string, string | undefined>;
  const port = Number(vars.PORT ?? 4000);
  const dataDir = seed ? null : path.resolve(root, vars.LOCAL_DATA_DIR ?? '.local-data');
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });

  const env: Bindings = {
    DB: createD1(dataDir ? path.join(dataDir, 'd1.sqlite') : ':memory:'),
    // Like production: files live in D1 unless FILE_STORAGE=r2 asks for the R2 stand-in.
    BUCKET: vars.FILE_STORAGE === 'r2' ? createR2(dataDir ? path.join(dataDir, 'r2') : undefined) : undefined,
    ASSETS: createAssets(path.resolve(root, vars.ASSETS_DIR ?? 'dist/cloudflare')),
    SESSION_SECRET: vars.SESSION_SECRET ?? 'local-only-session-secret-change-me-0123456789',
    ADMIN_BOOTSTRAP_TOKEN: vars.ADMIN_BOOTSTRAP_TOKEN ?? 'local-bootstrap-token-0123456789',
    APP_TIMEZONE: vars.APP_TIMEZONE,
    BLOCKED_NICKNAME_WORDS: vars.BLOCKED_NICKNAME_WORDS,
    MENU_ADMIN_PASSWORD: vars.MENU_ADMIN_PASSWORD,
    MENU_ADMIN_USERNAME: vars.MENU_ADMIN_USERNAME,
    DISABLE_RATE_LIMITS: vars.DISABLE_RATE_LIMITS ?? (seed ? '1' : undefined),
  };

  if (seed) {
    const { seedTestData } = await import('./seed.js');
    await seedTestData(env.DB, env.BUCKET ?? d1Bucket(env.DB), {
      harnessDir: path.resolve(root, 'server/test/fixtures/protocol-harness'),
      adminPassword: vars.ADMIN_PASSWORD ?? 'e2e-password-12345',
      gameCount: Number(vars.E2E_GAME_COUNT ?? 6),
    });
    console.log('[local] test data seeded');
  }

  const workerUrl = pathToFileURL(path.join(root, 'cloudflare/worker.mjs')).href;
  const worker = (await import(workerUrl)).default as { fetch(req: Request, env: Bindings, ctx: unknown): Promise<Response> };

  const server = http.createServer(async (req, res) => {
    try {
      const url = `http://${req.headers.host ?? `localhost:${port}`}${req.url}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
        else if (v !== undefined) headers.set(k, v);
      }
      if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', (req.socket.remoteAddress ?? '127.0.0.1').replace(/^::ffff:/, ''));
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const request = new Request(url, {
        method: req.method,
        headers,
        body: hasBody ? (Readable.toWeb(req) as ReadableStream) : undefined,
        ...(hasBody ? { duplex: 'half' } : {}),
      } as RequestInit);
      const exec = createExecutionContext();
      const response = await worker.fetch(request, env, exec);
      const out: Record<string, string | string[]> = {};
      response.headers.forEach((value, key) => {
        if (key !== 'set-cookie') out[key] = value;
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) out['set-cookie'] = cookies;
      res.writeHead(response.status, out);
      if (response.body && req.method !== 'HEAD') {
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
      }
      res.end();
      void exec.settle();
    } catch (err) {
      console.error('[local]', err);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('Local server error');
    }
  });
  server.listen(port, () => console.log(`[local] Creamy Bites on http://localhost:${port}${dataDir ? ` (data: ${dataDir})` : ' (in-memory data)'}`));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
