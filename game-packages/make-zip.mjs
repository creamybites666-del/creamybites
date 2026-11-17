// Zips a game package's runtime files (Web/ minus sources) for upload: node make-zip.mjs <folder>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const yazl = require('yazl');
const here = path.dirname(fileURLToPath(import.meta.url));
const name = process.argv[2];
if (!name) throw new Error('usage: node make-zip.mjs <package-folder>');
const web = path.join(here, name, 'Web');
const skip = (rel) => rel === 'index.src.html' || rel.startsWith('src/') || rel.split('/').some((s) => s.startsWith('.'));
const zip = new yazl.ZipFile();
let count = 0;
(function walk(rel) {
  for (const e of fs.readdirSync(path.join(web, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (skip(r)) continue;
    if (e.isDirectory()) walk(r);
    else {
      zip.addFile(path.join(web, r), r);
      count++;
    }
  }
})('');
fs.mkdirSync(path.join(here, 'dist'), { recursive: true });
const out = path.join(here, 'dist', `${name}.zip`);
zip.outputStream.pipe(fs.createWriteStream(out)).on('close', () => console.log(`wrote ${out} (${count} files, ${Math.round(fs.statSync(out).size / 1024)} KB)`));
zip.end();
