import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';

/** Zips a directory (test helper). `extra` adds raw entries, e.g. bad paths for tests. */
export async function zipDir(dir: string, outFile: string, extra: { name: string; data: string | Uint8Array }[] = []) {
  const files: Record<string, Uint8Array> = {};
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(r);
      else files[r] = fs.readFileSync(path.join(dir, r));
    }
  };
  if (dir) walk('');
  for (const e of extra) files[e.name] = typeof e.data === 'string' ? new TextEncoder().encode(e.data) : e.data;
  fs.writeFileSync(outFile, zipSync(files));
  return outFile;
}
