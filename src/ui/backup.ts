/**
 * 完整备份 / 恢复：打包成一个 .zip。
 * - 这个聊天的手机存档（聊天、朋友圈、广场、订单、信件、通话……）
 * - 设置和外观（API 密钥默认不放进去）
 * - 素材库图片、书架、音乐库（音频可选，可能很大）
 * 恢复时一项一项选；素材、书、歌已有同一个的会跳过，不会覆盖。
 */
import { ask } from './confirm.ts';
import { readZip, writeZip, type ZipFile } from '../core/zip.ts';
import * as host from '../host/st.ts';
import { saveSettings } from '../host/st.ts';
import { exportImages, importImages } from './assets.ts';
import { getChapters, listBooks, restoreBook, type BookMeta } from './books.ts';
import { h } from './dom.ts';
import { listTracks, restoreTrack, trackBlob, type Track } from './music-store.ts';
import type { Phone } from './phone.ts';

const enc = new TextEncoder();
const dec = new TextDecoder();
const json = (name: string, v: unknown): ZipFile => ({ name, data: enc.encode(JSON.stringify(v)) });

/** 这些设置只属于这台设备，不随备份走 */
const DEVICE_ONLY = ['visible', 'pos', 'decorPos', 'scale', 'textSize', 'decorScale', 'usage', 'guideDone', 'guideReply', 'datingAsked', 'lastVersion'];

type Part = 'archive' | 'settings' | 'keys' | 'assets' | 'books' | 'music' | 'audio';
const PART_LABEL: Record<Part, string> = {
  archive: '这个聊天的手机内容（聊天、朋友圈、广场、订单、信件、通话、约会……）',
  settings: '设置和外观（主题、手机壳、主屏幕、装扮方案、表情含义）',
  keys: '包括 API 密钥（只在自己的设备之间用，别发给别人）',
  assets: '素材库图片',
  books: '书架（导入的小说）',
  music: '音乐库（歌名、歌词、封面信息）',
  audio: '包括音频文件（可能很大）',
};

function choose(phone: Phone, title: string, parts: Part[], defaults: Part[], note: string, ok: string): Promise<Set<Part> | null> {
  return new Promise(resolve => {
    const pick = new Set(defaults);
    const close = (v: Set<Part> | null) => (mask.remove(), resolve(v));
    const mask = h(
      'div',
      { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && close(null) },
      h(
        'div',
        { class: 'sp-sheet sp-bk-sheet', role: 'dialog', 'aria-label': title },
        h('div', { class: 'sp-sheet-title' }, title),
        h('p', { class: 'sp-hint' }, note),
        ...parts.map(p =>
          h(
            'label',
            { class: `sp-check-row${p === 'keys' || p === 'audio' ? ' sp-bk-sub' : ''}` },
            h('input', { type: 'checkbox', class: 'sp-check', checked: pick.has(p), onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? pick.add(p) : pick.delete(p)) }),
            PART_LABEL[p],
          ),
        ),
        h('div', { class: 'sp-sheet-btns' }, h('button', { class: 'sp-btn-plain', onclick: () => close(null) }, '取消'), h('button', { class: 'sp-btn-primary', onclick: () => close(pick) }, ok)),
      ),
    );
    phone.activePane.el.append(mask);
  });
}

function download(data: Uint8Array, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/zip' }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => (a.remove(), URL.revokeObjectURL(a.href)), 4000);
}

const extOf = (mime = '') => (/mpeg|mp3/.test(mime) ? 'mp3' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg|opus/.test(mime) ? 'ogg' : /flac/.test(mime) ? 'flac' : /wav/.test(mime) ? 'wav' : /webm/.test(mime) ? 'webm' : 'bin');

export async function exportBackup(phone: Phone): Promise<void> {
  const app = phone.app;
  const all: Part[] = ['archive', 'settings', 'keys', 'assets', 'books', 'music', 'audio'];
  const pick = await choose(phone, '导出备份', app.state ? all : all.filter(p => p !== 'archive'), ['archive', 'settings', 'assets', 'books', 'music'], '打包成一个 .zip 文件。换电脑、换浏览器之前导出一份，到新地方在这里导入。', '导出');
  if (!pick) return;
  phone.toast('正在打包…', 6000);
  try {
    const files: ZipFile[] = [];
    const counts: string[] = [];
    if (pick.has('archive') && app.state) {
      files.push(json('archive.json', app.state));
      counts.push('手机内容');
    }
    if (pick.has('settings')) {
      const s = structuredClone(phone.settings) as unknown as Record<string, unknown>;
      for (const k of DEVICE_ONLY) delete s[k];
      const api = s.api as { profiles?: { key?: string }[] } | undefined;
      if (!pick.has('keys')) for (const p of api?.profiles ?? []) p.key = '';
      files.push(json('settings.json', s));
      counts.push('设置');
    }
    if (pick.has('assets')) {
      const images = await exportImages();
      files.push(json('assets.json', images));
      counts.push(`${images.length} 张图片`);
    }
    if (pick.has('books')) {
      const books = await listBooks();
      for (const b of books) files.push(json(`books/${b.id}.json`, { meta: b, chapters: await getChapters(b.id) }));
      counts.push(`${books.length} 本书`);
    }
    if (pick.has('music')) {
      const tracks = await listTracks();
      files.push(json('music.json', tracks));
      if (pick.has('audio'))
        for (const t of tracks) {
          const blob = t.kind === 'file' ? await trackBlob(t.id) : undefined;
          if (blob) files.push({ name: `music/${t.id}.${extOf(t.mime)}`, data: new Uint8Array(await blob.arrayBuffer()) });
        }
      counts.push(`${tracks.length} 首歌${pick.has('audio') ? '（含音频）' : ''}`);
    }
    const mids = host.chatView().messages.slice(0, 5).map(m => m.mid);
    files.unshift(json('manifest.json', { format: 'stphone-backup', v: 1, created: Date.now(), char: host.names().char, mids, parts: [...pick] }));
    const zip = writeZip(files);
    // 文件名用英文：有的浏览器遇到中文文件名会存成没有扩展名的“download”
    download(zip, `stphone-backup-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.zip`);
    phone.toast(`已导出：${counts.join('、')}（${(zip.length / 1024 / 1024).toFixed(1)} MB）`, 4000);
  } catch (e) {
    phone.toast(`导出失败：${(e as Error).message}`, 4000);
  }
}

