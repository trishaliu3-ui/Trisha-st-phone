/**
 * 素材库：所有上传的图片（壁纸、聊天背景、气泡、头像、表情、手机背面、耳朵、公仔头、挂饰……）
 * 都存在浏览器的本地数据库里，关掉网页、重启电脑都还在；每张都可以命名、分类，随时挑选和更换。
 * 还可以把素材和装扮方案打包导出，发给别人导入。
 */
import { ask } from './confirm.ts';
import { saveSettings } from '../host/st.ts';
import { ASSET_KINDS, trashImage, exportImages, imageUrl, importImages, listImages, pickImages, updateImage, type AssetInfo } from './assets.ts';
import { h, icon, onLongPress } from './dom.ts';
import type { Phone, View } from './phone.ts';
import { nav, sheet } from './social-views.ts';

const kindLabel = (k: string) => ASSET_KINDS.find(x => x.id === k)?.label ?? '其他';

/** 缩略图：异步读出图片 */
function thumb(id: string, cls = 'sp-lib-img'): HTMLElement {
  const el = h('span', { class: cls });
  void imageUrl(id).then(u => u && (el.style.backgroundImage = `url("${u}")`));
  return el;
}


/** 某张图片现在在哪里用着（设置或这个聊天的存档里还引用着它的 ID） */
function usedIds(phone: Phone): Set<string> {
  const text = JSON.stringify(phone.settings) + JSON.stringify({ ...(phone.app.state ?? {}), events: [] });
  return new Set(text.match(/img_[a-z0-9]+/g) ?? []);
}

/** 删掉图片以后，把设置和存档里指向它的地方清掉（消息记录不动） */
function scrub(obj: unknown, ids: Set<string>): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (let i = obj.length - 1; i >= 0; i--) {
      const v = obj[i];
      if ((typeof v === 'string' && ids.has(v)) || (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' && ids.has((v as { id: string }).id))) obj.splice(i, 1);
      else scrub(v, ids);
    }
    return;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k === 'events') continue;
    if (typeof v === 'string' && ids.has(v)) delete (obj as Record<string, unknown>)[k];
    else scrub(v, ids);
  }
}

export async function deleteAssets(phone: Phone, ids: string[]): Promise<void> {
  const set = new Set(ids);
  // 先放进回收站（7 天内可以在 设置 → 数据与存储 → 回收站 恢复）
  for (const id of ids) await trashImage(id);
  scrub(phone.settings, set);
  saveSettings();
  if (phone.app.state)
    await phone.app.mutate(d => {
      scrub(d, set);
    });
  phone.applyTheme();
  phone.app.emit();
}

/** 素材的操作：改名、改分类（表情还可以改含义）、删除 */
async function editAsset(phone: Phone, a: AssetInfo, after: () => void): Promise<void> {
  const fields = [{ label: '名字', value: a.name }, ...(a.kind === 'sticker' ? [{ label: '表情含义（TA 只看得懂这个）', value: a.meaning ?? '' }] : [])];
  const v = await sheet(phone, '编辑素材', fields, '保存', { label: '删除这张图片', key: 'delete' });
  if (!v) return;
  if (v.at(-1) === 'delete') {
    if (!(await ask(`删除「${a.name}」？\n正在使用它的地方会恢复默认。7 天内可以在回收站恢复。`))) return;
    await deleteAssets(phone, [a.id]);
  } else {
    await updateImage(a.id, { name: v[0] ?? a.name, ...(a.kind === 'sticker' ? { meaning: v[1] ?? '' } : {}) });
    if (a.kind === 'sticker') {
      const st = phone.settings.stickers.find(s => s.id === a.id);
      if (st && v[1]?.trim()) st.meaning = v[1].trim().slice(0, 20);
      saveSettings();
    }
  }
  after();
}

/** 上传新图片到素材库（可多选）；返回新素材的 ID */
export async function uploadAssets(phone: Phone, kind: string, multiple = true): Promise<string[]> {
  try {
    return await pickImages(kind, multiple);
  } catch (e) {
    phone.toast((e as Error).message);
    return [];
  }
}

/**
 * 从素材库挑一张图（也可以当场上传新的）。返回素材 ID；选“不用图片”返回 ''；取消返回 null。
 */
