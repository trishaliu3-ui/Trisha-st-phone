/**
 * 表情商店：从公开授权的表情库下载到“我的表情”，自带中文含义，人物也能按含义发。
 * - Fluent Emoji 3D（Microsoft，MIT 许可）
 * - OpenMoji（CC BY-SA 4.0，需要署名：OpenMoji – the open-source emoji and icon project）
 * 每个表情依次试几个镜像（国内能用的 npmmirror 在前），都失败就换另一个风格，最后告诉你哪些没下载到。
 * 下载好的图存在本机素材库，以后不用联网。
 */
import { itemUrls, meaningFromName, PACKS, parseStickerLinks, STYLE_INFO, type Item, type Pack, type StickerStyle } from '../core/sticker-packs.ts';
import { saveSettings } from '../host/st.ts';
import { saveImage } from './assets.ts';
import { readZip } from '../core/zip.ts';
import { h, icon } from './dom.ts';
import type { Phone, View } from './phone.ts';
import { nav } from './social-views.ts';

async function fetchImage(url: string): Promise<Blob> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ctl.signal, mode: 'cors' });
    if (!r.ok) throw new Error(String(r.status));
    const b = await r.blob();
    if (b.size < 100) throw new Error('空文件');
    return b;
  } finally {
    clearTimeout(t);
  }
}

/** SVG → 256px PNG（素材库只收位图） */
async function toPng(blob: Blob): Promise<Blob> {
  const isSvg = blob.type.includes('svg') || (await blob.slice(0, 200).text()).includes('<svg');
  if (!isSvg) return blob;
  const url = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('SVG 无法解码'));
      img.src = url;
    });
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    // OpenMoji 的 SVG 四周有留白，稍微放大一点
    c.getContext('2d')!.drawImage(img, -24, -24, 304, 304);
    return await new Promise<Blob>((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('转换失败'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function download(it: Item, style: StickerStyle): Promise<{ blob: Blob; style: StickerStyle }> {
  const order: StickerStyle[] = style === 'fluent' ? ['fluent', 'openmoji'] : ['openmoji', 'fluent'];
  for (const st of order)
    for (const u of itemUrls(it, st)) {
      try {
        return { blob: await toPng(await fetchImage(u)), style: st };
      } catch {
        /* 换下一个地址 */
      }
    }
  throw new Error('都下载不了');
}

export interface InstallResult {
  added: number;
  skipped: number;
  failed: string[];
  /** 用了另一个风格代替的 */
  swapped: number;
}

export async function installPack(phone: Phone, pack: Pack, style: StickerStyle, onProgress?: (done: number, total: number) => void): Promise<InstallResult> {
  const s = phone.settings;
  s.stickerStore ??= {};
  const res: InstallResult = { added: 0, skipped: 0, failed: [], swapped: 0 };
  let done = 0;
  for (const it of pack.items) {
    const key = `${style}:${it.e}`;
    const have = s.stickerStore[key];
    if (have && s.stickers.some(x => x.id === have)) {
      res.skipped++;
      onProgress?.(++done, pack.items.length);
      continue;
    }
    try {
      const got = await download(it, style);
      const ext = got.blob.type.includes('webp') ? 'webp' : 'png';
      const file = new File([got.blob], `${it.meaning}.${ext}`, { type: got.blob.type || 'image/png' });
      const id = await saveImage(file, 'sticker', `${it.meaning} · ${got.style === 'fluent' ? 'Fluent' : 'OpenMoji'}`);
      s.stickers = [...s.stickers.filter(x => x.id !== id), { id, meaning: it.meaning }];
      s.stickerStore[key] = id;
      res.added++;
      if (got.style !== style) res.swapped++;
      saveSettings();
    } catch {
      res.failed.push(it.meaning);
    }
    onProgress?.(++done, pack.items.length);
  }
  return res;
}

export function stickerStoreView(onDone?: () => void) {
  return (phone: Phone): View => {
    let style: StickerStyle = 'fluent';
    let busy = false;
    const body = h('div', { class: 'sp-app-body sp-settings sp-ststore' });
    const draw = () => {
      body.replaceChildren(
        h('p', { class: 'sp-set-note' }, '这些表情来自公开授权的开源表情库，下载后存在这台设备，自带中文含义（可以改），人物会按含义发。需要能访问 npmmirror / jsDelivr / GitHub 其中之一。'),
        h(
          'div',
          { class: 'sp-ststore-styles' },
          (Object.keys(STYLE_INFO) as StickerStyle[]).map(k => h('button', { class: `sp-chip${style === k ? ' sp-on' : ''}`, onclick: () => ((style = k), draw()) }, STYLE_INFO[k].name)),
        ),
        ...PACKS.map(p => {
          const status = h('small', { class: 'sp-ststore-status' });
          const preview = h('div', { class: 'sp-ststore-prev' }, p.items.slice(0, 10).map(it => h('span', null, it.e)));
          const btn = h('button', { class: 'sp-btn-small' }, '下载') as HTMLButtonElement;
          btn.addEventListener('click', async () => {
            if (busy) return;
            busy = true;
            btn.disabled = true;
            const r = await installPack(phone, p, style, (d, t) => (status.textContent = `下载中 ${d}/${t}`));
            busy = false;
            btn.disabled = false;
            status.textContent = [r.added ? `新增 ${r.added} 个` : '', r.skipped ? `${r.skipped} 个已经有了` : '', r.swapped ? `${r.swapped} 个换成了另一种风格` : '', r.failed.length ? `没下载到：${r.failed.join('、')}` : ''].filter(Boolean).join('；');
            if (r.failed.length === p.items.length) phone.toast('一个都没下载到：可能是网络连不上这些表情库');
            else if (r.added) phone.toast(`已加入 ${r.added} 个表情`);
            onDone?.();
          });
          return h('div', { class: 'sp-ststore-pack' }, h('div', { class: 'sp-ststore-head' }, h('span', null, h('b', null, p.name), h('small', null, p.desc)), btn), preview, status);
        }),
        importSection(phone, onDone),
        h(
          'div',
          { class: 'sp-set-section' },
          h('div', { class: 'sp-set-title' }, '来源与授权'),
          ...(Object.keys(STYLE_INFO) as StickerStyle[]).map(k => h('p', { class: 'sp-set-note' }, `${STYLE_INFO[k].credit}（${STYLE_INFO[k].license}）`)),
          h('p', { class: 'sp-set-note' }, '表情图在素材库里的名字带着来源；不想要的可以在 设置 → 素材库 删除。'),
        ),
      );
    };
    draw();
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '表情商店'), body);
    return { el };
  };
}

export const storeIcon = () => icon('bag', 22);

// ---------- 导入自己的表情包 ----------

const IMG_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

async function addOne(phone: Phone, blob: Blob, name: string, meaning: string): Promise<boolean> {
  try {
    const file = new File([blob], name, { type: blob.type });
    const id = await saveImage(file, 'sticker', meaning || name);
    if (meaning) phone.settings.stickers = [...phone.settings.stickers.filter(x => x.id !== id), { id, meaning }];
    return true;
  } catch {
    return false;
  }
}

/** 选多张图片或压缩包：文件名就是含义 */
export async function importStickerFiles(phone: Phone, files: File[], onProgress?: (n: number) => void): Promise<{ added: number; noMeaning: number; failed: string[] }> {
  const res = { added: 0, noMeaning: 0, failed: [] as string[] };
  const items: { name: string; blob: Blob }[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      try {
        const entries = await readZip(new Uint8Array(await f.arrayBuffer()));
        for (const [n, data] of entries) {
          const ext = n.split('.').pop()?.toLowerCase() ?? '';
          if (IMG_EXT[ext] && !/(^|\/)(__MACOSX|\.)/.test(n)) items.push({ name: n, blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: IMG_EXT[ext] }) });
        }
      } catch {
        res.failed.push(f.name);
      }
    } else if (f.type.startsWith('image/')) items.push({ name: f.name, blob: f });
  }
  for (const it of items) {
    const m = meaningFromName(it.name);
    if (await addOne(phone, it.blob, it.name.split('/').pop() ?? it.name, m)) {
      res.added++;
      if (!m) res.noMeaning++;
    } else res.failed.push(it.name);
    onProgress?.(res.added + res.failed.length);
  }
  saveSettings();
  return res;
}

