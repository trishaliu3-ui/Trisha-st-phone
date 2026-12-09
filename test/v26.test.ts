import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, readZip, writeZip } from '../src/core/zip.ts';

test('备份 zip：写进去再读出来一样（中文文件名、二进制）', async () => {
  const enc = new TextEncoder();
  const bin = new Uint8Array(3000).map((_, i) => (i * 37) % 256);
  const zip = writeZip([
    { name: 'manifest.json', data: enc.encode('{"format":"stphone-backup"}') },
    { name: 'books/第一本.json', data: enc.encode('{"title":"晴天"}') },
    { name: 'music/a.wav', data: bin },
  ]);
  const back = await readZip(zip);
  assert.equal(new TextDecoder().decode(back.get('books/第一本.json')), '{"title":"晴天"}');
  assert.deepEqual([...back.get('music/a.wav')!], [...bin]);
  assert.equal(crc32(enc.encode('123456789')), 0xcbf43926);
});