export function chooseImage(phone: Phone, kind: string, title = `选择${kindLabel(kind)}`, current?: string | null): Promise<string | null> {
  return new Promise(resolve => {
    // 弹窗在用户操作时打开：放在当前看得见的屏上
    const pane = phone.activePane;
    let showAll = false;
    const grid = h('div', { class: 'sp-lib-grid' });
    const close = (v: string | null) => {
      mask.remove();
      resolve(v);
    };
    const render = async () => {
      const list = await listImages(showAll ? undefined : kind);
      grid.replaceChildren(
        h(
          'button',
          {
            class: 'sp-lib-tile sp-lib-add',
            onclick: async () => {
              const ids = await uploadAssets(phone, kind);
              if (ids.length === 1) return close(ids[0]!);
              void render();
            },
          },
          h('span', { class: 'sp-lib-img' }, icon('plus', 24)),
          h('span', { class: 'sp-lib-name' }, '上传新的'),
        ),
        ...list.map(a => {
          const tile = h(
            'button',
            { class: `sp-lib-tile${a.id === current ? ' sp-on' : ''}`, title: `${a.name}（长按编辑）`, onclick: () => close(a.id) },
            thumb(a.id),
            h('span', { class: 'sp-lib-name' }, a.name || '未命名'),
            showAll ? h('span', { class: 'sp-lib-kind' }, kindLabel(a.kind)) : null,
          );
          onLongPress(tile, () => void editAsset(phone, a, () => void render()));
          return tile;
        }),
      );
    };
    const mask = h(
      'div',
      { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && close(null) },
      h(
        'div',
        { class: 'sp-sheet sp-lib-sheet', role: 'dialog', 'aria-label': title },
        h('div', { class: 'sp-sheet-title sp-row-between' }, h('span', null, title), h('button', { class: 'sp-mini-btn', onclick: (e: Event) => (((showAll = !showAll), ((e.currentTarget as HTMLElement).textContent = showAll ? `只看${kindLabel(kind)}` : '全部素材')), void render()) }, '全部素材')),
        grid,
        h('p', { class: 'sp-hint' }, '长按图片可以改名、删除。'),
        h('div', { class: 'sp-sheet-btns' }, h('button', { class: 'sp-btn-plain', onclick: () => close(null) }, '取消'), current ? h('button', { class: 'sp-btn-plain sp-danger', onclick: () => close('') }, '不用图片') : null),
      ),
    );
    pane.el.append(mask);
    void render();
  });
}

// ---------- 素材库页面 ----------

