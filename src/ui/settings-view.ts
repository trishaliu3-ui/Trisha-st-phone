import { TEXT_SIZES } from '../core/text-scale.ts';
import { ask } from './confirm.ts';
import { TIER_NAMES, tierOf } from '../core/content-tier.ts';
import { WORLD_LABEL } from '../core/world-style.ts';
import { getPrev } from './prev-store.ts';
import { downloadReport } from './report.ts';
import { compatView } from './compat-view.ts';
import { compatSummary } from '../core/compat.ts';
import { compatNow } from '../host/compat.ts';
import { chatLines, compileFormat, stripThinking } from '../core/storytext.ts';
import { archiveBytes, fmtBytes, KEEP_PER_CONV } from '../core/compact.ts';
import { WIDE } from './phone.ts';
import { saveSettings } from '../host/st.ts';
import * as host from '../host/st.ts';
import { fmtChars, usageOn, usageRecent } from '../core/usage.ts';
import { exportBackup, importBackup } from './backup.ts';
import { exportChatsSheet } from './chat-export.ts';
import { setExtraBans } from '../core/style.ts';
import { setShopBase } from '../core/shop.ts';
import { genLogView, writingView } from './gen-views.ts';
import { refreshReceipts } from './receipts.ts';
import { trashView } from './trash.ts';
import { stickerStoreView } from './sticker-store.ts';
import { lastOnly } from '../core/pattern-tile.ts';
import { applyBudget, applyPlayStyle, PLAY_STYLES, BUDGET_HINT, normalizeApi, type ApiFeatureKey, type ApiProfile, PATTERNS, ACCENTS, BODY_COLORS, CASE_CHARACTERS, CASE_COLORS, CHAT_PRESETS, DEFAULT_THEME, FAMILIES, FONTS, OUTFIT_PRESETS, WALLPAPERS, type BubbleStyle, type Settings, type Theme } from '../settings.ts';
import { colorWheel } from './colorwheel.ts';
import { imageUrl } from './assets.ts';
import { addStickers, chooseImage, editMeaning, libraryView, myStickers } from './library.ts';
import { CHARMS } from './charms.ts';
import { avatar, h, icon, onLongPress, switchEl } from './dom.ts';
import type { Phone, View, ViewFactory } from './phone.ts';
import { split } from './split.ts';
import { fetchModels, testProfile } from '../host/api.ts';
import { FORMAT_LABEL, URL_HINT, VIA_LABEL, formatOf, guessFormat, viaOf } from '../core/api-route.ts';
import { storageUsage } from './assets.ts';
import { clockSheet } from './time-views.ts';
import { helpSections } from './help.ts';
import { nav, sheet } from './social-views.ts';
import { pickPerson } from './chat-view.ts';
import { allApps, appSuggestion, appSuggestionsReady, appWorld, refreshAppSuggestions, renameApp } from './apps.ts';
import { dateStr, parts, storyNow, timeStr } from '../core/clock.ts';
import type { Archive } from '../core/types.ts';

export function settingsView(phone: Phone): View {
  return buildSettings(phone, 'system');
}

/** 数据与存储页的说明 */
const DATA_NOTES: [string, string][] = [
  ['聊天、联系人、朋友圈、广场、订单、日程、信件、通话记录', '存在聊天文件里，跟着聊天和分支走；剧情回退、换一条回复，这些也会跟着变。'],
  ['备忘录、收藏、购物车、收货地址、我的邮箱和签名、已读状态', '也存在聊天文件里，但不跟剧情回退，换回复不会丢。'],
  ['外观、主题、阅读设置、广场显示偏好、备用 API', '存在酒馆的扩展设置里，所有聊天通用。备用 API 的密钥是明文保存的。'],
  ['素材库图片（头像、表情、壁纸、相册照片……）', '存在这个浏览器的本地数据库里。换浏览器、换设备或清除网站数据会丢，可以在素材库里导出备份。'],
  ['书架（导入的小说）和音乐库（音频、歌词）', '也存在这个浏览器的本地数据库里，所有聊天共用。音频和整首歌词不会发给模型，分享时只发歌名、听感和你选的几句。'],
  ['心动（约会 App）', '存在聊天文件里，不跟剧情回退。只有你知道你在用：不会告诉手机里的其他人物，只把概况告诉正文。'],
  ['哪些会发给模型', '人设、世界书摘录、最近的剧情和手机里的相关记录。图片本身、整本小说、备忘录、收藏不会发，除非你分享到聊天里。'],
];

type Page = 'look' | 'case' | 'deco' | 'place' | 'time' | 'story' | 'model' | 'writing' | 'apps' | 'data' | 'help';

/** 设置首页的分类（像 iPhone 设置：先选大类，再进具体选项） */
const CATS: { id: Page; label: string; hint: string; glyph: Parameters<typeof icon>[0]; color: string }[][] = [
  [
    { id: 'look', label: '外观与主题', hint: '配色 · 图标 · 壁纸 · 字号', glyph: 'palette', color: '#ff7a59' },
    { id: 'case', label: '机身与手机壳', hint: '颜色 · 材质 · 背面', glyph: 'split', color: '#8e8e93' },
    { id: 'deco', label: '公仔与装饰', hint: '耳朵 · 大头 · 挂饰', glyph: 'heart', color: '#ff6fa3' },
    { id: 'place', label: '位置与大小', hint: '缩放 · 收起后', glyph: 'resize', color: '#5e9cff' },
  ],
  [
    { id: 'time', label: '剧情与时间', hint: '时间 · 地点 · 天气 · MVU', glyph: 'clock', color: '#34c759' },
    { id: 'story', label: '正文联动', hint: '自动更新 · 额度档位 · 正文卡片', glyph: 'book', color: '#ff9f0a' },
    { id: 'model', label: '模型与用量', hint: 'API · 每天用量', glyph: 'sparkle', color: '#7a5cff' },
    { id: 'writing', label: '写法', hint: '写法方案 · 禁用词 · 生成记录', glyph: 'edit', color: '#bf5af2' },
    { id: 'apps', label: 'App 与锁屏', hint: '显示哪些 App', glyph: 'grid', color: '#ffb340' },
    { id: 'data', label: '数据与存储', hint: '备份 · 检查 · 瘦身', glyph: 'box', color: '#30b0c7' },
  ],
  [{ id: 'help', label: '使用说明', hint: '每个 App 怎么用', glyph: 'book', color: '#636366' }],
];

export function settingsPage(page: Page) {
  return (phone: Phone): View => buildSettings(phone, 'system', page);
}

/** 消息 App 自己的设置：聊天背景、气泡、表情、通知 */
export function chatSettingsView(phone: Phone): View {
  return buildSettings(phone, 'chat');
}

