import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES, PART_BYTES, d1Bucket, fromBase64, toBase64 } from '../src/d1Files.js';
import { createD1 } from '../src/dev/shims.js';
import worker from '../../cloudflare/worker.mjs';
import { makeEnv } from './helpers.js';

const bytes = (n: number) => {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (i * 31 + 7) & 0xff;
  return out;
};
const streamOf = (data: Uint8Array, step = 65_536) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < data.length; i += step) c.enqueue(data.slice(i, i + step));
      c.close();
    },
  });
const read = async (body: ReadableStream<Uint8Array>) => new Uint8Array(await new Response(body).arrayBuffer());

describe('D1 file storage', () => {
  it('round-trips base64', () => {
    const data = bytes(70_001);
    expect(fromBase64(toBase64(data))).toEqual(data);
  });

  it('stores a file across several pieces and reads it back, whole and in ranges', async () => {
    const db = createD1();
    const bucket = d1Bucket(db);
    const data = bytes(Math.round(PART_BYTES * 2.5));
    const stored = await bucket.put('games/a/b/big.bin', streamOf(data), { httpMetadata: { contentType: 'application/octet-stream' } });
    expect(stored?.size).toBe(data.length);
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM file_parts').get() as { n: number }).n).toBe(3);

    const head = await bucket.head('games/a/b/big.bin');
    expect(head?.httpMetadata?.contentType).toBe('application/octet-stream');
    expect(head?.httpEtag).toMatch(/^"[0-9a-f]{24}"$/);

    const whole = await bucket.get('games/a/b/big.bin');
    expect(await read(whole!.body)).toEqual(data);

    // A range that crosses the boundary between the first and second piece.
    const offset = PART_BYTES - 10;
    const part = await bucket.get('games/a/b/big.bin', { range: { offset, length: 25 } });
    expect(await read(part!.body)).toEqual(data.slice(offset, offset + 25));

    const tail = await bucket.get('games/a/b/big.bin', { range: { suffix: 5 } });
    expect(await read(tail!.body)).toEqual(data.slice(-5));
  });

  it('handles empty files, strings and overwrites', async () => {
    const bucket = d1Bucket(createD1());
    expect((await bucket.put('empty.txt', new Uint8Array(0)))?.size).toBe(0);
    expect(await read((await bucket.get('empty.txt'))!.body)).toEqual(new Uint8Array(0));

    await bucket.put('note.txt', 'first version');
    await bucket.put('note.txt', 'second');
    expect(await new Response((await bucket.get('note.txt'))!.body).text()).toBe('second');
    expect(await bucket.get('missing')).toBeNull();
  });

  it('lists by prefix with paging, and deletes', async () => {
    const bucket = d1Bucket(createD1());
    for (const k of ['games/g1/p1/a.js', 'games/g1/p1/b.js', 'games/g1/p1/c/d.png', 'games/g2/p1/x.js', 'media/x-240.webp']) {
      await bucket.put(k, k);
    }
    const page1 = await bucket.list({ prefix: 'games/g1/', limit: 2 });
    expect(page1.objects.map((o) => o.key)).toEqual(['games/g1/p1/a.js', 'games/g1/p1/b.js']);
    expect(page1.truncated).toBe(true);
    const page2 = await bucket.list({ prefix: 'games/g1/', limit: 2, cursor: page1.cursor });
    expect(page2.objects.map((o) => o.key)).toEqual(['games/g1/p1/c/d.png']);
    expect(page2.truncated).toBe(false);

    await bucket.delete(['games/g1/p1/a.js', 'games/g1/p1/b.js']);
    await bucket.delete('media/x-240.webp');
    expect((await bucket.list()).objects.map((o) => o.key)).toEqual(['games/g1/p1/c/d.png', 'games/g2/p1/x.js']);
  });

  it('refuses files over the size limit and leaves nothing behind', async () => {
    const db = createD1();
    const bucket = d1Bucket(db);
    await expect(bucket.put('huge.bin', streamOf(bytes(MAX_FILE_BYTES + 1), 1_048_576))).rejects.toThrow(/at most/);
    expect(await bucket.head('huge.bin')).toBeNull();
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM file_parts').get() as { n: number }).n).toBe(0);
  });

  it('is used by the Worker when no R2 bucket is connected', async () => {
    const { env, db } = makeEnv({ BUCKET: undefined });
    const res = await worker.fetch(new Request('https://creamybites.example/media/games/nothing-240.webp'), env, {
      waitUntil() {},
    } as never);
    expect(res.status).toBe(404);
    // The storage tables were created in D1, so the D1 stand-in handled the request.
    const tables = db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'file%'").all() as { name: string }[];
    expect(tables.map((t) => t.name).sort()).toEqual(['file_parts', 'files']);
  });
});
