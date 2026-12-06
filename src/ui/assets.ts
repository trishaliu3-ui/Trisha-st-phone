/**
 * 本机素材库（图片）：存浏览器 IndexedDB，刷新和重启后仍在。
 * 只保存外观素材（聊天背景、气泡图片等），不发给模型，也不进入聊天存档。
 * 清除浏览器网站数据会删除这些图片；以后的“完整备份”会把它们打包带走。
 */

const DB = 'stphone-assets';
const STORE = 'images';
const MAX_INPUT = 15 * 1024 * 1024;
const MAX_SIDE = 1600;
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

interface Record_ {
  id: string;
  blob: Blob;
  name: string;
  w: number;
  h: number;
  created: number;
}

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本机素材库'));
  });
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    d =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error ?? new Error('素材库读写失败'));
        t.onabort = () => reject(t.error ?? new Error('素材库写入被中止（可能是存储空间不足）'));
      }),
  );
}

async function decode(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error('这张图片无法解码，换一张 PNG、JPEG 或 WebP 试试');
  }
}

/** 校验并压缩后保存，返回素材 ID。动图（GIF）原样保存以保留动画。 */
export async function saveImage(file: File): Promise<string> {
  if (!TYPES.includes(file.type)) throw new Error('只支持 PNG、JPEG、WebP、GIF 图片');
  if (file.size > MAX_INPUT) throw new Error('图片太大（超过 15MB）');
  const bmp = await decode(file);
  let blob: Blob = file;
  let { width: w, height: h } = bmp;
  if (file.type !== 'image/gif' && (Math.max(w, h) > MAX_SIDE || file.size > 1.5 * 1024 * 1024)) {
    const k = Math.min(1, MAX_SIDE / Math.max(w, h));
    w = Math.round(w * k);
    h = Math.round(h * k);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')?.drawImage(bmp, 0, 0, w, h);
    // 保留透明：PNG/WebP 用 WebP 压缩
    blob = await new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('压缩失败'))), 'image/webp', 0.9));
  }
  bmp.close();
  const id = `img_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await tx('readwrite', s => s.put({ id, blob, name: file.name, w, h, created: Date.now() } satisfies Record_));
  return id;
}

const urls = new Map<string, string>();

export async function imageUrl(id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const hit = urls.get(id);
  if (hit) return hit;
  try {
    const rec = (await tx<Record_ | undefined>('readonly', s => s.get(id) as IDBRequest<Record_ | undefined>)) ?? null;
    if (!rec) return null;
    const url = URL.createObjectURL(rec.blob);
    urls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

export async function deleteImage(id: string): Promise<void> {
  const u = urls.get(id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(id);
  await tx('readwrite', s => s.delete(id));
}

/** 弹出文件选择并保存，返回素材 ID；取消返回 null。 */
export function pickImage(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = TYPES.join(',');
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      saveImage(f).then(resolve, reject);
    };
    input.click();
  });
}

/** 估算本站存储用量 */
export async function storageUsage(): Promise<string> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (!e?.usage) return '未知';
    return `${(e.usage / 1024 / 1024).toFixed(1)}MB`;
  } catch {
    return '未知';
  }
}