export function importBackup(phone: Phone): Promise<void> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.style.display = 'none';
    document.body.append(input);
    input.onchange = async () => {
      const f = input.files?.[0];
      input.remove();
      if (!f) return resolve();
      try {
        await restore(phone, new Uint8Array(await f.arrayBuffer()));
      } catch (e) {
        phone.toast(`导入失败：${(e as Error).message}`, 4000);
      }
      resolve();
    };
    input.click();
  });
}

export async function restore(phone: Phone, buf: Uint8Array): Promise<void> {
  const app = phone.app;
  const zip = await readZip(buf);
  const read = <T>(name: string): T | undefined => {
    const d = zip.get(name);
    return d ? (JSON.parse(dec.decode(d)) as T) : undefined;
  };
  const man = read<{ format: string; char?: string; mids?: string[]; created?: number }>('manifest.json');
  if (man?.format !== 'stphone-backup') throw new Error('不是小手机的备份文件');
  const has: Part[] = [];
  if (zip.has('archive.json')) has.push('archive');
  if (zip.has('settings.json')) has.push('settings');
  if (zip.has('assets.json')) has.push('assets');
  if ([...zip.keys()].some(k => k.startsWith('books/'))) has.push('books');
  if (zip.has('music.json')) has.push('music');
  // 备份的是不是这个聊天：看开头几条楼层的编号
  const here = new Set(host.chatView().messages.slice(0, 5).map(m => m.mid));
  const same = !!man.mids?.some(m => here.has(m));
  const note = `备份时间 ${man.created ? new Date(man.created).toLocaleString() : '未知'}${man.char ? `，角色「${man.char}」` : ''}。图片、书、歌已经有的会跳过，不会覆盖。${
    has.includes('archive') ? (same ? '手机内容会替换这个聊天现在的手机内容。' : '注意：备份里的手机内容不是这个聊天的，换进来以后大部分记录对不上楼层、不会显示，一般不要勾。') : ''
  }`;
  const pick = await choose(phone, '从备份恢复', has, has.filter(p => p !== 'archive' || same), note, '恢复');
  if (!pick) return;
  const done: string[] = [];
  if (pick.has('assets')) done.push(`${await importImages(read('assets.json') ?? [])} 张图片`);
  if (pick.has('books')) {
    let n = 0;
    for (const [name, data] of zip) {
      if (!name.startsWith('books/')) continue;
      const b = JSON.parse(dec.decode(data)) as { meta: BookMeta; chapters: [] };
      if (b?.meta?.id && (await restoreBook(b.meta, b.chapters ?? []))) n++;
    }
    done.push(`${n} 本书`);
  }
  if (pick.has('music')) {
    let n = 0;
    for (const t of read<Track[]>('music.json') ?? []) {
      const file = [...zip.keys()].find(k => k.startsWith(`music/${t.id}.`));
      const blob = file ? new Blob([zip.get(file)! as BlobPart], { type: t.mime || 'audio/mpeg' }) : undefined;
      if (t.kind === 'file' && !blob) continue; // 没带音频的本地歌放不了，跳过
      if (await restoreTrack(t, blob)) n++;
    }
    done.push(`${n} 首歌`);
  }
  if (pick.has('settings')) {
    const s = read<Record<string, unknown>>('settings.json') ?? {};
    const cur = phone.settings as unknown as Record<string, unknown>;
    // 备份里没带密钥时，保留这台设备上同一套 API 配置的密钥
    const api = s.api as { profiles?: { id: string; key?: string }[] } | undefined;
    const old = (cur.api as { profiles?: { id: string; key?: string }[] } | undefined)?.profiles ?? [];
    for (const p of api?.profiles ?? []) if (!p.key) p.key = old.find(o => o.id === p.id)?.key ?? '';
    for (const [k, v] of Object.entries(s)) if (!DEVICE_ONLY.includes(k)) cur[k] = v;
    saveSettings();
    phone.applyTheme();
    phone.rebuild();
    done.push('设置');
  }
  if (pick.has('archive')) {
    if (!(await ask('用备份替换这个聊天现在的手机内容？'))) return void phone.toast(`已恢复：${done.join('、') || '无'}`);
    const r = await app.restoreArchive(read('archive.json'));
    if (!r.ok) return void phone.toast(r.reason, 4000);
    done.push('手机内容');
  }
  phone.toast(`已恢复：${done.join('、') || '无'}`, 4000);
}
