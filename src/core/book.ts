/**
 * 小说导入：txt（自动识别 UTF-8 / GBK）和 epub（自带的简单 zip 读取，不依赖第三方库）。
 * 只做纯计算，存储在界面层（浏览器本地）。
 */

export interface Chapter {
  title: string;
  text: string;
}

export interface ParsedBook {
  title: string;
  author: string;
  chapters: Chapter[];
}

/** 文本解码：先按 UTF-8 严格解码，失败再按 GB18030（兼容 GBK / GB2312） */
export function decodeText(buf: Uint8Array): string {
  // BOM
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return new TextDecoder('utf-8').decode(buf.subarray(3));
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buf);
    } catch {
      return new TextDecoder('utf-8').decode(buf);
    }
  }
}

const CN_NUM = '0-9０-９零〇一二三四五六七八九十百千万两';
const HEADING = new RegExp(
  `^[ \\t　]*((第[${CN_NUM}]+[章节回卷部集篇幕话][^\\n]{0,30})|((序章|序言|楔子|引子|尾声|后记|番外|终章)[^\\n]{0,30})|((chapter|CHAPTER|Chapter)[ \\t]+[0-9IVXLC]+[^\\n]{0,40}))[ \\t　]*$`,
  'gm',
);
const CHUNK = 6000;

/** 规整文本：统一换行，去掉多余空行 */
export function normalize(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/\n[ \t　]*\n([ \t　]*\n)+/g, '\n\n')
    .trim();
}

/** 按“第X章”等标题分章；没有标题时按长度切段 */
export function splitChapters(raw: string): Chapter[] {
  const text = normalize(raw);
  const marks = [...text.matchAll(HEADING)].map(m => ({ at: m.index!, title: m[0].trim() }));
  const out: Chapter[] = [];
  if (marks.length >= 2) {
    const pre = text.slice(0, marks[0]!.at).trim();
    if (pre.length > 50) out.push({ title: '开始', text: pre });
    marks.forEach((m, i) => {
      const end = i + 1 < marks.length ? marks[i + 1]!.at : text.length;
      const body = text.slice(m.at + m.title.length, end).replace(/^[ \t　]*\n/, '').trim();
      out.push({ title: m.title.slice(0, 40), text: body });
    });
    return out.filter(c => c.text || c.title);
  }
  // 没有章节标题：按段落凑到大约 CHUNK 字一节
  const paras = text.split(/\n+/);
  let cur = '';
  for (const p of paras) {
    if (cur.length + p.length > CHUNK && cur) {
      out.push({ title: `第 ${out.length + 1} 节`, text: cur.trim() });
      cur = '';
    }
    cur += `${p}\n`;
  }
  if (cur.trim()) out.push({ title: `第 ${out.length + 1} 节`, text: cur.trim() });
  return out.length ? out : [{ title: '正文', text }];
}

/** 从文件名猜书名和作者：《书名》作者 / 书名-作者 / 书名 by 作者 */
export function guessTitle(fileName: string): { title: string; author: string } {
  const base = fileName.replace(/\.[^.]+$/, '').trim();
  const m1 = /《([^》]+)》\s*(?:[(（]?作者[：:]?)?\s*([^)）]*)/.exec(base);
  if (m1) return { title: m1[1]!.trim(), author: (m1[2] ?? '').replace(/[)）]$/, '').trim() };
  const m2 = /^(.+?)\s*(?:[-—_]|by)\s*(.+)$/i.exec(base);
  if (m2 && m2[2]!.length <= 20) return { title: m2[1]!.trim(), author: m2[2]!.trim() };
  return { title: base || '未命名', author: '' };
}

export function parseTxt(buf: Uint8Array, fileName: string): ParsedBook {
  const text = decodeText(buf);
  const g = guessTitle(fileName);
  // 文件开头写了《书名》和“作者：”就用它们，比文件名可靠
  const top = text.slice(0, 500);
  const t = /^\s*《([^》\n]{1,40})》/.exec(top)?.[1];
  const head = /作者[：:]\s*([^\n]{1,20})/.exec(top);
  return { title: t?.trim() || g.title, author: head?.[1]?.trim() || g.author, chapters: splitChapters(text) };
}

