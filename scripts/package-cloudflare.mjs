// Puts the built 3D menu where the Cloudflare Worker serves it: dist/cloudflare/menu/…
// (The games are not copied: on Cloudflare they are passed through to the Render game server.)
import fs from 'node:fs';
import path from 'node:path';

const source = 'menu-3d/dist';
const output = 'dist/cloudflare';
if (!fs.existsSync(path.join(source, 'index.html'))) throw Error('Build the menu first: npm run build --prefix menu-3d');

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
fs.cpSync(source, path.join(output, 'menu'), { recursive: true });

let count = 0;
for (const file of fs.readdirSync(output, { recursive: true })) {
  const stat = fs.statSync(path.join(output, file));
  if (!stat.isFile()) continue;
  if (stat.size > 25 * 1024 ** 2) throw Error('Cloudflare assets must be under 25 MiB: ' + file);
  count++;
}
console.log(`Cloudflare: ${count} menu files ready in ${output}/menu`);
