import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeText, guessTitle, htmlToText, parseBook, splitChapters } from '../src/core/book.ts';

test('小说 txt：UTF-8 / GBK 自动识别，按章节切分，文件名猜书名', async () => {
  const utf = new TextEncoder().encode('作者：江南\n\n第一章 初雪\n雪下了一夜。\n\n第二章 重逢\n他站在门口。');
  const b = await parseBook(utf, '《雪落青川》江南.txt');
  assert.equal(b.title, '雪落青川');
  assert.equal(b.author, '江南');
  assert.deepEqual(b.chapters.map(c => c.title), ['第一章 初雪', '第二章 重逢']);
  assert.equal(b.chapters[1]!.text, '他站在门口。');
  // GBK：“第一章”
  const gbk = new Uint8Array([0xb5, 0xda, 0xd2, 0xbb, 0xd5, 0xc2]);
  assert.equal(decodeText(gbk), '第一章');
  // 没有章节标题：按长度切
  const long = Array.from({ length: 30 }, (_, i) => `段落${i}`.padEnd(400, '字')).join('\n');
  assert.ok(splitChapters(long).length >= 2);
  assert.deepEqual(guessTitle('三体-刘慈欣.txt'), { title: '三体', author: '刘慈欣' });
  assert.equal(htmlToText('<html><body><h1>序章</h1><p>你好&amp;再见</p><p>第二段</p></body></html>').text, '序章\n你好&再见\n第二段');
});

/** 拼一个最小的 epub（zip，一个文件压缩、其余不压缩） */
async function makeEpub(files: Record<string, string>): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text);
    const deflate = name.endsWith('.xhtml');
    const data = deflate ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : raw;
    const nm = enc.encode(name);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(8, deflate ? 8 : 0, true);
    lh.setUint32(18, data.length, true);
    lh.setUint32(22, raw.length, true);
    lh.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(lh.buffer), nm, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(10, deflate ? 8 : 0, true);
    ch.setUint32(20, data.length, true);
    ch.setUint32(24, raw.length, true);
    ch.setUint16(28, nm.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), nm);
    offset += 30 + nm.length + data.length;
  }
  const cdSize = central.reduce((n, x) => n + x.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, x) => n + x.length, 0));
  let p = 0;
  for (const x of all) out.set(x, (p += x.length) - x.length);
  return out;
}

test('小说 epub：读目录和正文', async () => {
  const buf = await makeEpub({
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    'OEBPS/content.opf': '<package><metadata><dc:title>夜航船</dc:title><dc:creator>某某</dc:creator></metadata><manifest><item id="c1" href="text/c1.xhtml"/><item id="c2" href="text/c2.xhtml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
    'OEBPS/text/c1.xhtml': '<html><body><h2>第一章</h2><p>船在夜里开。</p></body></html>',
    'OEBPS/text/c2.xhtml': '<html><body><h2>第二章</h2><p>天亮了。</p></body></html>',
  });
  const b = await parseBook(buf, 'x.epub');
  assert.equal(b.title, '夜航船');
  assert.equal(b.author, '某某');
  assert.deepEqual(b.chapters.map(c => [c.title, c.text]), [['第一章', '船在夜里开。'], ['第二章', '天亮了。']]);
});