// ---------- epub ----------

interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  offset: number;
}

function readZip(buf: Uint8Array): Map<string, ZipEntry> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // 找中央目录结尾记录
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('不是有效的 epub（zip）文件');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, ZipEntry>();
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    // 本地文件头里的文件名和扩展字段长度可能和中央目录不同
    const lNameLen = dv.getUint16(local + 26, true);
    const lExtraLen = dv.getUint16(local + 28, true);
    out.set(name, { name, method, compSize, offset: local + 30 + lNameLen + lExtraLen });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function entryText(buf: Uint8Array, zip: Map<string, ZipEntry>, name: string): Promise<string | null> {
  const e = zip.get(name) ?? zip.get(decodeURIComponent(name));
  if (!e) return null;
  const raw = buf.subarray(e.offset, e.offset + e.compSize);
  const data = e.method === 0 ? raw : e.method === 8 ? await inflate(raw) : null;
  return data ? new TextDecoder().decode(data) : null;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’' };

/** 把 xhtml 变成纯文本段落 */
export function htmlToText(html: string): { title: string; text: string } {
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const title = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(body)?.[1]?.replace(/<[^>]+>/g, '').trim() ?? '';
  const text = body
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|section)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, k: string) => (k[0] === '#' ? String.fromCodePoint(k[1]?.toLowerCase() === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1))) : (ENT[k.toLowerCase()] ?? m)));
  return { title: decodeEnt(title), text: normalize(text) };
}

function decodeEnt(s: string): string {
  return s.replace(/&([a-z]+);/gi, (m, k: string) => ENT[k.toLowerCase()] ?? m);
}

function resolvePath(base: string, rel: string): string {
  const parts = (base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '').concat(rel.split('#')[0]!).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

export async function parseEpub(buf: Uint8Array, fileName: string): Promise<ParsedBook> {
  const zip = readZip(buf);
  const container = await entryText(buf, zip, 'META-INF/container.xml');
  const opfPath = container ? /full-path="([^"]+)"/.exec(container)?.[1] : [...zip.keys()].find(k => k.endsWith('.opf'));
  if (!opfPath) throw new Error('epub 里找不到目录文件');
  const opf = (await entryText(buf, zip, opfPath)) ?? '';
  const title = decodeEnt(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf)?.[1]?.trim() ?? '') || guessTitle(fileName).title;
  const author = decodeEnt(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i.exec(opf)?.[1]?.trim() ?? '');
  const manifest = new Map<string, string>();
  for (const m of opf.matchAll(/<item\b[^>]*>/gi)) {
    const id = /\bid="([^"]+)"/.exec(m[0])?.[1];
    const href = /\bhref="([^"]+)"/.exec(m[0])?.[1];
    if (id && href) manifest.set(id, resolvePath(opfPath, href));
  }
  const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/gi)].map(m => manifest.get(m[1]!)).filter((x): x is string => !!x);
  const chapters: Chapter[] = [];
  for (const path of spine) {
    const html = await entryText(buf, zip, path);
    if (!html) continue;
    const { title: t, text } = htmlToText(html);
    if (text.length < 20 && !t) continue;
    // 正文第一行就是标题时去掉，避免重复
    const body = t && text.startsWith(t) ? text.slice(t.length).trim() : text;
    chapters.push({ title: (t || `第 ${chapters.length + 1} 节`).slice(0, 40), text: body });
  }
  if (!chapters.length) throw new Error('这本 epub 里没有读到正文');
  return { title, author, chapters };
}

export async function parseBook(buf: Uint8Array, fileName: string): Promise<ParsedBook> {
  return /\.epub$/i.test(fileName) ? parseEpub(buf, fileName) : parseTxt(buf, fileName);
}