export function libraryView(phone: Phone): View {
  let kind = 'all';
  let picking: Set<string> | null = null;
  const tabs = h('div', { class: 'sp-lib-tabs' });
  const grid = h('div', { class: 'sp-lib-grid' });
  const usage = h('p', { class: 'sp-hint' });
  const selBar = h('div', { class: 'sp-lib-selbar' });
  const render = async () => {
    const list = await listImages(kind === 'all' ? undefined : kind);
    const used = usedIds(phone);
    tabs.replaceChildren(
      ...[{ id: 'all', label: '全部' }, ...ASSET_KINDS].map(k => h('button', { class: `sp-chip${kind === k.id ? ' sp-on' : ''}`, onclick: () => ((kind = k.id), void render()) }, k.label)),
      h('button', { class: `sp-chip sp-lib-pick${picking ? ' sp-on' : ''}`, onclick: () => ((picking = picking ? null : new Set()), void render()) }, picking ? '完成' : '选择'),
    );
    selBar.replaceChildren(
      ...(picking
        ? [
            h('span', null, `已选 ${picking.size} 张`),
            h('button', { class: 'sp-mini-btn', onclick: () => ((picking = new Set(list.filter(a => !used.has(a.id)).map(a => a.id))), void render()) }, '选没在用的'),
            h('button', { class: 'sp-mini-btn', onclick: () => ((picking = new Set(list.map(a => a.id))), void render()) }, '全选'),
            h('button', { class: 'sp-mini-btn sp-danger', disabled: !picking.size, onclick: async () => { const ids = [...picking!]; const inUse = ids.filter(i => used.has(i)).length; if (!(await ask(`删除 ${ids.length} 张图片？${inUse ? `其中 ${inUse} 张正在用，删除后那些地方会恢复默认。` : ''}`))) return; await deleteAssets(phone, ids); picking = new Set(); phone.toast(`删除了 ${ids.length} 张`); void render(); } }, '删除'),
          ]
        : []),
    );
    selBar.classList.toggle('sp-hidden', !picking);
    grid.replaceChildren(
      ...(picking
        ? []
        : [
            h(
              'button',
              {
                class: 'sp-lib-tile sp-lib-add',
                onclick: async () => {
                  let k = kind;
                  if (k === 'all') {
                    const v = await sheet(phone, '上传到哪一类？', [{ label: `分类：${ASSET_KINDS.map(x => x.label).join(' / ')}`, value: '壁纸' }], '选择图片');
                    if (!v) return;
                    k = ASSET_KINDS.find(x => x.label === v[0]?.trim())?.id ?? 'other';
                  }
                  const ids = await uploadAssets(phone, k);
                  if (ids.length) phone.toast(`已保存 ${ids.length} 张`);
                  void render();
                },
              },
              h('span', { class: 'sp-lib-img' }, icon('plus', 24)),
              h('span', { class: 'sp-lib-name' }, '上传'),
            ),
          ]),
      ...list.map(a => {
        const on = picking?.has(a.id);
        return h(
          'div',
          { class: `sp-lib-cell${on ? ' sp-on' : ''}` },
          h(
            'button',
            {
              class: 'sp-lib-tile',
              title: picking ? '点一下选中' : '点击编辑',
              onclick: () => {
                if (picking) {
                  if (on) picking.delete(a.id);
                  else picking.add(a.id);
                  return void render();
                }
                void editAsset(phone, a, () => void render());
              },
            },
            thumb(a.id),
            h('span', { class: 'sp-lib-name' }, a.name || '未命名'),
            kind === 'all' ? h('span', { class: 'sp-lib-kind' }, kindLabel(a.kind)) : null,
            used.has(a.id) ? h('span', { class: 'sp-lib-used' }, '在用') : null,
            picking ? h('span', { class: 'sp-lib-check' }, on ? icon('check', 12) : null) : null,
          ),
          picking ? null : h('button', { class: 'sp-lib-del', 'aria-label': `删除 ${a.name}`, onclick: async () => { if (!(await ask(`删除「${a.name || '这张图'}」？${used.has(a.id) ? '它正在用，删除后那里会恢复默认。' : ''}`))) return; await deleteAssets(phone, [a.id]); void render(); } }, icon('close', 11)),
        );
      }),
    );
    try {
      const e = await navigator.storage?.estimate?.();
      usage.textContent = `共 ${list.length} 张${e?.usage ? `，本站已用约 ${(e.usage / 1024 / 1024).toFixed(1)}MB` : ''}。图片保存在这台设备的浏览器里，关掉网页不会消失；换电脑或清除网站数据前请先导出。`;
    } catch {
      usage.textContent = '';
    }
  };
  const el = h(
    'div',
    { class: 'sp-app-screen' },
    nav(phone, '素材库'),
    h(
      'div',
      { class: 'sp-app-body sp-form' },
      tabs,
      selBar,
      grid,
      usage,
      h('div', { class: 'sp-section-title' }, '备份与分享'),
      h('div', { class: 'sp-cells sp-grouped sp-flush' }, h('button', { class: 'sp-cell sp-cell-row', onclick: () => void exportPack(phone) }, h('span', { class: 'sp-cell-text' }, '导出素材和装扮方案')), h('button', { class: 'sp-cell sp-cell-row', onclick: () => void importPack(phone).then(render) }, h('span', { class: 'sp-cell-text' }, '导入（别人分享的或自己备份的）'))),
      h('p', { class: 'sp-hint' }, '导出的文件可以发给别人，对方在这里导入。'),
    ),
  );
  void render();
  return { el };
}

// ---------- 导出 / 导入 ----------