function importSection(phone: Phone, onDone?: () => void): HTMLElement {
  const status = h('small', { class: 'sp-ststore-status' });
  const file = h('input', { type: 'file', multiple: true, accept: 'image/*,.zip', class: 'sp-hidden' }) as HTMLInputElement;
  file.addEventListener('change', async () => {
    const fs = [...(file.files ?? [])];
    file.value = '';
    if (!fs.length) return;
    status.textContent = '导入中…';
    const r = await importStickerFiles(phone, fs, n => (status.textContent = `导入中 ${n}`));
    status.textContent = [`加了 ${r.added} 个`, r.noMeaning ? `${r.noMeaning} 个没读出含义，去“我的表情”里补` : '', r.failed.length ? `失败：${r.failed.slice(0, 5).join('、')}${r.failed.length > 5 ? '…' : ''}` : ''].filter(Boolean).join('；');
    onDone?.();
  });
  const links = h('textarea', { class: 'sp-field', rows: 4, placeholder: '一行一个链接，前面可以写含义：\n无语 https://…/a.gif\nhttps://…/开心.png' }) as HTMLTextAreaElement;
  const linkBtn = h('button', { class: 'sp-mini-btn' }, '从链接导入') as HTMLButtonElement;
  linkBtn.addEventListener('click', async () => {
    const list = parseStickerLinks(links.value);
    if (!list.length) return phone.toast('没读到链接');
    linkBtn.disabled = true;
    let added = 0;
    const failed: string[] = [];
    for (const it of list) {
      status.textContent = `下载中 ${added + failed.length + 1}/${list.length}`;
      try {
        const r = await fetch(it.url, { mode: 'cors' });
        if (!r.ok) throw new Error();
        const blob = await r.blob();
        if (!blob.type.startsWith('image/')) throw new Error();
        if (await addOne(phone, blob, it.meaning || 'sticker', it.meaning)) added++;
        else failed.push(it.meaning || it.url);
      } catch {
        failed.push(it.meaning || it.url.slice(0, 30));
      }
    }
    saveSettings();
    linkBtn.disabled = false;
    if (added) links.value = '';
    status.textContent = [`加了 ${added} 个`, failed.length ? `没下载到：${failed.slice(0, 5).join('、')}（有的网站不让别处直接下载，可以先存到本地再选文件导入）` : ''].filter(Boolean).join('；');
    onDone?.();
  });
  return h(
    'div',
    { class: 'sp-set-section' },
    h('div', { class: 'sp-set-title' }, '导入自己的表情包'),
    h('p', { class: 'sp-set-note' }, '可以一次选很多张图片，或者整个压缩包。文件名就是含义（比如“无语.gif”）。'),
    h('div', { class: 'sp-api-row' }, h('button', { class: 'sp-mini-btn', onclick: () => file.click() }, '选图片或压缩包'), file),
    h('div', { class: 'sp-set-row sp-set-block' }, links),
    h('div', { class: 'sp-api-row' }, linkBtn),
    status,
  );
}
