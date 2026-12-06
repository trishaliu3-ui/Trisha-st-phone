/**
 * 网络图片（可选，默认关闭）：从开放授权的图库搜“差不多的样子”，用来给商品配图。
 * 先试 Openverse，再试维基共享资源。找到的图存进素材库（分类“商品图”，含义里写明来源和授权），
 * 之后不再重复请求。搜索词会发给这些网站，所以在设置里由用户自己打开。
 */
import { imageUrl, saveImage, updateImage } from './assets.ts';

export interface WebImage {
  url: string;
  credit: string;
}

async function getJson(url: string): Promise<any> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function openverse(q: string): Promise<WebImage[]> {
  const j = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=6&mature=false`);
  return ((j?.results as any[]) ?? [])
    .filter(r => r?.thumbnail || r?.url)
    .map(r => ({ url: String(r.thumbnail || r.url), credit: `${r.creator ? `${r.creator} · ` : ''}${String(r.license ?? '').toUpperCase()} ${r.license_version ?? ''} · Openverse`.trim() }));
}

async function commons(q: string): Promise<WebImage[]> {
  const j = await getJson(
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=480&format=json&origin=*`,
  );
  const pages = Object.values((j?.query?.pages as Record<string, any>) ?? {});
  return pages
    .map(p => p?.imageinfo?.[0])
    .filter(i => i?.thumburl)
    .map(i => {
      const m = i.extmetadata ?? {};
      const artist = String(m.Artist?.value ?? '').replace(/<[^>]+>/g, '').trim();
      return { url: String(i.thumburl), credit: `${artist ? `${artist.slice(0, 30)} · ` : ''}${String(m.LicenseShortName?.value ?? '')} · Wikimedia Commons`.trim() };
    });
}

const cache = new Map<string, Promise<WebImage[]>>();

export function searchImages(q: string): Promise<WebImage[]> {
  const key = q.trim().toLowerCase();
  if (!cache.has(key))
    cache.set(
      key,
      (async () => {
        const a = await openverse(key);
        return a.length ? a : commons(key);
      })(),
    );
  return cache.get(key)!;
}

/** 下载第 n 张结果存进素材库，返回素材 ID；失败返回 null */
export async function fetchToLibrary(q: string, n: number, name: string): Promise<{ asset: string; credit: string; total: number } | null> {
  const list = await searchImages(q);
  if (!list.length) return null;
  const pick = list[n % list.length]!;
  try {
    const r = await fetch(pick.url);
    if (!r.ok) return null;
    const blob = await r.blob();
    const type = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
    const file = new File([blob], `${name.slice(0, 20)}.${type.split('/')[1] ?? 'jpg'}`, { type });
    const asset = await saveImage(file, 'shop', name.slice(0, 30));
    await updateImage(asset, { meaning: `网络图片：${pick.credit}` });
    return { asset, credit: pick.credit, total: list.length };
  } catch {
    return null;
  }
}

export { imageUrl };