export async function exportPack(phone: Phone): Promise<void> {
  const images = await exportImages();
  const pack = { format: 'stphone-pack', v: 1, images, stickers: phone.settings.stickers, outfits: phone.settings.outfits };
  const blob = new Blob([JSON.stringify(pack)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `stphone-pack-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  phone.toast(`已导出 ${images.length} 张图片、${phone.settings.outfits.length} 个装扮方案`);
}

export function importPack(phone: Phone): Promise<void> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve();
      try {
        const pack = JSON.parse(await f.text());
        if (pack?.format !== 'stphone-pack') throw new Error('不是小手机的素材包');
        const n = await importImages(Array.isArray(pack.images) ? pack.images : []);
        const s = phone.settings;
        for (const st of Array.isArray(pack.stickers) ? pack.stickers : []) if (st?.id && st.meaning && !s.stickers.some(x => x.id === st.id)) s.stickers.push({ id: String(st.id), meaning: String(st.meaning).slice(0, 20) });
        let m = 0;
        for (const o of Array.isArray(pack.outfits) ? pack.outfits : []) {
          if (!o?.id || !o.theme || s.outfits.some(x => x.id === o.id)) continue;
          s.outfits.push({ id: String(o.id), name: String(o.name ?? '导入的方案').slice(0, 20), theme: o.theme, created: Date.now() });
          m++;
        }
        saveSettings();
        phone.toast(`导入了 ${n} 张图片、${m} 个装扮方案`);
      } catch (e) {
        phone.toast(`导入失败：${(e as Error).message}`);
      }
      resolve();
    };
    input.click();
  });
}

// ---------- 表情含义 ----------

const MEANING_CHIPS = ['开心', '大笑', '委屈', '哭哭', '生气', '无语', '害羞', '撒娇', '得意', '震惊', '疑惑', '思考', '困了', '摸鱼', '加油', '好的', '谢谢', '抱抱', '亲亲', '喜欢你', '晚安', '早安', '拜拜', '敷衍', '尴尬', '求求了'];

/** 给表情写含义：输入框 + 常用词，含义是模型唯一能看到的东西 */
export function askMeaning(phone: Phone, id: string, current = ''): Promise<string | null> {
  return new Promise(resolve => {
    // 弹窗在用户操作时打开：放在当前看得见的屏上
    const pane = phone.activePane;
    const input = h('input', { class: 'sp-field', value: current, placeholder: '这个表情是什么意思？', maxlength: 20 }) as HTMLInputElement;
    const close = (v: string | null) => {
      mask.remove();
      resolve(v);
    };
    const mask = h(
      'div',
      { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && close(null) },
      h(
        'div',
        { class: 'sp-sheet', role: 'dialog', 'aria-label': '表情含义' },
        h('div', { class: 'sp-sheet-title' }, '这个表情是什么意思？'),
        h('div', { class: 'sp-meaning-head' }, thumb(id, 'sp-lib-img sp-meaning-img'), h('p', { class: 'sp-hint' }, 'TA 只看得到含义，看不到图。')),
        input,
        h('div', { class: 'sp-chips' }, MEANING_CHIPS.map(c => h('button', { class: 'sp-chip', onclick: () => ((input.value = c), input.focus()) }, c))),
        h('div', { class: 'sp-sheet-btns' }, h('button', { class: 'sp-btn-plain', onclick: () => close(null) }, '先不写（只自己看）'), h('button', { class: 'sp-btn-primary', onclick: () => close(input.value.trim() || null) }, '保存')),
      ),
    );
    pane.el.append(mask);
    input.focus();
  });
}

/** 上传表情（可多张），逐张写含义；写了含义的会提供给模型 */
export async function addStickers(phone: Phone): Promise<number> {
  const ids = await uploadAssets(phone, 'sticker');
  let n = 0;
  for (const id of ids) {
    const meaning = await askMeaning(phone, id);
    if (meaning) {
      await updateImage(id, { meaning });
      phone.settings.stickers = [{ id, meaning: meaning.slice(0, 20) }, ...phone.settings.stickers.filter(s => s.id !== id)];
      n++;
    }
  }
  saveSettings();
  return ids.length;
}

/** 补写或修改某个表情的含义 */
export async function editMeaning(phone: Phone, id: string, current = ''): Promise<string | null> {
  const meaning = await askMeaning(phone, id, current);
  if (!meaning) return null;
  await updateImage(id, { meaning });
  phone.settings.stickers = [{ id, meaning: meaning.slice(0, 20) }, ...phone.settings.stickers.filter(s => s.id !== id)];
  saveSettings();
  return meaning;
}

/** 我的表情（素材库里的表情，含义以设置为准，兼容旧版只存在设置里的） */
export async function myStickers(phone: Phone): Promise<{ id: string; meaning: string; name: string }[]> {
  const lib = await listImages('sticker');
  const byId = new Map(phone.settings.stickers.map(s => [s.id, s.meaning]));
  const out = lib.map(a => ({ id: a.id, name: a.name, meaning: byId.get(a.id) ?? a.meaning ?? '' }));
  // 旧版上传的表情没有分类：仍然按设置里的列表显示
  for (const s of phone.settings.stickers) if (!out.some(x => x.id === s.id)) out.push({ id: s.id, name: s.meaning, meaning: s.meaning });
  return out;
}