function buildSettings(phone: Phone, scope: 'system' | 'chat', page?: Page): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const s = phone.settings;
  const t = s.theme;
  const changed = () => {
    phone.applyTheme();
    saveSettings();
  };
  /**
   * 花纹：只换花纹那一层，不重画整个主题、不重建设置页；连续点几下只算最后一次，停下来才保存（任务 3.1：电脑上一换花纹就卡住）
   */
  const saveLater = lastOnly(() => saveSettings(), 600);
  const patternLater = lastOnly(() => phone.applyPattern(), 50);
  const patternChanged = () => {
    patternLater();
    saveLater();
  };
  /** 壁纸色块：同样只算最后一次；原来用着壁纸图片时才重建设置页（要把图片缩略图去掉） */
  const themeLater = lastOnly(() => phone.applyTheme(), 50);
  const pickWallpaper = (v: string) => {
    const hadImage = !!t.wallpaperImage;
    t.wallpaper = v;
    t.wallpaperImage = null;
    if (hadImage) {
      changed();
      refresh();
      return;
    }
    themeLater();
    saveLater();
  };

  const section = (title: string, ...rows: HTMLElement[]) => h('section', { class: 'sp-set-section' }, h('div', { class: 'sp-section-title' }, title), h('div', { class: 'sp-set-group' }, rows));
  const row = (label: string, control: HTMLElement, note?: string) =>
    h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, label, note ? h('small', null, note) : null), control);

  /** 滑块 + 两边的 − / + 按钮 + 可以直接输入的数字（触屏上好调） */
  const slider = (min: number, max: number, step: number, get: () => number, set: (v: number) => void, unit = '', commit: () => void = changed) => {
    const input = h('input', { type: 'range', min, max, step, value: String(get()) }) as HTMLInputElement;
    const num = h('input', { class: 'sp-set-num', type: 'number', inputmode: 'decimal', min, max, step, value: String(get()), 'aria-label': '数值' }) as HTMLInputElement;
    const fill = () => input.style.setProperty('--p', `${((Number(input.value) - min) / (max - min)) * 100}%`);
    const put = (v: number) => {
      const x = Math.min(max, Math.max(min, Math.round(v / step) * step));
      input.value = String(x);
      num.value = String(x);
      fill();
      set(x);
      commit();
    };
    fill();
    input.addEventListener('input', () => put(Number(input.value)));
    num.addEventListener('change', () => (Number.isFinite(Number(num.value)) ? put(Number(num.value)) : (num.value = input.value)));
    const nudge = (d: number) => h('button', { class: 'sp-set-step', 'aria-label': d > 0 ? '加' : '减', onclick: () => put(Number(input.value) + d * step) }, d > 0 ? '+' : '−');
    return h('span', { class: 'sp-set-slider' }, nudge(-1), input, nudge(1), h('span', { class: 'sp-set-numbox' }, num, unit ? h('small', null, unit.trim()) : null));
  };
  /** 颜色行：点右侧色块展开颜色转盘 */
  const colorRow = (label: string, get: () => string, set: (v: string) => void, presets?: string[], note?: string) => {
    const chip = h('button', { class: 'sp-set-color', style: { background: get() }, 'aria-label': `${label}：点开调色`, 'aria-expanded': 'false' });
    const panel = h('div', { class: 'sp-wheel-panel sp-hidden' });
    const apply = (v: string) => {
      set(v);
      chip.style.background = v;
      changed();
    };
    const remember = (v: string) => {
      s.recentColors = [v, ...s.recentColors.filter(c => c !== v)].slice(0, 10);
      saveSettings();
    };
    chip.addEventListener('click', e => {
      e.preventDefault();
      const open = panel.classList.contains('sp-hidden');
      if (open) panel.replaceChildren(colorWheel({ value: get(), recent: s.recentColors, onInput: apply, onCommit: remember }));
      panel.classList.toggle('sp-hidden', !open);
      chip.setAttribute('aria-expanded', String(open));
    });
    return h(
      'div',
      { class: 'sp-color-block' },
      h(
        'div',
        { class: 'sp-set-row' },
        h('span', { class: 'sp-set-label' }, label, note ? h('small', null, note) : null),
        h(
          'span',
          { class: 'sp-color-ctl' },
          presets
            ? h(
                'span',
                { class: 'sp-swatches sp-mini' },
                presets.map(v =>
                  h('button', {
                    class: 'sp-swatch',
                    style: { background: v },
                    'aria-label': `预设颜色 ${v}`,
                    onclick: (e: Event) => {
                      e.preventDefault();
                      apply(v);
                      remember(v);
                      if (!panel.classList.contains('sp-hidden')) panel.replaceChildren(colorWheel({ value: v, recent: s.recentColors, onInput: apply, onCommit: remember }));
                    },
                  }),
                ),
              )
            : null,
          chip,
        ),
      ),
      panel,
    );
  };
  const toggle = (get: () => boolean, set: (v: boolean) => void) =>
    switchEl(get(), v => {
      set(v);
      changed();
    });
  const select = <T extends string>(options: { label: string; value: T }[], get: () => T, set: (v: T) => void, commit: () => void = changed) => {
    const el = h('select', { class: 'sp-set-select' }, options.map(o => h('option', { value: o.value, selected: o.value === get() }, o.label))) as HTMLSelectElement;
    el.addEventListener('change', () => {
      set(el.value as T);
      commit();
    });
    return el;
  };
  const swatches = (values: string[], apply: (v: string) => void, kind: 'color' | 'bg', pick?: (v: string) => void) =>
    h(
      'div',
      { class: 'sp-swatches' },
      values.map(v =>
        h('button', {
          class: 'sp-swatch',
          style: kind === 'color' ? { background: v } : { backgroundImage: v },
          'aria-label': '选择',
          onclick: (e: Event) => {
            e.preventDefault();
            if (pick) return pick(v);
            apply(v);
            changed();
            refresh();
          },
        }),
      ),
    );

  /** 图片行：从素材库选 / 上传新的 / 不用；图片一直保存在素材库里，可以随时换回来 */
  const imageRow = (label: string, kind: string, get: () => string | null, set: (v: string | null) => void, note?: string) => {
    const thumb = h('span', { class: 'sp-thumb' });
    void imageUrl(get()).then(u => u && (thumb.style.backgroundImage = `url("${u}")`));
    return h(
      'div',
      { class: 'sp-set-row' },
      h('span', { class: 'sp-set-label' }, label, note ? h('small', null, note) : null),
      h(
        'span',
        { class: 'sp-color-ctl' },
        get() ? thumb : null,
        h(
          'button',
          {
            class: 'sp-mini-btn',
            onclick: async (e: Event) => {
              e.preventDefault();
              const id = await chooseImage(phone, kind, label, get());
              if (id === null) return;
              set(id || null);
              changed();
              refresh();
            },
          },
          get() ? '更换' : '选择',
        ),
      ),
    );
  };

  const bubbleRows = (label: string, b: BubbleStyle) => [
    colorRow(`${label}气泡颜色`, () => b.bg, v => (b.bg = v)),
    row(`${label}气泡透明度`, slider(0, 100, 1, () => b.transparency, v => (b.transparency = v), '%'), '0% 不透明，100% 全透明'),
    colorRow(`${label}文字颜色`, () => b.text, v => (b.text = v)),
  ];

  const preview = h(
    'div',
    { class: 'sp-preview' },
    h('div', { class: 'sp-msg sp-other' }, h('div', { class: 'sp-bubble' }, '今天下雨了，记得带伞。')),
    h('div', { class: 'sp-msg sp-mine' }, h('div', { class: 'sp-bubble' }, '收到～你也是')),
  );

  /** 系统设置顶部：主屏实时缩略图 + “实际看看” */
  const systemPreview = () => {
    const icons = (ids: string[]) => ids.map(id => phone.appMeta(id)?.iconEl()).filter((x): x is HTMLElement => !!x);
    const mini = h(
      'div',
      { class: 'sp-mini-home', 'aria-hidden': 'true' },
      h('div', { class: 'sp-mini-status' }, h('span', null, '9:41'), h('i')),
      h('div', { class: 'sp-mini-grid' }, icons(['wallet', 'calendar', 'weather', 'photos', 'favorites', 'notes', 'diary', 'search'])),
      h('div', { class: 'sp-mini-dock' }, icons(['messages', 'square', 'shop', 'settings'])),
    );
    const btn = (label: string, kind: 'home' | 'lock' | 'decor') => h('button', { class: 'sp-mini-btn', onclick: () => phone.peek(kind) }, label);
    return h(
      'section',
      { class: 'sp-set-section sp-preview-block' },
      mini,
      h('div', { class: 'sp-peek' }, h('div', { class: 'sp-peek-title' }, '实时预览'), h('p', { class: 'sp-set-note' }, '改动会马上显示在左边和手机上。想看完整效果：'), btn('看看主屏', 'home'), btn('看看锁屏', 'lock'), btn('看看收起后', 'decor')),
    );
  };

  /** 消息设置顶部：一段示例对话，背景、气泡、头像都按当前设置显示 */
  const chatPreview = () => {
    const showAv = t.showAvatars;
    const line = (mine: boolean, content: HTMLElement) =>
      h(
        'div',
        { class: `sp-msg ${mine ? 'sp-mine' : 'sp-other'} sp-run-first sp-run-last` },
        showAv && !mine ? h('div', { class: 'sp-msg-av' }, avatar('林', 36)) : null,
        h('div', { class: 'sp-msg-col' }, content),
        showAv && mine ? h('div', { class: 'sp-msg-av' }, avatar('我', 36)) : null,
      );
    const bubble = (text: string) => h('div', { class: 'sp-bubble' }, text);
    return h(
      'section',
      { class: 'sp-set-section' },
      h(
        'div',
        { class: 'sp-msgs-wrap sp-chat-bg sp-preview-chat', 'aria-hidden': 'true' },
        h(
          'div',
          { class: 'sp-msgs' },
          h('div', { class: 'sp-sysmsg' }, '“林澈”拍了拍我'),
          line(false, bubble('今天下雨了，记得带伞。')),
          line(true, bubble('收到～你也是')),
          line(false, h('div', { class: 'sp-bubble sp-voice', style: { width: '96px' } }, icon('wave', 18), h('span', null, '6″'))),
          line(true, h('div', { class: 'sp-sticker' }, '🫶')),
        ),
      ),
      h('p', { class: 'sp-set-note' }, '下面的改动会立即显示在这段示例对话里。'),
    );
  };

  /** 我的表情：上传、改含义、删除 */
  const stickerSection = () => {
    const grid = h('div', { class: 'sp-st-manage' });
    const fill = async () => {
      const list = await myStickers(phone);
      grid.replaceChildren(
        ...(list.length
          ? list.map(st => {
              const img = h('span', { class: 'sp-st-img' });
              void imageUrl(st.id).then(u => u && (img.style.backgroundImage = `url("${u}")`));
              return h(
                'div',
                { class: 'sp-st-item' },
                img,
                h('span', { class: `sp-st-meaning${st.meaning ? '' : ' sp-warn'}` }, st.meaning || '未写含义（不会发给模型）'),
                h('button', { class: 'sp-mini-btn', onclick: () => void editMeaning(phone, st.id, st.meaning).then(m => m && void fill()) }, '改含义'),
              );
            })
          : [h('p', { class: 'sp-set-note' }, '还没有上传表情。')]),
      );
    };
    void fill();
    return section(
      '我的表情',
      h('div', { class: 'sp-set-row sp-set-block' }, grid, h('div', { class: 'sp-api-row' }, h('button', { class: 'sp-mini-btn', onclick: async () => (await addStickers(phone)) && void fill() }, '＋ 上传表情（可多选）'), h('button', { class: 'sp-mini-btn', onclick: () => phone.openDetail(pane, stickerStoreView(() => void fill())) }, '表情商店'))),
      h('p', { class: 'sp-set-note' }, '含义是写给模型看的，人物发表情时按含义来选；没写含义的只有你自己能看到。删除表情在 设置 → 素材库。'),
    );
  };

  /** 装扮方案：内置几套 + 自己保存的；点一下换上，长按改名、覆盖或删除 */
  const outfitSection = () => {
    const card = (name: string, th: Partial<Theme>, onClick: () => void, onEdit?: () => void) => {
      const b = h(
        'button',
        { class: 'sp-outfit', title: onEdit ? `${name}（长按编辑）` : name, onclick: onClick },
        h('span', { class: 'sp-outfit-prev', style: { background: th.wallpaper ?? 'var(--sp-bg2)' } }, h('i', { style: { background: th.caseColor ?? '#ddd' } }), th.caseCharacter && th.caseCharacter !== 'none' ? h('em', null, CASE_CHARACTERS.find(c => c.value === th.caseCharacter)?.label.slice(-2) ?? '') : null),
        h('span', { class: 'sp-outfit-name' }, name),
      );
      if (onEdit) onLongPress(b, onEdit);
      return b;
    };
    const apply = (th: Partial<Theme>) => {
      Object.assign(t, structuredClone(th));
      changed();
      refresh();
    };
    const saveNew = async () => {
      const v = await sheet(phone, '保存当前装扮', [{ label: '方案名字', placeholder: '例如：冬天白熊、黑金皮革' }], '保存');
      if (!v || !v[0]?.trim()) return;
      s.outfits = [{ id: `of_${Date.now().toString(36)}`, name: v[0].trim().slice(0, 20), theme: structuredClone(t), created: Date.now() }, ...s.outfits];
      saveSettings();
      refresh();
      phone.toast('已保存，之后可以随时换回来');
    };
    const edit = async (o: Settings['outfits'][number]) => {
      const v = await sheet(phone, '编辑装扮方案', [{ label: '名字', value: o.name }], '保存', { label: '用现在的外观覆盖这个方案', key: 'overwrite' });
      if (!v) return;
      o.name = (v[0] ?? o.name).trim().slice(0, 20) || o.name;
      if (v[1] === 'overwrite') o.theme = structuredClone(t);
      saveSettings();
      refresh();
    };
    const del = async (o: Settings['outfits'][number]) => {
      if (!(await ask(`删除装扮方案「${o.name}」？`))) return;
      s.outfits = s.outfits.filter(x => x !== o);
      saveSettings();
      refresh();
    };
    return section(
      '装扮方案',
      h(
        'div',
        { class: 'sp-set-row sp-set-block' },
        h(
          'div',
          { class: 'sp-outfits' },
          h('button', { class: 'sp-outfit sp-outfit-add', onclick: () => void saveNew() }, h('span', { class: 'sp-outfit-prev' }, icon('plus', 22)), h('span', { class: 'sp-outfit-name' }, '保存当前')),
          ...s.outfits.map(o =>
            card(o.name, o.theme, () => apply(o.theme), () =>
              void pickPerson(phone, o.name, [
                { id: 'apply', name: '换上' },
                { id: 'edit', name: '改名 / 用现在的外观覆盖' },
                { id: 'del', name: '删除' },
              ]).then(act => (act === 'apply' ? apply(o.theme) : act === 'edit' ? void edit(o) : act === 'del' ? del(o) : undefined)),
            ),
          ),
          ...OUTFIT_PRESETS.map(p => card(p.name, p.theme, () => apply(p.theme))),
        ),
      ),
      h('p', { class: 'sp-set-note' }, '装扮方案会保存整套外观：主题、壁纸、机身、手机壳、公仔、挂饰、气泡和你选的素材图。长按自己的方案可以改名、覆盖或删除。'),
    );
  };

  /** 剧情时间：当前时间、MVU 变量路径、节日 */
  const timeSection = () => {
    const st = phone.app.state;
    const now = st ? storyNow(st as Archive, phone.app.chat()) : null;
    const src = { mvu: 'MVU 变量', story: '正文判断', user: '手动设置', real: '还不知道（暂用现实时间）' }[now?.source ?? 'real'];
    const text = now && now.source !== 'real' ? `${now.label ? `${now.label} · ` : ''}${dateStr(parts(now.minutes))} ${timeStr(parts(now.minutes))}${now.place ? ` · ${now.place}` : ''}${now.weather ? ` · ${now.weather}` : ''}` : '未设定';
    const pathInput = (get: () => string, set: (v: string) => void, ph: string) => {
      const i = h('input', { class: 'sp-inline-field sp-path-field', value: get(), placeholder: ph }) as HTMLInputElement;
      i.addEventListener('change', () => (set(i.value.trim()), saveSettings()));
      return i;
    };
    const importBtn = h('button', { class: 'sp-mini-btn' }, '从世界书读取节日') as HTMLButtonElement;
    importBtn.addEventListener('click', async () => {
      importBtn.disabled = true;
      importBtn.textContent = '读取中…';
      const r = await phone.app.importFestivals();
      importBtn.disabled = false;
      importBtn.textContent = '从世界书读取节日';
      phone.toast(typeof r === 'string' ? r : r ? `已加入 ${r} 个节日到日历` : '世界书里没有找到节日');
    });
    return section(
      '剧情时间',
      h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '现在', h('small', null, `来源：${src}`)), h('span', { class: 'sp-color-ctl' }, h('span', { class: 'sp-set-val sp-wide' }, text), h('button', { class: 'sp-mini-btn', onclick: () => void clockSheet(phone).then(refresh) }, '修改'))),
      row('从状态栏读时间', toggle(() => s.statusTime, v => (s.statusTime = v)), '正文后有状态栏、日历栏或摘要写了时间（例如 [Time|…]、[Current|…]），就直接用，不调用模型'),
      row('MVU 时间变量', pathInput(() => s.mvuTimePath, v => (s.mvuTimePath = v), '留空自动找，如 世界.时间'), '卡里有时间变量时，每段正文后自动读取，不调用模型'),
      row('MVU 地点变量', pathInput(() => s.mvuPlacePath, v => (s.mvuPlacePath = v), '留空自动找')),
      row('MVU 天气变量', pathInput(() => s.mvuWeatherPath, v => (s.mvuWeatherPath = v), '留空自动找')),
      row('日历显示现实节日', toggle(() => s.festivals, v => (s.festivals = v)), '含农历节日；架空世界可以关掉，改用世界书节日'),
      h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '世界书节日', h('small', null, '让模型从世界书找出节日，加进日历（调用一次模型）')), importBtn),
      h('p', { class: 'sp-set-note' }, '没有 MVU 时，正文后的自动更新会顺便判断时间；手机上聊天时，每条消息让时间往前走一两分钟。'),
    );
  };

  const body = h('div', { class: 'sp-app-body sp-settings' });
  // 嵌在展开后的右栏里时，左边已经有预览了，分类页不再重复显示
  const embedded = phone.embedding;
  const sysPreview = () => (embedded ? h('span', { class: 'sp-hidden' }) : systemPreview());
  // 设置首页在展开时用两栏
  const side = scope === 'system' && !page && pane.width >= WIDE ? split(phone, pane, () => h('div', { class: 'sp-empty' }, '选左边的一个分类')) : null;
  let current: Page | null = null;
  const openPage = (id: Page) => {
    current = id;
    if (side) {
      side.open(settingsPage(id), { replace: true });
      for (const b of body.querySelectorAll<HTMLElement>('.sp-set-cat')) b.classList.toggle('sp-on', b.dataset.cat === id);
    } else pane.push(settingsPage(id));
  };
  /** 外观里新增的：花纹、图标样式、App 配色 */
  const lookSections = (): HTMLElement[] => [
    section(
      '花纹',
      h(
        'div',
        { class: 'sp-set-row sp-set-block' },
        h(
          'div',
          { class: 'sp-pattern-grid' },
          PATTERNS.map(pt =>
            h(
              'button',
              {
                class: `sp-pattern${(t.pattern ?? 'none') === pt.id ? ' sp-on' : ''}`,
                dataset: { pattern: pt.id },
                title: pt.label,
                'aria-pressed': String((t.pattern ?? 'none') === pt.id),
                onclick: (e: Event) => {
                  t.pattern = pt.id;
                  // 只改按钮的选中状态，不重建整页
                  const grid = (e.currentTarget as HTMLElement).parentElement;
                  for (const b of grid?.querySelectorAll<HTMLElement>('.sp-pattern') ?? []) {
                    const on = b.dataset.pattern === pt.id;
                    b.classList.toggle('sp-on', on);
                    b.setAttribute('aria-pressed', String(on));
                  }
                  patternChanged();
                },
              },
              h('span', { class: 'sp-pattern-prev', dataset: { pattern: pt.id } }),
              h('span', null, pt.label),
            ),
          ),
        ),
      ),
      row('花纹用在', select([{ label: '壁纸和 App 背景', value: 'both' as const }, { label: '只在壁纸', value: 'wall' as const }, { label: '只在 App 背景', value: 'app' as const }], () => t.patternOn ?? 'both', v => (t.patternOn = v), patternChanged)),
      row('花纹浓淡', slider(5, 60, 1, () => t.patternStrength ?? 18, v => (t.patternStrength = v), '%', patternChanged)),
    ),
    section(
      '图标与 App',
      row('图标样式', select([{ label: '线条', value: 'line' as const }, { label: '实心', value: 'solid' as const }, { label: '手绘', value: 'hand' as const }, { label: '彩色底（拟物）', value: 'tile' as const }], () => t.iconStyle ?? 'line', v => (t.iconStyle = v))),
      row('圆角', select([{ label: '圆润', value: 'round' as const }, { label: '标准', value: 'normal' as const }, { label: '方正', value: 'square' as const }], () => t.corner ?? 'normal', v => (t.corner = v))),
      row('广场、商店的颜色', select([{ label: '跟随主题', value: 'theme' as const }, { label: '各自的品牌色', value: 'brand' as const }], () => t.appAccent ?? 'theme', v => (t.appAccent = v)), '跟随主题：所有 App 统一用上面的主题色'),
    ),
  ];
  /** 模型：主 API / 备用 API，网图 */
  const modelSections = (part: 'api' | 'writing' | 'apps'): HTMLElement[] => {
    const api = normalizeApi(s.api);
    const feats: { key: ApiFeatureKey; label: string }[] = [
      { key: 'update', label: '消息、朋友圈、正文后的更新' },
      { key: 'square', label: '广场（路人帖子、热搜）' },
      { key: 'shop', label: '商店（商品、送礼推荐）' },
      { key: 'people', label: '导入 / 生成人物、摇一摇' },
      { key: 'live', label: '电话、小游戏、收邮件、排课表' },
    ];
    const choices = [{ label: '酒馆主 API', value: 'main' }, ...api.profiles.map(p => ({ label: `${p.name}${p.model ? ` · ${p.model}` : ''}`, value: p.id }))];
    const keys = feats.map(f => f.key);
    const same = keys.every(k => api.use[k] === api.use.update);
    const setAll = (v: string) => {
      if (!v) return;
      for (const k of keys) api.use[k] = v;
      saveSettings();
      for (const el of perFeature.querySelectorAll('select')) el.value = v;
    };
    // 大多数人只需要“全部用哪个”；按功能分开放在折叠的进阶里
    const perFeature = h(
      'details',
      { class: 'sp-set-adv', ...(same ? {} : { open: true }) },
      h('summary', null, '按功能分别选（进阶）'),
      h('p', { class: 'sp-set-note' }, '例如广场、商店用便宜的小模型，消息更新用酒馆主 API。'),
      ...feats.map(f => row(f.label, select(choices, () => api.use[f.key], v => ((api.use[f.key] = v), saveSettings(), (allSel.value = keys.every(k => api.use[k] === api.use.update) ? api.use.update : ''))))),
    );
    const allSel = h('select', { class: 'sp-set-select', onchange: (e: Event) => setAll((e.target as HTMLSelectElement).value) }, ...(same ? [] : [h('option', { value: '' }, '各功能不同')]), ...choices.map(c => h('option', { value: c.value }, c.label))) as HTMLSelectElement;
    allSel.value = same ? api.use.update : '';
    const PARTS = { api: ['API', '用哪个', '用量'], writing: ['写法', '禁用词'], apps: ['好物', '网络图片'] };
    const titleOf = (el: HTMLElement) => el.querySelector('.sp-section-title')?.textContent ?? '';
    return [
      section(
        'API',
        h('p', { class: 'sp-set-note' }, '默认手机里的内容都用酒馆当前连接的 API，不用设置。想省额度或换个模型，可以新建一套 OpenAI 兼容的 API。'),
        ...api.profiles.map(p =>
          h(
            'button',
            { class: 'sp-set-row sp-set-link', onclick: () => phone.openDetail(pane, apiEditView(p.id)) },
            h('span', { class: 'sp-set-label' }, p.name, h('small', null, `${p.model || '还没选模型'} · ${FORMAT_LABEL[formatOf(p)]} · ${viaOf(p) === 'tavern' ? '酒馆转发' : '直连'} · ${p.url.replace(/^https?:\/\//, '').slice(0, 28)}`)),
            icon('chevron', 14),
          ),
        ),
        h('button', { class: 'sp-set-row sp-set-link sp-set-add', onclick: () => phone.openDetail(pane, apiEditView(null)) }, h('span', { class: 'sp-set-label' }, '＋ 新建 API 配置')),
      ),
      ...(api.profiles.length ? [section('用哪个', row('手机里的内容都用', allSel), perFeature)] : []),
      section(
        '写法',
        h('button', { class: 'sp-set-row sp-set-link', onclick: () => phone.openDetail(pane, writingView()) }, h('span', { class: 'sp-set-label' }, '写法方案', h('small', null, `${[{ id: 'default', name: '默认' }, ...(s.writingProfiles ?? [])].find(x => x.id === (s.writingActive ?? 'default'))?.name ?? '默认'}${s.styleGuide === false ? ' · 基础要求关' : ''} · 预设条目 ${s.presetPicks?.length ?? 0} 个${s.extraReq || Object.values(s.extraReqBy ?? {}).some(Boolean) ? ' · 有额外要求' : ''}`)), icon('chevron', 14)),
        h('button', { class: 'sp-set-row sp-set-link', onclick: () => phone.openDetail(pane, genLogView()) }, h('span', { class: 'sp-set-label' }, '最近的生成', h('small', null, '发了什么、回了什么、为什么被拦下')), icon('chevron', 14)),
      ),
      section(
        '禁用词',
        h('p', { class: 'sp-set-note' }, '人物的消息、帖子、信里出现这些词就丢掉不发（已经内置了一些小说旁白词和控制型说法）。用逗号或换行分开。'),
        (() => {
          const ta = h('textarea', { class: 'sp-field sp-ban-input', rows: 3, placeholder: '用逗号或换行分开' }) as HTMLTextAreaElement;
          ta.value = s.bannedWords ?? '';
          ta.addEventListener('change', () => {
            s.bannedWords = ta.value.slice(0, 3000);
            setExtraBans(s.bannedWords.split(/[,，、\n]+/));
            saveSettings();
          });
          return h('div', { class: 'sp-set-row sp-set-block' }, ta);
        })(),
      ),
      section(
        '用量',
        h('p', { class: 'sp-set-note' }, `今天一共调用模型 ${feats.reduce((n, f) => n + usageOn(s.usage, f.key).calls, 0)} 次；最近 7 天 ${usageRecent(s.usage).calls} 次、来回约 ${fmtChars(usageRecent(s.usage).chars)}（字数包括发过去的设定和记录）。统计只在这台设备上，所有聊天合计。`),
        ...feats.map(f => {
          const u = usageOn(s.usage, f.key);
          return row(
            f.label,
            select(
              [{ label: '不限', value: '0' }, ...[10, 20, 50, 100, 200].map(n => ({ label: `每天最多 ${n} 次`, value: String(n) }))],
              () => String(s.usageLimit?.[f.key] ?? 0),
              v => ((s.usageLimit ??= {}), (s.usageLimit[f.key] = Number(v)), saveSettings()),
            ),
            `今天 ${u.calls} 次 · 约 ${fmtChars(u.chars)}`,
          );
        }),
        h('p', { class: 'sp-set-note' }, '到了上限，这个功能当天就不再调用模型（会提示），第二天自动恢复。最费额度的通常是广场、商店和电话。'),
      ),
      section(
        '好物',
        row('常备商品', toggle(() => s.shopBase !== false, v => ((s.shopBase = v), setShopBase(v), phone.app.emit())), '日用、零食、数码、衣服、礼物等常见商品，不用调用模型就能逛；架空或古代世界可以关掉'),
      ),
      section(
        '网络图片',
        row('商品用网上的图', toggle(() => s.webImages, v => (s.webImages = v)), '从 Openverse / 维基共享资源搜开放授权的图片，只是“差不多的样子”；搜索词会发给这些网站'),
        h('p', { class: 'sp-set-note' }, '找到的图会存进素材库（标明来源），不喜欢可以在商品页点“换一张”或换成自己上传的。'),
      ),
    ].filter(el => PARTS[part].includes(titleOf(el)));
  };
  /** 数据与存储说明 */
  /** 高级选项：平时收起，点“显示高级设置”才出来 */
  const adv = <T,>(...els: T[]): T[] => (s.showAdvanced ? els : []);
  const advToggle = (): HTMLElement =>
    h('button', { class: 'sp-cell sp-adv-toggle', onclick: () => ((s.showAdvanced = !s.showAdvanced), changed(), refresh()) }, s.showAdvanced ? '收起高级设置' : '显示高级设置（回复节奏、记忆整理、正文气泡格式、卡片位置……）');
  /** 一键方案 */
  const playStyleSection = (): HTMLElement =>
    section(
      '一键方案',
      h(
        'div',
        { class: 'sp-play-styles' },
        PLAY_STYLES.map(p =>
          h(
            'button',
            { class: `sp-play-style${s.playStyle === p.id ? ' sp-on' : ''}`, 'aria-pressed': String(s.playStyle === p.id), onclick: () => (applyPlayStyle(s, p.id), changed(), phone.applyTheme(), phone.app.emit(), refresh()) },
            h('b', null, p.label),
            h('small', null, p.hint),
          ),
        ),
      ),
      h('p', { class: 'sp-set-note' }, s.playStyle ? '选了以后下面的开关都可以单独再改。' : '没选过时用的就是“平衡”的设置，不改也能玩；选一个会把下面的开关一次设好，之后单独改哪项都行。'),
    );
  /** 正文里的线上聊天：认哪些格式、要不要原位画成气泡 */
  const chatFormatSection = (): HTMLElement => {
    const other = host.bubbleRenderer();
    const list = s.chatFormats ?? [];
    const result = h('p', { class: 'sp-set-note' });
    const draw = () => el.replaceWith(chatFormatSection());
    const detect = () => {
      const raws = host.recentRaw(40).map(stripThinking);
      const base = raws.reduce((n, r) => n + chatLines(r).length, 0);
      const mine = list.map(f => raws.reduce((n, r) => n + chatLines(r, [f]).length - chatLines(r).length, 0));
      result.textContent = `最近 40 楼里：默认格式 [类型|发送方|接收方|内容] 认出 ${base} 行${list.map((f, i) => `；“${f.tpl}”认出 ${mine[i]} 行`).join('')}。${base + mine.reduce((a, b) => a + b, 0) ? '' : '一行都没认出来：看看正文里聊天行的样子，在下面加一个格式。'}`;
    };
    const el: HTMLElement = section(
      '正文里的线上聊天',
      row(
        '画成气泡',
        select(
          [
            { label: '自动', value: 'auto' as const },
            { label: '总是用小手机的', value: 'phone' as const },
            { label: '不画，保持原样', value: 'off' as const },
          ],
          () => s.inlineBubbles ?? 'auto',
          v => ((s.inlineBubbles = v), refreshReceipts(), draw()),
        ),
        (s.inlineBubbles ?? 'auto') === 'auto'
          ? other
            ? `检测到你在用${other}：正文里的聊天行交给它画，小手机不重复画，也不在末尾重复贴卡片。`
            : '没检测到别的气泡脚本：小手机在原来的位置把聊天行画成气泡（外观跟随小手机，原文藏在后面，关掉就还原）。'
          : (s.inlineBubbles === 'phone' ? '不管有没有别的气泡脚本，都用小手机的。两个都画时会重复，建议关掉另一个。' : '正文里的聊天行保持原样（或者交给你的正则 / 脚本）；广场帖子、热搜这些手机卡片也不放进正文中间，放在这一楼最后。'),
      ),
      ...list.map((f, i) =>
        h(
          'div',
          { class: 'sp-set-row' },
          h('span', { class: 'sp-set-label' }, f.tpl, h('small', null, f.block ? `只在 <${f.block}> 里找` : '整段正文里找')),
          h('button', { class: 'sp-mini-btn', onclick: () => ((s.chatFormats = list.filter((_, k) => k !== i)), changed(), refreshReceipts(), draw()) }, '删除'),
        ),
      ),
      h(
        'button',
        {
          class: 'sp-set-row sp-set-link',
          onclick: async () => {
            const v = await sheet(phone, '加一个正文聊天格式', [
              { label: '一行的样子，用 {发送方} {接收方} {内容} {类型} {时间} {附加} 占位', placeholder: '例如：{发送方}→{接收方}：{内容}' },
              { label: '只在这个标签里找（可选，强烈建议填，不然普通对话也可能被当成聊天）', placeholder: '例如：手机' },
            ], '添加');
            if (!v?.[0]?.trim()) return;
            if (!compileFormat(v[0])) return phone.toast('至少要有 {发送方} 和 {内容}');
            s.chatFormats = [...list, { tpl: v[0].trim(), ...(v[1]?.trim() ? { block: v[1].trim().replace(/[<>/]/g, '') } : {}) }];
            changed();
            refreshReceipts();
            draw();
          },
        },
        h('span', { class: 'sp-set-label' }, '＋ 加一个格式', h('small', null, '默认认识 [类型|发送方|接收方|内容|附加|时间]。你的角色卡、预设用别的写法时加在这里，小手机就能读进聊天记录、原位画气泡')),
        icon('chevron', 14),
      ),
      h('button', { class: 'sp-set-row sp-set-link', onclick: detect }, h('span', { class: 'sp-set-label' }, '检测最近的正文', h('small', null, '看看能认出几行')), icon('chevron', 14)),
      result,
    );
    return el;
  };
  /** 检查存档：找出指向不存在的东西的零碎记录、重复、乱序，能修的就修 */
  const checkSection = (): HTMLElement => {
    const app = phone.app;
    const out = h('div', null);
    const run = () => {
      const items = app.checkArchive();
      const fixable = items.filter(i => i.level === 'fix').length;
      out.replaceChildren(
        ...items.map(i => h('div', { class: `sp-set-row sp-check-${i.level}` }, h('span', { class: 'sp-set-label' }, `${i.level === 'fix' ? '⚠ ' : i.level === 'info' ? 'ⓘ ' : '✓ '}${i.text}`))),
        fixable
          ? h('button', { class: 'sp-set-row sp-set-link', onclick: async () => { if (!(await ask(`修好这 ${fixable} 项？只删指向已经不存在的东西的零碎记录，不动消息和剧情。建议先导出备份。`, { ok: '修好', danger: false }))) return; const n = await app.repairArchive(); phone.toast(`修好了 ${n} 项`); run(); } }, h('span', { class: 'sp-set-label' }, `修好能修的 ${fixable} 项`), icon('chevron', 14))
          : '',
      );
    };
    return section('检查存档', h('button', { class: 'sp-set-row sp-set-link', onclick: run }, h('span', { class: 'sp-set-label' }, '检查这个聊天的存档', h('small', null, '找出重复、乱序、指向已经删掉的人的零碎记录；只是看，不会改')), icon('chevron', 14)), out);
  };
  /** 数据瘦身：聊天文件里手机内容有多大，旧聊天压缩进记忆 */
  const slimSection = (): HTMLElement => {
    const app = phone.app;
    const st = app.state;
    const plan = app.compactPreview();
    const size = st ? fmtBytes(archiveBytes(st)) : '—';
    const need = plan ? Object.entries(plan.needMemo) : [];
    const n = plan ? plan.ids.size : 0;
    const draw = () => el.replaceWith(slimSection());
    const el: HTMLElement = section(
      '数据瘦身',
      h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '这个聊天里的手机内容', h('small', null, `${st?.events.length ?? 0} 条记录，跟着聊天文件保存`)), h('span', { class: 'sp-cell-val' }, size)),
      ...(need.length
        ? [h(
            'button',
            {
              class: 'sp-set-row sp-set-link',
              onclick: async (e: Event) => {
                if (!(await ask(`先整理 ${need.length} 个人的“TA 记得的事”（调用 ${need.length} 次模型），整理好的旧聊天才能压缩。`, { ok: '整理', danger: false }))) return;
                const b = e.currentTarget as HTMLButtonElement;
                b.disabled = true;
                let i = 0;
                for (const [pid] of need) {
                  b.querySelector('small')!.textContent = `整理中 ${++i}/${need.length}…`;
                  const err = await app.updateMemo(pid);
                  if (err) phone.toast(`${app.state?.people[pid]?.name ?? ''}：${err}`);
                }
                draw();
              },
            },
            h('span', { class: 'sp-set-label' }, '先整理记忆', h('small', null, `${need.map(([pid, c]) => `${app.state?.people[pid]?.name ?? pid}（${c} 条）`).join('、')} 的旧聊天还没整理进记忆`)),
            icon('chevron', 14),
          )]
        : []),
      h(
        'button',
        {
          class: 'sp-set-row sp-set-link',
          disabled: !n,
          onclick: async () => {
            if (!(await ask(`压缩 ${n} 条旧记录？\n每个会话保留最近 ${KEEP_PER_CONV} 条，更早的普通消息删掉（已经整理进记忆）${plan?.revoked ? `，另外清掉 ${plan.revoked} 条作废的记录` : ''}。转账、红包、通话、朋友圈、信、订单不动。\n删掉的不能恢复，建议先导出备份。`, { ok: '压缩' }))) return;
            const k = await app.compactNow();
            phone.toast(`压缩了 ${k} 条`);
            draw();
          },
        },
        h('span', { class: 'sp-set-label' }, '压缩旧聊天', h('small', null, n ? `可以压缩 ${n} 条` : `现在没有可以压缩的（每个会话超过 ${KEEP_PER_CONV} 条、而且整理进记忆以后才会压缩）`)),
        icon('chevron', 14),
      ),
    );
    return el;
  };
  const dataSections = (): HTMLElement[] => {
    const usage = h('span', { class: 'sp-cell-val' }, '计算中…');
    void storageUsage().then(u => (usage.textContent = u));
    return [
      h('div', { class: 'sp-cells sp-grouped sp-flush' }, h('button', { class: 'sp-cell sp-cell-row', onclick: () => phone.openDetail(pane, libraryView) }, h('span', { class: 'sp-cell-text' }, '素材库'), h('span', { class: 'sp-cell-val' }, '所有上传的图片'), h('span', { class: 'sp-chev' }, icon('chevron', 15))), h('button', { class: 'sp-cell sp-cell-row', onclick: () => phone.openDetail(pane, trashView) }, h('span', { class: 'sp-cell-text' }, '回收站'), h('span', { class: 'sp-cell-val' }, '删除的东西留 7 天'), h('span', { class: 'sp-chev' }, icon('chevron', 15)))),
      section(
        '备份',
        h('button', { class: 'sp-set-row sp-set-link', onclick: () => void exportBackup(phone) }, h('span', { class: 'sp-set-label' }, '导出完整备份', h('small', null, '这个聊天的手机内容、设置、素材、书架、音乐，打包成一个 .zip')), icon('chevron', 14)),
        h('button', { class: 'sp-set-row sp-set-link', onclick: () => exportChatsSheet(phone) }, h('span', { class: 'sp-set-label' }, '导出聊天记录', h('small', null, '按联系人、群导出成能读的文字（.txt），可以一次选好几个')), icon('chevron', 14)),
        h('button', { class: 'sp-set-row sp-set-link', onclick: () => void importBackup(phone) }, h('span', { class: 'sp-set-label' }, '从备份恢复', h('small', null, '一项一项选；已有的图片、书、歌会跳过')), icon('chevron', 14)),
        h('p', { class: 'sp-set-note' }, '聊天、朋友圈这些手机内容本来就存在聊天文件里，跟着聊天走；素材、书架、音乐只存在这个浏览器里，换电脑、换浏览器或清除网站数据前一定要先导出。'),
      ),
      section('本机占用', h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '图片、书架和音乐'), usage)),
      checkSection(),
      (() => {
        // 升级前自动留的旧存档（这个聊天的）
        const box = h('div', null, h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '查找中…')));
        void getPrev(host.chatKey()).then(rec => {
          box.replaceChildren(
            rec
              ? h(
                  'button',
                  {
                    class: 'sp-set-row sp-set-link',
                    onclick: async () => {
                      if (!(await ask(`把这个聊天的手机内容恢复到升级前（${rec.from}，${new Date(rec.at).toLocaleString()} 留的）？之后在手机上做的事会丢掉（恢复后半小时内可以撤销一次）。`, { ok: '恢复' }))) return;
                      const r = await phone.app.restoreArchive(rec.data);
                      phone.toast(r.ok ? '恢复好了' : (r.reason ?? '没恢复成'));
                    },
                  },
                  h('span', { class: 'sp-set-label' }, `恢复到升级前（${rec.from} → ${rec.to}）`, h('small', null, `升级后第一次打开这个聊天时自动留的，${new Date(rec.at).toLocaleString()}`)),
                  icon('chevron', 14),
                )
              : h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '这个聊天还没有升级前的存档', h('small', null, '插件升级后，每个聊天第一次打开时会自动留一份旧存档'))),
          );
        });
        return section('升级前的存档', box);
      })(),
      section(
        '问题报告',
        h('button', { class: 'sp-set-row sp-set-link sp-compat-entry', onclick: () => phone.openDetail(pane, compatView) }, h('span', { class: 'sp-set-label' }, '兼容检查', h('small', null, (() => { try { return compatSummary(compatNow()).text; } catch { return '看看你用的插件、预设、世界书写法认出来没有'; } })())), icon('chevron', 14)),
        h('button', { class: 'sp-set-row sp-set-link', onclick: () => downloadReport(phone, false) }, h('span', { class: 'sp-set-label' }, '导出问题报告', h('small', null, '版本、相关插件、最近 20 次请求的结果和拦下的原因、最近的出错、存档检查、设置。不含 API 密钥，也不含正文和聊天的全文')), icon('chevron', 14)),
        h('button', { class: 'sp-set-row sp-set-link', onclick: async () => { if (await ask('附上最近 20 次请求的原文？里面会有你的正文、聊天和人物资料，只在你愿意给别人看时用。', { ok: '附上并导出', danger: false })) downloadReport(phone, true); } }, h('span', { class: 'sp-set-label' }, '导出问题报告（附上请求原文）', h('small', null, '查提示词、人物说话不对劲时更有用')), icon('chevron', 14)),
      ),
      slimSection(),
      section(
        '东西都存在哪',
        ...DATA_NOTES.map(([k, v]) => h('div', { class: 'sp-set-row sp-data-row' }, h('span', { class: 'sp-set-label' }, k, h('small', null, v)))),
      ),
    ];
  };
  const refresh = () => {
    const themeCards = h(
      'div',
      { class: 'sp-theme-cards' },
      FAMILIES.map(f =>
        h(
          'button',
          {
            class: `sp-theme-card${t.family === f.id ? ' sp-on' : ''}`,
            'aria-pressed': String(t.family === f.id),
            onclick: () => {
              Object.assign(t, structuredClone(f.apply));
              changed();
              refresh();
            },
          },
          h(
            'span',
            { class: 'sp-theme-prev', style: { backgroundImage: String(f.apply.wallpaper) } },
            h(
              'span',
              { class: 'sp-theme-mini', dataset: { family: f.id } },
              // 新主题：图标格子直接用它的配色和图标样式
              ...[0, 1, 2, 3].map(i =>
                f.apply.palette
                  ? h('i', { style: { background: i === 0 || f.apply.iconStyle === 'solid' ? String(f.apply.accent) : f.apply.palette.icon, boxShadow: `inset 0 0 0 0.5px ${f.apply.palette.line}`, borderRadius: f.apply.corner === 'round' ? '8px' : f.apply.corner === 'square' ? '3px' : '6px' } })
                  : h('i'),
              ),
            ),
          ),
          h('span', { class: 'sp-theme-name' }, f.label),
          h('span', { class: 'sp-theme-desc' }, f.desc),
        ),
      ),
    );
    const chatSection = section(
      '消息',
      row('新消息横幅', toggle(() => s.banners, v => (s.banners = v))),
      row('来电铃声', toggle(() => s.ringtone !== false, v => (s.ringtone = v)), '有人打来时轻轻响两声，隔两秒一次；响铃和通话时音乐先停，挂断后接着放'),
      row('消息提示音', toggle(() => s.chime === true, v => (s.chime = v)), '来新消息时轻轻“叮”一声，音乐会短暂调小再恢复；勿扰、静音时不响'),
      row('群像真的群', toggle(() => s.groupLife === true, v => (s.groupLife = v)), '群里有人话多、有人潜水，会发通知、接龙、投票；改的是给模型的提示词，先试试再决定要不要一直开'),
      row('情侣空间', toggle(() => s.couple === true, v => (s.couple = v)), '关系到了（正文状态栏或记忆插件写着恋人一类），人物资料页里出现“我们的空间”：在一起第几天、每日一问、想一起做的事；也可以在资料页手动开。还在试，默认关'),
      row('翻 TA 的手机', toggle(() => s.theirPhone === true, v => (s.theirPhone = v)), '人物资料页里出现“翻 TA 的手机”：用 TA 的视角看 TA 的相册、备忘录、搜索记录、购物车、屏幕使用时间，只写 TA 知道、做过的事；每翻一次要请求一次模型。古代世界不出现。还在试，默认关'),
      row('只玩手机', toggle(() => s.playMode === 'phone', v => (s.playMode = v ? 'phone' : 'story')), '不写正文、只玩小手机时打开：剧情时间靠控制中心里的“让时间过去”推进，人物按作息和性格主动找你；“跟正文一起”回复按自动回复算。存档是同一份，随时能切回联动正文（控制中心也能切）。还在试，默认关'),
      row(
        '尺度',
        select(
          (['safe', 'flirt', 'open'] as const).map(v => ({ label: TIER_NAMES[v], value: v })),
          () => tierOf(s.contentTier),
          v => {
            if (v === 'safe' || s.tierAdultOk === true) return void (s.contentTier = v === 'safe' ? undefined : v);
            void ask(`把尺度调成“${TIER_NAMES[v]}”？\n请确认你是成年人。放开的尺度只对你在资料页标了“TA 是成年人”的人生效，只用在私聊、电话和信件里；朋友圈、广场、群聊照常。模型拒绝时插件不会绕过。`, { ok: '我是成年人', cancel: '先不调' }).then(ok => {
              if (ok) (s.tierAdultOk = true), (s.contentTier = v);
              changed();
              refresh();
            });
          },
        ),
        '默认保守（提示词不变）。暧昧：可以调情、开点玩笑；放开：关系到了可以聊亲密的事。只对资料页里标了“TA 是成年人”、资料里看不出是未成年的人生效；改的是给模型的提示词，先试试再决定',
      ),
      row('人物会手滑', toggle(() => s.humanSlips === true, v => (s.humanSlips = v)), '偶尔打错字撤回再发、发错群、深夜发了又撤回（朋友圈第二天删）、“正在输入”半天没发；改的是给模型的提示词，一批最多一次'),
      row('表情回应', toggle(() => s.reactions === true, v => (s.reactions = v)), '长按消息点一个表情（爱心、哈哈、赞……），贴在气泡角上；人物有时也只点个表情、不回一段。关着时提示词不变，开着多一行'),
      row('回车发送', toggle(() => s.enterToSend, v => (s.enterToSend = v)), '关闭后用 Ctrl+回车发送'),
      row(
        '对方什么时候回复',
        select(
          [
            { label: '停顿后自动回复', value: 'auto' as const },
            { label: '手动（点按钮才回）', value: 'manual' as const },
            { label: '跟正文一起', value: 'story' as const },
          ],
          () => (s.autoReply ? s.replyMode : 'manual'),
          v => ((s.replyMode = v), (s.autoReply = true), refresh()),
        ),
        '自动：停顿后请求一次，连发几句会合并；手动：说完点“让对方回复”，最省额度；跟正文一起：不单独调用，下一段正文后统一回复',
      ),
      ...(s.replyMode === 'auto' && s.autoReply ? [row('停顿多久后回复', slider(2, 30, 1, () => s.replyDelay || 6, v => (s.replyDelay = v), ' 秒'), '在这段时间里接着打字不会被打断')] : []),
      h('p', { class: 'sp-set-note' }, '每个会话也可以单独设置：会话右上角“···”→ 回复方式。'),
    );
    if (scope === 'chat') {
      body.replaceChildren(chatPreview(), h('p', { class: 'sp-set-note sp-set-cross' }, '这里只管聊天：背景、气泡、表情、通知和回复方式。手机的外观、主题、手机壳、API 在主屏幕的「设置」里。'), section(
        '聊天背景',
        colorRow('背景颜色', () => t.chatBgColor, v => (t.chatBgColor = v), ['#ffffff', '#f2f2f7', '#fdf6ec', '#eef6f0', '#1c1c1e']),
        row('背景透明度', slider(0, 100, 1, () => t.chatBgTransparency, v => (t.chatBgTransparency = v), '%'), '透出壁纸'),
        imageRow('背景图片', 'chatbg', () => t.chatBgImage, v => (t.chatBgImage = v), '单个会话可在会话菜单里单独设置'),
        ...(t.chatBgImage ? [row('背景压暗', slider(0, 60, 1, () => t.chatBgDim, v => (t.chatBgDim = v), '%'), '让文字更清楚')] : []),
      ), section(
        '聊天气泡',
        h(
          'div',
          { class: 'sp-set-row sp-set-block' },
          h('span', { class: 'sp-set-label' }, '一键样式'),
          h(
            'div',
            { class: 'sp-preset-grid' },
            CHAT_PRESETS.map(p =>
              h(
                'button',
                { class: 'sp-preset', title: p.label, onclick: (e: Event) => (e.preventDefault(), Object.assign(t, structuredClone(p.apply)), changed(), refresh()) },
                h(
                  'span',
                  { class: 'sp-preset-prev', style: { background: p.apply.chatBgColor ?? 'var(--sp-bg2)' } },
                  h('i', { style: { background: p.apply.other?.bg ?? '#fff', borderRadius: `${Math.min(8, p.apply.bubbleRadius ?? 8)}px` } }),
                  h('i', { style: { background: p.apply.mine?.bg ?? '#000', borderRadius: `${Math.min(8, p.apply.bubbleRadius ?? 8)}px` } }),
                ),
                h('span', null, p.label),
              ),
            ),
          ),
        ),
        preview,
        row('私聊显示双方头像', toggle(() => t.showAvatars, v => ((t.showAvatars = v), refresh()))),
        ...bubbleRows('我的', t.mine),
        imageRow('我的气泡图片', 'bubble', () => t.mineImage, v => (t.mineImage = v), '上传后代替颜色'),
        ...bubbleRows('对方', t.other),
        imageRow('对方气泡图片', 'bubble', () => t.otherImage, v => (t.otherImage = v)),
        ...(t.mineImage || t.otherImage
          ? [
              row('图片边角保护', slider(4, 40, 1, () => t.bubbleSlice, v => (t.bubbleSlice = v), 'px'), '边角这一圈不会被拉伸变形'),
              row('图片中间部分', select([{ label: '拉伸', value: 'stretch' }, { label: '平铺', value: 'repeat' }], () => (t.bubbleImageRepeat ? 'repeat' : 'stretch'), v => (t.bubbleImageRepeat = v === 'repeat'))),
            ]
          : []),
        row('圆角', slider(0, 28, 1, () => t.bubbleRadius, v => (t.bubbleRadius = v), 'px')),
        row('字号', slider(12, 22, 1, () => t.bubbleFontSize, v => (t.bubbleFontSize = v), 'px')),
        row('最大宽度', slider(50, 90, 1, () => t.bubbleMaxWidth, v => (t.bubbleMaxWidth = v), '%')),
        row('内边距', slider(4, 16, 1, () => t.bubblePadding, v => (t.bubblePadding = v), 'px')),
      ), stickerSection(), chatSection);
      return;
    }
    const P = page;
    switch (P) {
      case 'look':
        body.replaceChildren(
          outfitSection(),
      section('主题', h('div', { class: 'sp-set-row sp-set-block' }, themeCards), h('p', { class: 'sp-set-note' }, '主题会一起换掉图标、配色、气泡、壁纸、手机壳和收起按钮；之后仍可在下面单独调整。')),
      section(
        '整体风格',
        row('深色模式', toggle(() => t.dark, v => (t.dark = v))),
        colorRow('主题色', () => t.accent, v => (t.accent = v), ACCENTS, '按钮、链接、名字的颜色'),
        colorRow('金额颜色', () => t.money, v => (t.money = v), ['#ff9500', '#fa9d3b', '#ff3b30', '#34c759'], '转账卡片、收入'),
      ),
          ...lookSections(),
      section('壁纸', h('div', { class: 'sp-set-row' }, swatches(WALLPAPERS.map(w => w.value), v => ((t.wallpaper = v), (t.wallpaperImage = null)), 'bg', pickWallpaper)), imageRow('壁纸图片', 'wallpaper', () => t.wallpaperImage, v => (t.wallpaperImage = v), '从素材库选，或上传自己的图片')),
      section(
        '字体',
        row('字号', select(TEXT_SIZES.map(x => ({ label: x.label, value: x.value })), () => s.textSize ?? 'm', v => (s.textSize = v === 'm' ? undefined : v)), '整部手机的字一起变大变小；聊天气泡的字号还能在消息的设置里单独调'),
        row('手机字体', select(FONTS, () => t.font, v => (t.font = v)), '系统里没有的字体会自动用备用字体'),
      ),
        );
        return;
      case 'case':
        body.replaceChildren(
          sysPreview(),
      section(
        '机身',
        colorRow('机身颜色', () => t.bodyColor, v => (t.bodyColor = v), BODY_COLORS, '不装壳或透明壳时最明显'),
      ),
      section(
        '手机壳',
        row(
          '款式',
          select(
            [
              { label: '不装壳', value: 'none' as const },
              { label: '液态硅胶', value: 'solid' as const },
              { label: '磨砂硬壳', value: 'frosted' as const },
              { label: '透明壳', value: 'clear' as const },
              { label: '皮革', value: 'leather' as const },
              { label: '布纹', value: 'fabric' as const },
              { label: '毛绒大壳', value: 'plush' as const },
              { label: '软胶卡通壳', value: 'jelly' as const },
            ],
            () => t.caseStyle,
            v => {
              t.caseStyle = v;
              // 大壳默认更厚
              if ((v === 'plush' || v === 'jelly') && t.caseThickness < 18) t.caseThickness = 20;
              if (v !== 'plush' && v !== 'jelly' && t.caseThickness > 16) t.caseThickness = 10;
              if (v === 'clear' && t.caseTransparency < 40) t.caseTransparency = 70;
              if (v !== 'clear' && t.caseTransparency === 70) t.caseTransparency = 0;
              refresh();
            },
          ),
        ),
        ...(t.caseStyle === 'none'
          ? []
          : [
              colorRow('壳的颜色', () => t.caseColor, v => (t.caseColor = v), CASE_COLORS),
              row('透明度', slider(0, 100, 1, () => t.caseTransparency, v => (t.caseTransparency = v), '%'), '0% 不透明，100% 全透明'),
              row('厚度', slider(4, 30, 1, () => t.caseThickness, v => (t.caseThickness = v), 'px')),
              imageRow('背面图片', 'back', () => t.backImage, v => (t.backImage = v), '上传一整张手机壳背面的照片（比如网上看中的公仔壳），翻面时显示它'),
            ]),
      ),
        );
        return;
      case 'deco':
        body.replaceChildren(
          sysPreview(),
          ...(t.caseStyle === 'none' ? [h('p', { class: 'sp-set-note' }, '公仔造型、耳朵和大头要装手机壳才有。先在“机身与手机壳”里选一个壳。')] : []),
          ...(t.caseStyle === 'none'
            ? []
            : [
                section(
                  '公仔与耳朵',
              row(
                '公仔造型',
                select(
                  CASE_CHARACTERS,
                  () => t.caseCharacter ?? 'none',
                  v => {
                    t.caseCharacter = v;
                    const c = CASE_CHARACTERS.find(x => x.value === v);
                    if (c && v !== 'none') t.caseEars = c.ears;
                    refresh();
                  },
                ),
                '立体公仔在手机背面：点控制条的“翻面”或收起成摆件时能看到；配毛绒大壳、软胶壳最像',
              ),
              row(
                '耳朵',
                select(
                  [
                    { label: '无', value: 'none' as const },
                    { label: '小熊耳', value: 'bear' as const },
                    { label: '垂耳（小狗）', value: 'dog' as const },
                    { label: '猫耳', value: 'cat' as const },
                    { label: '兔耳', value: 'bunny' as const },
                    { label: '青蛙眼', value: 'frog' as const },
                    { label: '羊角卷', value: 'sheep' as const },
                  ],
                  () => t.caseEars,
                  v => ((t.caseEars = v), refresh()),
                ),
              ),
              ...(t.caseEars !== 'none' ? [row('耳朵大小', slider(40, 220, 5, () => Math.round((t.earScale || 1) * 100), v => (t.earScale = v / 100), '%'), '100% ≈ 流行毛绒壳的比例')] : []),
              row('正面公仔大头', toggle(() => t.plushHead, v => (t.plushHead = v)), '正面壳顶再露出一颗带脸的脑袋'),
              row('小尾巴', toggle(() => t.plushTail, v => (t.plushTail = v))),
              imageRow('耳朵图片', 'ear', () => t.earImage, v => ((t.earImage = v), v && t.caseEars === 'none' && (t.caseEars = 'bear')), '用自己找的图代替画的耳朵：上传左耳，右耳自动镜像。透明底 PNG 最好'),
              imageRow('公仔头图片', 'head', () => t.headImage, v => ((t.headImage = v), v && (t.plushHead = true)), '用自己的图代替画的大头，图片底部会被壳挡住一点'),
                ),
              ]),
      section(
        '挂饰（链子、挂绳）',
        row('款式', select(CHARMS, () => t.charm, v => ((t.charm = v), refresh()))),
        imageRow('挂饰图片', 'charm', () => t.charmImage, v => (t.charmImage = v), '上传自己的挂饰图（竖长、透明底最好），会代替上面的款式'),
        ...(t.charm === 'none' ? [] : [colorRow('挂饰颜色', () => t.charmColor, v => (t.charmColor = v), ['#ff8fab', '#c89f7f', '#ffd166', '#8ecae6', '#b8b8ff'])]),
      ),
        );
        return;
      case 'place':
        body.replaceChildren(
      section(
        '位置与大小',
        row('自动适配窗口', toggle(() => s.scale === 0, v => (s.scale = v ? 0 : Math.round(phone.scale() * 100) / 100))),
        row('手机上铺满屏幕', select([{ label: '自动（手机浏览器里铺满）', value: 'auto' as const }, { label: '总是铺满', value: 'on' as const }, { label: '从不', value: 'off' as const }], () => s.mobileMode ?? 'auto', v => ((s.mobileMode = v), saveSettings(), phone.layout(), phone.rebuild())), '在手机浏览器里打开酒馆时，小手机铺满整个屏幕：只用外屏，没有壳和装饰，不能拖动'),
        row(
          '收起后',
          select(
            [
              { label: '缩小成摆件', value: 'decor' as const },
              { label: '合上的小折叠屏', value: 'icon' as const },
            ],
            () => s.idle,
            v => ((s.idle = v), refresh()),
          ),
          '摆件：收起后手机缩小显示锁屏，带壳和挂饰。合上的小折叠屏：外屏显示时间、未读、来电和正在放的歌。都可以拖动，点一下打开',
        ),
        ...(s.idle === 'icon' || phone.mobile
          ? [row('小折叠屏大小', select([{ label: '小', value: 'small' as const }, { label: '大', value: 'large' as const }], () => s.coverSize ?? 'small', v => phone.setCoverSize(v)), '长按（电脑上右键）合上的小折叠屏也能换，还能快速回复、暂停音乐')]
          : []),
        ...(s.idle === 'decor' ? [row('摆件显示背面', toggle(() => s.decorBack, v => (s.decorBack = v)), '收起时露出手机背面和公仔壳，点一下翻过来打开')] : []),
        ...(s.idle === 'decor' ? [row('摆件大小', slider(18, 80, 1, () => Math.round((s.decorScale || 0.32) * 100), v => (s.decorScale = v / 100), '%'), '收起时也可以拖摆件右下角的小角')] : []),
        row('缩放', slider(35, 120, 1, () => Math.round(phone.scale() * 100), v => (s.scale = v / 100), '%'), '也可以拖手机右下角的小角来调'),
        row('减少动效', toggle(() => s.lessMotion === true, v => ((s.lessMotion = v), phone.applyTheme(), phone.app.emit())), '放歌时的律动条、封面轻跳、飘出来的音符都停下，歌词只换高亮。系统开了“减少动态效果”时会自动这样'),
        h('button', { class: 'sp-cell', onclick: () => phone.resetPosition() }, icon('reset', 18), ' 复位位置和大小'),
      ),
        );
        return;
      case 'time':
        body.replaceChildren(timeSection());
        return;
      case 'model':
        body.replaceChildren(...modelSections('api'));
        return;
      case 'writing':
        body.replaceChildren(...modelSections('writing'));
        return;
      case 'story':
        body.replaceChildren(
      playStyleSection(),
      section(
        '飞行模式',
        row('暂停所有自动调用', toggle(() => !!s.airplane, v => ((s.airplane = v), phone.applyTheme(), phone.app.emit())), '正文后的更新、人物自动回复、广场反应、约会回复都先停下；你手动点的（让 TA 回复、刷新）照常。状态栏会显示 ✈'),
      ),
      ...adv(section(
        '回复节奏',
        row(
          '消息太长时',
          select(
            [
              { label: '拆成几条连发', value: 'split' as const },
              { label: '照原样一整段发', value: 'keep' as const },
              { label: '拦下', value: 'reject' as const },
            ],
            () => s.longMsg ?? 'split',
            v => (s.longMsg = v),
          ),
          '人物一条消息超过 TA 平时的长度（话少的短、话唠的长）时怎么办。拆成几条：按句子断开连着发，像真人那样。认真的时候（吵架、解释、道歉、表白、深夜长谈）人物可以整段发，但不会常这样。',
        ),
        row('“看了没回”的提示', toggle(() => s.replyHints !== false, v => ((s.replyHints = v), phone.app.emit())), '人设是已读不回、在睡觉、在忙时，私聊里会显示一行灰字（例如“TA 看了消息，没回”），和请求失败的红色提示区分开。关掉后只剩“已读”。'),
        row('自动整理“TA 记得的事”', toggle(() => s.autoMemo !== false, v => void (s.autoMemo = v)), '和某个人的新记录攒够一批，后台调用一次模型整理成摘要，以后聊天带上它，TA 就记得以前的事。飞行模式下不整理。'),
      )),
      section(
        '额度档位',
        row(
          '人物有多活跃',
          select(
            [
              { label: '省额度', value: 'save' as const },
              { label: '标准', value: 'normal' as const },
              { label: '热闹', value: 'lively' as const },
              ...(s.budgetMode === 'custom' ? [{ label: '自定义', value: 'custom' as const }] : []),
            ],
            () => s.budgetMode ?? 'normal',
            v => {
              s.budgetMode = v;
              applyBudget(s);
              refresh();
            },
          ),
          BUDGET_HINT[s.budgetMode ?? 'normal'],
        ),
      ),
      section(
        '正文与自动更新',
        row(
          '正文后自动更新',
          select(
            [
              { label: '智能（推荐）', value: 'smart' as const },
              { label: '仅正文提到手机时', value: 'mention' as const },
              { label: '只记正文里写了的（人物不主动）', value: 'extract' as const },
              { label: '每轮都检查', value: 'always' as const },
              { label: '关闭', value: 'off' as const },
            ],
            () => s.autoUpdate,
            v => ((s.autoUpdate = v), (s.budgetMode = 'custom'), refresh()),
          ),
          '智能：提到手机、时间推进或每隔几轮检查一次，人物会按人设主动发消息、发圈。每次检查调用一次模型',
        ),
        ...(s.autoUpdate === 'smart' && s.showAdvanced ? [row('最多隔几轮检查一次', slider(1, 10, 1, () => s.updateEvery, v => ((s.updateEvery = v), (s.budgetMode = 'custom')), ' 轮'))] : []),
        row('把手机内容提供给正文', toggle(() => s.inject, v => (s.inject = v))),
        ...adv(row('把手机天气预报也给正文', toggle(() => s.weatherToStory === true, v => (s.weatherToStory = v)), '开：正文会照着手机上的天气写，前后对得上。关（默认）：正文自由写，写了什么天气手机就跟着变。')),
        row('正文显示手机卡片', toggle(() => s.receipts, v => ((s.receipts = v), refreshReceipts(), refresh()))),
        ...(s.receipts
          ? [
              row('卡片位置', select([{ label: '靠左', value: 'left' as const }, { label: '居中', value: 'center' as const }, { label: '靠右', value: 'right' as const }], () => s.receiptAlign ?? 'left', v => ((s.receiptAlign = v), refreshReceipts()))),
              row('卡片外观跟随小手机', toggle(() => s.receiptTheme !== false, v => ((s.receiptTheme = v), phone.syncReceiptTheme())), '配色、气泡、字体和小手机一样'),
            ]
          : []),
        ...adv(row('手机少带正文原文', toggle(() => !!s.storyBrief, v => ((s.storyBrief = v), host.setStoryBrief(v))), '打开后，交给手机这边模型的提示里不放最近几楼正文，只给时间、地点、人物资料和手机里已有的记录。用在：正文里有你的模型不肯写的内容，手机上的请求被整批拒绝时。代价：正文里发生的手机动作不会自动记进手机（固定格式的聊天行照样记）。')),
        ...adv(row('保存后回读确认', toggle(() => s.verifySave, v => (s.verifySave = v)), '更可靠，聊天很长时会稍慢')),
      ),
      ...adv(chatFormatSection()),
      advToggle(),
        );
        return;
      case 'apps':
        body.replaceChildren(
          (() => {
            // 按世界书和世界观建议 App 的叫法（0.50：所有 App；世界书里写了名字的优先）
            const sugs = allApps().map(a => ({ a, sug: appSuggestion(a.id) })).filter(x => x.sug && x.sug.name !== x.a.name);
            const kind = appWorld();
            const renamed = Object.values(s.home.custom ?? {}).some(c => c?.name);
            if (!appSuggestionsReady()) void refreshAppSuggestions().then(() => appSuggestionsReady() && refresh());
            return section(
              '按世界观改叫法',
              h('p', { class: 'sp-set-note' }, sugs.length ? `${sugs.some(x => x.sug!.from === 'lore') ? '世界书里写了一些 App 的名字' : `这个世界看起来像「${WORLD_LABEL[kind]}」`}，App 可以改叫：${sugs.map(x => `${x.a.defaultName} → ${x.sug!.name}`).join('，')}。也可以在主屏幕长按图标一个个改。` : '这个世界看起来是现代中文，用默认的叫法就好。想改的话，在主屏幕长按图标 → 改名。'),
              ...(sugs.length
                ? [h('button', { class: 'sp-set-row sp-set-link', onclick: () => { for (const x of sugs) renameApp(s, x.a.id, x.sug!.name); changed(); phone.app.emit(); phone.toast('改好了'); refresh(); } }, h('span', { class: 'sp-set-label' }, '全部改成这样'), icon('chevron', 14))]
                : []),
              ...(renamed ? [h('button', { class: 'sp-set-row sp-set-link', onclick: () => { for (const a of allApps()) renameApp(s, a.id, ''); changed(); phone.app.emit(); refresh(); } }, h('span', { class: 'sp-set-label' }, '名字都恢复默认'), icon('chevron', 14))] : []),
            );
          })(),
          section(
            '主屏幕',
            h('p', { class: 'sp-set-note' }, '长按（或右键）主屏幕上的任意图标进入编辑：拖动图标排序，也可以拖进或拖出底部的 Dock（最多 5 个）；点图标可以改名字、换图标或图片、改颜色、隐藏。'),
            ...s.home.hidden.map(id => {
              const a = allApps().find(x => x.id === id);
              return a ? row(`已隐藏：${a.name}`, h('button', { class: 'sp-btn-small', onclick: () => ((s.home.hidden = s.home.hidden.filter(x => x !== id)), saveSettings(), phone.app.emit(), refresh()) }, '显示')) : h('span');
            }),
            h(
              'button',
              {
                class: 'sp-cell',
                onclick: async () => {
                  if (!(await ask('恢复默认的图标顺序和 Dock？（自己改的名字和图标会保留）'))) return;
                  s.home.grid = [];
                  s.home.dock = [];
                  s.home.hidden = [];
                  saveSettings();
                  phone.app.emit();
                  refresh();
                },
              },
              icon('reset', 16),
              ' 恢复默认排列',
            ),
          ),
      section(
        'App 与锁屏',
        row('显示心动（约会 App）', toggle(() => s.datingApp, v => (s.datingApp = v)), '匿名交友（像 Tinder），只给 18 岁以上用；只有你知道你在用'),
        row('打开时显示锁屏', toggle(() => s.lockScreen, v => (s.lockScreen = v))),
      ),
          ...modelSections('apps'),
          h('p', { class: 'sp-set-note' }, '聊天背景、气泡、表情和消息通知在 消息 → 我 → 消息设置 里；广场的隐私和通知在 广场 → 我 → 设置与隐私 里。'),
        );
        return;
      case 'help':
        body.replaceChildren(
          ...helpSections(),
          // 5.4：关掉的“开始使用”能再叫出来
          ...(s.guideDone ? [section('主屏幕引导', h('button', { class: 'sp-set-row sp-set-link', onclick: () => ((s.guideDone = false), saveSettings(), phone.app.emit(), phone.toast('已重新打开“开始使用”，还没做完的几步会出现在主屏幕上'), refresh()) }, '重新显示“开始使用”'))] : []),
        );
        return;
      case 'data':
        body.replaceChildren(...dataSections());
        return;
    }
    // 首页：预览 + 分类
    body.replaceChildren(
      systemPreview(),
      playStyleSection(),
      h('p', { class: 'sp-set-note sp-set-cross' }, '这里管手机本身。聊天背景、气泡、表情、通知和回复方式在 消息 → 我 → 消息设置。'),
      ...CATS.map(group =>
        h(
          'div',
          { class: 'sp-cells sp-grouped' },
          group.map(c =>
            h(
              'button',
              { class: 'sp-cell sp-cell-row sp-set-cat', dataset: { cat: c.id }, onclick: () => openPage(c.id) },
              h('span', { class: 'sp-set-cat-ic', style: { background: c.color } }, icon(c.glyph, 16)),
              h('span', { class: 'sp-cell-text' }, c.label),
              h('span', { class: 'sp-cell-val' }, c.hint),
              h('span', { class: 'sp-chev' }, icon('chevron', 15)),
            ),
          ),
        ),
      ),
      h(
        'div',
        { class: 'sp-cells sp-grouped' },
        h(
          'button',
          { class: 'sp-cell sp-cell-row sp-set-cat', onclick: () => (downloadReport(phone, false), phone.toast('问题报告已导出（在浏览器的下载里）')) },
          h('span', { class: 'sp-set-cat-ic', style: { background: '#ff453a' } }, icon('box', 16)),
          h('span', { class: 'sp-cell-text' }, '导出问题报告'),
          h('span', { class: 'sp-cell-val' }, '遇到不对劲时发给开发者'),
        ),
      ),
      h(
        'button',
        {
          class: 'sp-cell sp-danger',
          onclick: async () => {
            if (!(await ask('把外观恢复为默认？（不影响聊天记录）'))) return;
            s.theme = structuredClone(DEFAULT_THEME);
            changed();
            back();
          },
        },
        '恢复默认外观',
      ),
    );
  };
  refresh();
  if (side) openPage('look');
  void current;

  const title = page ? CATS.flat().find(c => c.id === page)!.label : scope === 'chat' ? '消息设置' : '设置';
  const header = h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, title), h('div', { class: 'sp-nav-right' }));
  // 展开时：左边是分类，右边是这个分类的设置
  if (side) {
    const el = h('div', { class: 'sp-app-screen sp-two-col sp-set-wide' }, h('div', { class: 'sp-master' }, header, body), side.el);
    return { el, update: () => side.update(), destroy: () => side.destroy(), showDetail: (f: ViewFactory) => side.open(f), get detailFactory() { return side.top()?.factory; } };
  }
  const el = h('div', { class: 'sp-app-screen' }, header, body);
  // 模型页、App 页的内容会在别的页面里改（新建 API、隐藏 App），回来时要刷新
  return { el, ...(page === 'model' || page === 'apps' ? { update: () => refresh() } : {}) };
}

