/**
 * 书架：小说存在浏览器 IndexedDB 里，所有聊天共用，关掉网页也不会丢。
 * 不进入聊天存档，也不会整本发给模型；只有你分享的片段会进入聊天。
 */
import { parseBook, type Chapter } from '../core/book.ts';

const DB = 'stphone-books';
const META = 'meta';
const TEXT = 'text';
export const MAX_BOOK = 40 * 1024 * 1024;

export interface BookMark {
  id: string;
  ch: number;
  text: string;
  note?: string;
  at: number;
}

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  size: number;
  added: number;
  opened: number;
  chapters: string[];
  /** 读到哪：章节 + 章内滚动比例 */
  progress: { ch: number; ratio: number };
  marks: BookMark[];
  /** 书签（章节 + 比例） */
  bookmarks: { ch: number; ratio: number; label: string; at: number }[];
  words: number;
}

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: 'id' });
      req.result.createObjectStore(TEXT, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开书架'));
  });
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then(
    d =>
      new Promise((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error ?? new Error('书架读写失败'));
      }),
  );
}

export async function listBooks(): Promise<BookMeta[]> {
  const all = ((await tx<BookMeta[]>(META, 'readonly', s => s.getAll())) ?? []) as BookMeta[];
  return all.sort((a, b) => b.opened - a.opened || b.added - a.added);
}

export async function getBook(id: string): Promise<BookMeta | undefined> {
  return (await tx<BookMeta>(META, 'readonly', s => s.get(id))) as BookMeta | undefined;
}

export async function getChapters(id: string): Promise<Chapter[]> {
  const r = (await tx<{ id: string; chapters: Chapter[] }>(TEXT, 'readonly', s => s.get(id))) as { chapters: Chapter[] } | undefined;
  return r?.chapters ?? [];
}

export async function saveMeta(m: BookMeta): Promise<void> {
  await tx(META, 'readwrite', s => void s.put(m));
}

export async function deleteBook(id: string): Promise<void> {
  await tx(META, 'readwrite', s => void s.delete(id));
  await tx(TEXT, 'readwrite', s => void s.delete(id));
}

export async function importBook(file: File): Promise<BookMeta> {
  if (file.size > MAX_BOOK) throw new Error('文件太大了（最多 40 MB）');
  if (!/\.(txt|epub)$/i.test(file.name)) throw new Error('只支持 txt 和 epub');
  const buf = new Uint8Array(await file.arrayBuffer());
  const book = await parseBook(buf, file.name);
  const id = `bk_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const meta: BookMeta = {
    id,
    title: book.title.slice(0, 60),
    author: book.author.slice(0, 30),
    size: file.size,
    added: Date.now(),
    opened: 0,
    chapters: book.chapters.map(c => c.title),
    progress: { ch: 0, ratio: 0 },
    marks: [],
    bookmarks: [],
    words: book.chapters.reduce((n, c) => n + c.text.length, 0),
  };
  await tx(TEXT, 'readwrite', s => void s.put({ id, chapters: book.chapters }));
  await saveMeta(meta);
  return meta;
}

export function pickBookFiles(): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.txt,.epub,text/plain,application/epub+zip';
    input.multiple = true;
    // 放进页面里再点：有的浏览器不给没挂在页面上的输入框发 change
    input.style.display = 'none';
    document.body.append(input);
    input.addEventListener('change', () => (resolve([...(input.files ?? [])]), input.remove()));
    input.click();
  });
}

/** 备份恢复：整本书（目录信息 + 正文），已有同 ID 的跳过 */
export async function restoreBook(meta: BookMeta, chapters: Chapter[]): Promise<boolean> {
  if (await getBook(meta.id)) return false;
  await tx(TEXT, 'readwrite', s => void s.put({ id: meta.id, chapters }));
  await saveMeta(meta);
  return true;
}
