import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import yazl from 'yazl';

/** Zips a directory (dev/test helper). `extra` adds raw entries, e.g. malicious paths for tests. */
export async function zipDir(dir: string, outFile: string, extra: { name: string; data: string | Buffer }[] = []) {
  const zip = new yazl.ZipFile();
  async function walk(rel: string) {
    for (const entry of await fsp.readdir(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(r);
      else zip.addFile(path.join(dir, r), r);
    }
  }
  if (dir) await walk('');
  for (const e of extra) zip.addBuffer(Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data), e.name);
  zip.end();
  await new Promise<void>((resolve, reject) => {
    zip.outputStream.pipe(fs.createWriteStream(outFile)).on('close', resolve).on('error', reject);
  });
  return outFile;
}