/** 编辑一套 API 配置：改完点“保存”才生效；可以获取模型列表、测试连接 */
function apiEditView(id: string | null) {
  return (phone: Phone): View => {
    const back = phone.backFn(phone.creating);
    const api = normalizeApi(phone.settings.api);
    const orig = id ? api.profiles.find(p => p.id === id) : undefined;
    // 新建的默认经过酒馆转发（没有跨域限制）；老配置没写就是原来的浏览器直连
    const draft: ApiProfile = orig ? structuredClone(orig) : { id: `p_${Date.now().toString(36)}`, name: `API ${api.profiles.length + 1}`, url: '', key: '', model: '', models: [], format: 'openai', via: 'tavern' };
    let dirty = false;
    // 格式没手动选过时，按地址猜（官方地址认得出来）
    let formatPicked = !!orig?.format && orig.format !== 'openai';
    const changed = () => {
      dirty = true;
      status.textContent = '有改动，还没保存';
    };
    const field = (label: string, key: 'name' | 'url' | 'key', ph: string, type = 'text') => {
      const el = h('input', { class: 'sp-field', type, placeholder: ph, value: draft[key], autocomplete: 'off' }) as HTMLInputElement;
      el.addEventListener('input', () => {
        draft[key] = el.value.trim();
        if (key === 'url' && !formatPicked) {
          const g = guessFormat(draft.url);
          if (g && g !== formatOf(draft)) {
            draft.format = g;
            formatSel.value = g;
            urlHint();
          }
        }
        changed();
      });
      if (key === 'url') urlInput = el;
      return h('label', { class: 'sp-label' }, label, el);
    };
    let urlInput: HTMLInputElement | null = null;
    const urlHint = () => {
      if (urlInput) urlInput.placeholder = URL_HINT[formatOf(draft)];
    };
    const formatSel = h(
      'select',
      { class: 'sp-set-select sp-api-select' },
      (['openai', 'claude', 'gemini'] as const).map(f => h('option', { value: f, selected: f === formatOf(draft) }, FORMAT_LABEL[f])),
    ) as HTMLSelectElement;
    formatSel.addEventListener('change', () => {
      draft.format = formatSel.value as ApiProfile['format'];
      formatPicked = true;
      urlHint();
      changed();
    });
    const viaSel = h(
      'select',
      { class: 'sp-set-select sp-api-select' },
      (['tavern', 'direct'] as const).map(v => h('option', { value: v, selected: v === viaOf(draft) }, VIA_LABEL[v])),
    ) as HTMLSelectElement;
    viaSel.addEventListener('change', () => {
      draft.via = viaSel.value as ApiProfile['via'];
      changed();
    });
    const headersBox = h('textarea', { class: 'sp-field sp-api-headers', rows: 2, placeholder: '一行一个，例如\nX-Group: vip', autocomplete: 'off' }, draft.headers ?? '') as HTMLTextAreaElement;
    headersBox.addEventListener('input', () => {
      draft.headers = headersBox.value;
      changed();
    });
    const status = h('div', { class: 'sp-hint sp-api-status' }, orig ? '已保存' : '新配置，填好后点保存');
    const modelBox = h('div', { class: 'sp-api-models' });
    const drawModels = () => {
      const manual = h('input', { class: 'sp-field', placeholder: '或者手动填写模型名', value: draft.models.includes(draft.model) ? '' : draft.model }) as HTMLInputElement;
      manual.addEventListener('input', () => {
        draft.model = manual.value.trim();
        dirty = true;
        status.textContent = '有改动，还没保存';
      });
      const sel = draft.models.length
        ? (h(
            'select',
            { class: 'sp-set-select sp-api-select' },
            h('option', { value: '' }, `选择模型（共 ${draft.models.length} 个）`),
            draft.models.map(m => h('option', { value: m, selected: m === draft.model }, m)),
          ) as HTMLSelectElement)
        : null;
      sel?.addEventListener('change', () => {
        draft.model = sel.value;
        manual.value = '';
        dirty = true;
        status.textContent = '有改动，还没保存';
      });
      modelBox.replaceChildren(
        h(
          'div',
          { class: 'sp-api-row' },
          h(
            'button',
            {
              class: 'sp-btn-small',
              onclick: async (e: Event) => {
                const b = e.currentTarget as HTMLButtonElement;
                b.textContent = '获取中…';
                try {
                  draft.models = await fetchModels(draft);
                  dirty = true;
                  status.textContent = `获取到 ${draft.models.length} 个模型，选一个后点保存`;
                  drawModels();
                } catch (err) {
                  status.textContent = (err as Error).message;
                  b.textContent = '获取模型列表';
                }
              },
            },
            '获取模型列表',
          ),
          sel,
        ),
        manual,
      );
    };
    drawModels();
    const save = () => {
      if (!draft.url) return phone.toast('先填地址');
      const i = api.profiles.findIndex(p => p.id === draft.id);
      if (i >= 0) api.profiles[i] = draft;
      else api.profiles.push(draft);
      saveSettings();
      dirty = false;
      status.textContent = '已保存';
      phone.toast('已保存');
      phone.app.emit();
    };
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      nav(phone, orig ? '编辑 API' : '新建 API', h('button', { class: 'sp-nav-text', onclick: save }, '保存')),
      h(
        'div',
        { class: 'sp-app-body sp-form sp-api-edit' },
        field('名称', 'name', '例如：DeepSeek / 便宜的小模型'),
        h('label', { class: 'sp-label' }, '接口格式', formatSel),
        field('地址', 'url', URL_HINT[formatOf(draft)]),
        field('密钥', 'key', 'sk-…', 'password'),
        h('label', { class: 'sp-label' }, '怎么连', viaSel),
        h('p', { class: 'sp-hint' }, '经过酒馆转发：由酒馆后台去连，没有跨域限制，反代也能用。浏览器直连：从这个网页直接连，有的服务会拦。'),
        h('details', { class: 'sp-api-more', ...(draft.headers?.trim() ? { open: true } : {}) }, h('summary', { class: 'sp-label' }, '自定义请求头（一般不用填）'), headersBox),
        h('div', { class: 'sp-label' }, '模型'),
        modelBox,
        status,
        h(
          'div',
          { class: 'sp-api-row' },
          h('button', { class: 'sp-btn-primary', onclick: save }, '保存'),
          h(
            'button',
            {
              class: 'sp-btn-plain',
              onclick: async () => {
                status.textContent = '测试中…';
                status.textContent = await testProfile(draft);
              },
            },
            '测试连接',
          ),
        ),
        h('p', { class: 'sp-hint' }, '密钥明文保存在酒馆的扩展设置里，共享的酒馆请不要填。连不上时，测试连接会说清楚是地址、密钥、模型名，还是浏览器直连被拦。'),
        orig
          ? h(
              'button',
              {
                class: 'sp-cell sp-danger',
                onclick: async () => {
                  if (!(await ask(`删除「${orig.name}」？用它的功能会改回酒馆主 API。`))) return;
                  api.profiles = api.profiles.filter(p => p.id !== orig.id);
                  normalizeApi(api);
                  saveSettings();
                  phone.app.emit();
                  back();
                },
              },
              '删除这套配置',
            )
          : null,
      ),
    );
    return { el, destroy: () => void (dirty && phone.toast('改动没有保存')) };
  };
}
