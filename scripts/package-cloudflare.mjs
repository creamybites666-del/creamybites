// Builds everything the Cloudflare Worker serves and puts it in dist/cloudflare/:
//   dist/cloudflare/            the games website (client/dist)
//   dist/cloudflare/menu/       the 3D & AR menu (menu-3d/dist)
// Run by `wrangler deploy` (see "build" in wrangler.jsonc) and by `npm run build:cloudflare`.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
const skipBuild = process.argv.includes('--package-only');

if (!skipBuild) {
  // Cloudflare's build machine installs the root packages; the 3D menu has its own.
  if (!fs.existsSync('node_modules/vite')) run('npm ci --no-audit --no-fund');
  if (!fs.existsSync('menu-3d/node_modules')) run('npm ci --prefix menu-3d --no-audit --no-fund');
  run('npm run build --workspace client');
  run('npm run build --prefix menu-3d');
}

const output = 'dist/cloudflare';
const sources = [
  ['client/dist', output],
  ['menu-3d/dist', path.join(output, 'menu')],
];
for (const [source] of sources) {
  if (!fs.existsSync(path.join(source, 'index.html'))) throw Error(`Missing build output: ${source}/index.html`);
}

fs.rmSync(output, { recursive: true, force: true });
for (const [source, target] of sources) {
  fs.mkdirSync(target, { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

let count = 0;
for (const file of fs.readdirSync(output, { recursive: true })) {
  const stat = fs.statSync(path.join(output, file));
  if (!stat.isFile()) continue;
  if (stat.size > 25 * 1024 ** 2) throw Error('Cloudflare assets must be under 25 MiB: ' + file);
  count++;
}
if (count > 20_000) throw Error(`Cloudflare allows 20,000 asset files; this build has ${count}.`);
console.log(`Cloudflare: ${count} files ready in ${output} (games site + /menu)`);
