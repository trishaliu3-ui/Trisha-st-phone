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
  /** 素材库分类：wallpaper / chatbg / bubble / avatar / ear / head / back / charm / sticker / cover / other */
  kind?: string;
  /** 表情的含义（发给模型的文字） */
  meaning?: string;
  /** 放进回收站的时间（7 天后真正删除） */
  trashed?: number;
}

const TRASH_DAYS = 7;

/** 素材库里的一项（不含图片本身） */
export interface AssetInfo {
  id: string;
  name: string;
  kind: string;
  w: number;
  h: number;
  created: number;
  meaning?: string;
}

export const ASSET_KINDS: { id: string; label: string }[] = [
  { id: 'wallpaper', label: '壁纸' },
  { id: 'chatbg', label: '聊天背景' },
  { id: 'bubble', label: '气泡' },
  { id: 'avatar', label: '头像' },
  { id: 'sticker', label: '表情' },
  { id: 'back', label: '手机背面' },
  { id: 'ear', label: '耳朵' },
  { id: 'head', label: '公仔头' },
  { id: 'charm', label: '挂饰' },
  { id: 'cover', label: '朋友圈封面' },
  { id: 'photo', label: '相册照片' },
  { id: 'shop', label: '商品图' },
  { id: 'icon', label: 'App 图标' },
  { id: 'other', label: '其他' },
];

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
export async function saveImage(file: File, kind = 'other', name?: string): Promise<string> {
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
  await tx('readwrite', s => s.put({ id, blob, name: name ?? file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 30), w, h, created: Date.now(), kind } satisfies Record_));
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
export function pickImage(kind = 'other'): Promise<string | null> {
  return pickImages(kind, false).then(r => r[0] ?? null);
}

/** 选择一张或多张图片存进素材库，返回素材 ID 列表（失败的跳过并在最后报错） */
export function pickImages(kind: string, multiple = true): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = TYPES.join(',');
    input.multiple = multiple;
    input.onchange = async () => {
      const files = [...(input.files ?? [])];
      const ids: string[] = [];
      let err: Error | null = null;
      for (const f of files) {
        try {
          ids.push(await saveImage(f, kind));
        } catch (e) {
          err = e as Error;
        }
      }
      if (!ids.length && err) reject(err);
      else resolve(ids);
    };
    input.click();
  });
}

/** 素材库列表（新的在前）；kind 为空时列出全部 */
export async function listImages(kind?: string): Promise<AssetInfo[]> {
  try {
    const all = (await tx<Record_[]>('readonly', s => s.getAll() as IDBRequest<Record_[]>)) ?? [];
    return all
      .filter(r => !r.trashed)
      .map(r => ({ id: r.id, name: r.name, kind: r.kind ?? 'other', w: r.w, h: r.h, created: r.created, ...(r.meaning ? { meaning: r.meaning } : {}) }))
      .filter(r => !kind || r.kind === kind)
      .sort((a, b) => b.created - a.created);
  } catch {
    return [];
  }
}

// ---------- 回收站：删掉的图片先留 7 天 ----------

async function getRec(id: string): Promise<Record_ | undefined> {
  return (await tx<Record_ | undefined>('readonly', s => s.get(id) as IDBRequest<Record_ | undefined>)) ?? undefined;
}

/** 放进回收站（素材库里不再显示，7 天内可以恢复） */
export async function trashImage(id: string): Promise<void> {
  const r = await getRec(id);
  if (r) await tx('readwrite', s => s.put({ ...r, trashed: Date.now() }));
}

export async function restoreImage(id: string): Promise<void> {
  const r = await getRec(id);
  if (!r) return;
  delete r.trashed;
  await tx('readwrite', s => s.put(r));
}

/** 回收站里的图片；顺便把超过 7 天的真正删掉 */
export async function listTrashedImages(): Promise<(AssetInfo & { trashed: number })[]> {
  try {
    const all = (await tx<Record_[]>('readonly', s => s.getAll() as IDBRequest<Record_[]>)) ?? [];
    const out: (AssetInfo & { trashed: number })[] = [];
    for (const r of all) {
      if (!r.trashed) continue;
      if (Date.now() - r.trashed > TRASH_DAYS * 86400000) {
        await deleteImage(r.id);
        continue;
      }
      out.push({ id: r.id, name: r.name, kind: r.kind ?? 'other', w: r.w, h: r.h, created: r.created, trashed: r.trashed });
    }
    return out.sort((a, b) => b.trashed - a.trashed);
  } catch {
    return [];
  }
}

/** 改名、改分类、改表情含义 */
export async function updateImage(id: string, patch: { name?: string; kind?: string; meaning?: string }): Promise<void> {
  const rec = await tx<Record_ | undefined>('readonly', s => s.get(id) as IDBRequest<Record_ | undefined>);
  if (!rec) return;
  await tx('readwrite', s => s.put({ ...rec, ...(patch.name !== undefined ? { name: patch.name.slice(0, 30) } : {}), ...(patch.kind ? { kind: patch.kind } : {}), ...(patch.meaning !== undefined ? { meaning: patch.meaning.slice(0, 20) } : {}) }));
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

/** 打包素材（可指定 ID），用于导出备份或分享 */
export async function exportImages(ids?: string[]): Promise<{ id: string; name: string; kind: string; meaning?: string; data: string }[]> {
  const all = (await tx<Record_[]>('readonly', s => s.getAll() as IDBRequest<Record_[]>)) ?? [];
  const out = [];
  for (const r of all) {
    if (ids && !ids.includes(r.id)) continue;
    out.push({ id: r.id, name: r.name, kind: r.kind ?? 'other', ...(r.meaning ? { meaning: r.meaning } : {}), data: await blobToDataUrl(r.blob) });
  }
  return out;
}

/** 导入打包的素材：已有同 ID 的跳过；返回导入数量 */
export async function importImages(list: { id: string; name: string; kind?: string; meaning?: string; data: string }[]): Promise<number> {
  let n = 0;
  for (const it of list) {
    if (!/^img_[a-z0-9]+$/i.test(it.id) || !String(it.data).startsWith('data:image/')) continue;
    const exists = await tx<Record_ | undefined>('readonly', s => s.get(it.id) as IDBRequest<Record_ | undefined>);
    if (exists) continue;
    const blob = await (await fetch(it.data)).blob();
    if (!TYPES.includes(blob.type)) continue;
    const bmp = await decode(blob);
    const { width: w, height: h } = bmp;
    bmp.close();
    await tx('readwrite', s => s.put({ id: it.id, blob, name: String(it.name ?? '').slice(0, 30), w, h, created: Date.now(), kind: it.kind ?? 'other', ...(it.meaning ? { meaning: String(it.meaning).slice(0, 20) } : {}) } satisfies Record_));
    n++;
  }
  return n;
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
