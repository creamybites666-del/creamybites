import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zipDir } from '../src/dev/zipDir.js';
import { extractGameArchive, sanitizeEntryPath, ZipValidationError } from '../src/services/zipService.js';
import { HARNESS_DIR, patchZipName } from './helpers.js';

let tmp: string;
const limits = { maxExtractedBytes: 2 * 1024 * 1024, maxFileCount: 20 };

beforeAll(async () => {
  tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'cb-zip-'));
});
afterAll(async () => {
  await fsp.rm(tmp, { recursive: true, force: true });
});

const out = (name: string) => path.join(tmp, name);

describe('sanitizeEntryPath', () => {
  it.each(['../evil.js', 'a/../../evil.js', '/etc/passwd', 'C:/win.ini', 'a\\..\\b.js', './x/../../y'])('rejects %s', (p) => {
    expect(() => sanitizeEntryPath(p)).toThrow(ZipValidationError);
  });
  it('normalises safe paths', () => {
    expect(sanitizeEntryPath('game/assets//img.png')).toBe('game/assets/img.png');
  });
});

describe('extractGameArchive', () => {
  it('extracts a valid package and detects HTML entry points', async () => {
    const zip = await zipDir(HARNESS_DIR, out('ok.zip'), [{ name: '.env', data: 'SECRET=1' }, { name: '__MACOSX/._x', data: 'x' }]);
    const dest = out('ok');
    const result = await extractGameArchive(zip, dest, limits);
    expect(result.suggestedEntry).toBe('index.html');
    expect(result.htmlFiles).toContain('index.html');
    expect(result.files).not.toContain('.env');
    await expect(fsp.stat(path.join(dest, 'assets', 'harness.js'))).resolves.toBeTruthy();
    await expect(fsp.stat(path.join(dest, '.env'))).rejects.toThrow();
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects path traversal', async () => {
    const zip = await zipDir('', out('trav.zip'), [
      { name: 'index.html', data: '<p>x</p>' },
      { name: 'zz/evil.js', data: 'alert(1)' },
    ]);
    await patchZipName(zip, 'zz/evil.js', '../evil.js');
    await expect(extractGameArchive(zip, out('trav'), limits)).rejects.toThrow(/traversal|invalid|relative/i);
    await expect(fsp.stat(path.join(tmp, 'evil.js'))).rejects.toThrow();
    await expect(fsp.stat(out('trav'))).rejects.toThrow(); // cleaned up
  });

  it('rejects server-side scripts and executables', async () => {
    const zip = await zipDir('', out('php.zip'), [
      { name: 'index.html', data: '<p>x</p>' },
      { name: 'api.php', data: '<?php echo 1;' },
    ]);
    await expect(extractGameArchive(zip, out('php'), limits)).rejects.toThrow(/not allowed/);
  });

  it('enforces the decompressed size limit (zip bomb)', async () => {
    const zip = await zipDir('', out('bomb.zip'), [
      { name: 'index.html', data: '<p>x</p>' },
      { name: 'big.bin', data: Buffer.alloc(3 * 1024 * 1024, 0) },
    ]);
    const stat = await fsp.stat(zip);
    expect(stat.size).toBeLessThan(100 * 1024); // compresses very well
    await expect(extractGameArchive(zip, out('bomb'), limits)).rejects.toThrow(/size/i);
  });

  it('enforces the file count limit', async () => {
    const files = Array.from({ length: 25 }, (_, i) => ({ name: `f${i}.js`, data: 'x' }));
    const zip = await zipDir('', out('many.zip'), [{ name: 'index.html', data: '<p>x</p>' }, ...files]);
    await expect(extractGameArchive(zip, out('many'), limits)).rejects.toThrow(/more than 20 files/);
  });

  it('requires at least one HTML file', async () => {
    const zip = await zipDir('', out('nohtml.zip'), [{ name: 'game.js', data: 'x' }]);
    await expect(extractGameArchive(zip, out('nohtml'), limits)).rejects.toThrow(/HTML/);
  });

  it('rejects files that are not ZIP archives', async () => {
    await fsp.writeFile(out('fake.zip'), 'not a zip');
    await expect(extractGameArchive(out('fake.zip'), out('fake'), limits)).rejects.toThrow(ZipValidationError);
  });
});
