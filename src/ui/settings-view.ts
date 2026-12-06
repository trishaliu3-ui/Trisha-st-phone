import { WIDE } from './phone.ts';
import { saveSettings } from '../host/st.ts';
import { ACCENTS, BODY_COLORS, CASE_CHARACTERS, CASE_COLORS, CHAT_PRESETS, DEFAULT_THEME, FAMILIES, FONTS, OUTFIT_PRESETS, WALLPAPERS, type BubbleStyle, type Settings, type Theme } from '../settings.ts';
import { colorWheel } from './colorwheel.ts';
import { imageUrl } from './assets.ts';
import { addStickers, chooseImage, editMeaning, libraryView, myStickers } from './library.ts';
import { CHARMS } from './charms.ts';
import { avatar, h, icon, switchEl } from './dom.ts';
import type { Phone, View } from './phone.ts';
import { clockSheet } from './time-views.ts';
import { sheet } from './social-views.ts';
import { pickPerson } from './chat-view.ts';
import { dateStr, parts, storyNow, timeStr } from '../core/clock.ts';
import type { Archive } from '../core/types.ts';

export function settingsView(phone: Phone): View {
  return buildSettings(phone, 'system');
}

/** 消息 App 自己的设置：聊天背景、气泡、表情、通知 */
export function chatSettingsView(phone: Phone): View {
  return buildSettings(phone, 'chat');
}

function buildSettings(phone: Phone, scope: 'system' | 'chat'): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const s = phone.settings;
  const t = s.theme;
  const changed = () => {
    phone.applyTheme();
    saveSettings();
  };

  const section = (title: string, ...rows: HTMLElement[]) => h('section', { class: 'sp-set-section' }, h('div', { class: 'sp-section-title' }, title), h('div', { class: 'sp-set-group' }, rows));
  const row = (label: string, control: HTMLElement, note?: string) =>
    h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, label, note ? h('small', null, note) : null), control);

  const slider = (min: number, max: number, step: number, get: () => number, set: (v: number) => void, unit = '') => {
    const out = h('output', { class: 'sp-set-val' }, `${get()}${unit}`);
    const input = h('input', { type: 'range', min, max, step, value: String(get()) }) as HTMLInputElement;
    const fill = () => input.style.setProperty('--p', `${((Number(input.value) - min) / (max - min)) * 100}%`);
    fill();
    input.addEventListener('input', () => {
      fill();
      set(Number(input.value));
      out.textContent = `${input.value}${unit}`;
      changed();
    });
    return h('span', { class: 'sp-set-slider' }, input, out);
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
  const select = <T extends string>(options: { label: string; value: T }[], get: () => T, set: (v: T) => void) => {
    const el = h('select', { class: 'sp-set-select' }, options.map(o => h('option', { value: o.value, selected: o.value === get() }, o.label))) as HTMLSelectElement;
    el.addEventListener('change', () => {
      set(el.value as T);
      changed();
    });
    return el;
  };
  const swatches = (values: string[], apply: (v: string) => void, kind: 'color' | 'bg') =>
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
      h('div', { class: 'sp-set-row sp-set-block' }, grid, h('button', { class: 'sp-mini-btn', onclick: async () => (await addStickers(phone)) && void fill() }, '＋ 上传表情（可多选）')),
      h('p', { class: 'sp-set-note' }, '含义是写给模型看的，人物发表情时按含义来选；没写含义的只有你自己能看到。删除表情在 设置 → 素材库。'),
    );
  };

  /** 装扮方案：内置几套 + 自己保存的；点一下换上，右键改名、覆盖或删除 */
  const outfitSection = () => {
    const card = (name: string, th: Partial<Theme>, onClick: () => void, onEdit?: () => void) => {
      const b = h(
        'button',
        { class: 'sp-outfit', title: onEdit ? `${name}（右键编辑）` : name, onclick: onClick },
        h('span', { class: 'sp-outfit-prev', style: { background: th.wallpaper ?? 'var(--sp-bg2)' } }, h('i', { style: { background: th.caseColor ?? '#ddd' } }), th.caseCharacter && th.caseCharacter !== 'none' ? h('em', null, CASE_CHARACTERS.find(c => c.value === th.caseCharacter)?.label.slice(-2) ?? '') : null),
        h('span', { class: 'sp-outfit-name' }, name),
      );
      if (onEdit)
        b.addEventListener('contextmenu', e => {
          e.preventDefault();
          onEdit();
        });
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
    const del = (o: Settings['outfits'][number]) => {
      if (!confirm(`删除装扮方案「${o.name}」？`)) return;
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
      h('p', { class: 'sp-set-note' }, '装扮方案会保存整套外观：主题、壁纸、机身、手机壳、公仔、挂饰、气泡和你选的素材图。右键自己的方案可以改名、覆盖或删除。'),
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
      row('MVU 时间变量', pathInput(() => s.mvuTimePath, v => (s.mvuTimePath = v), '留空自动找，如 世界.时间'), '卡里有时间变量时，每段正文后自动读取，不调用模型'),
      row('MVU 地点变量', pathInput(() => s.mvuPlacePath, v => (s.mvuPlacePath = v), '留空自动找')),
      row('MVU 天气变量', pathInput(() => s.mvuWeatherPath, v => (s.mvuWeatherPath = v), '留空自动找')),
      row('日历显示现实节日', toggle(() => s.festivals, v => (s.festivals = v)), '含农历节日；架空世界可以关掉，改用世界书节日'),
      h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '世界书节日', h('small', null, '让模型从世界书找出节日，加进日历（调用一次模型）')), importBtn),
      h('p', { class: 'sp-set-note' }, '没有 MVU 时，正文后的自动更新会顺便判断时间；手机上聊天时，每条消息让时间往前走一两分钟。'),
    );
  };

  const body = h('div', { class: 'sp-app-body sp-settings' });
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
            h('span', { class: 'sp-theme-mini', dataset: { family: f.id } }, h('i'), h('i'), h('i'), h('i')),
          ),
          h('span', { class: 'sp-theme-name' }, f.label),
          h('span', { class: 'sp-theme-desc' }, f.desc),
        ),
      ),
    );
    const chatSection = section(
      '消息',
      row('新消息横幅', toggle(() => s.banners, v => (s.banners = v))),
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
      body.replaceChildren(chatPreview(), section(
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
    body.replaceChildren(
      systemPreview(),
      outfitSection(),
      h('div', { class: 'sp-cells sp-grouped sp-flush' }, h('button', { class: 'sp-cell sp-cell-row', onclick: () => pane.push(libraryView) }, h('span', { class: 'sp-cell-text' }, '素材库'), h('span', { class: 'sp-cell-val' }, '所有上传的图片'), h('span', { class: 'sp-chev' }, icon('chevron', 15)))),
      section('主题', h('div', { class: 'sp-set-row sp-set-block' }, themeCards), h('p', { class: 'sp-set-note' }, '主题会一起换掉图标、配色、气泡、壁纸、手机壳和收起按钮；之后仍可在下面单独调整。')),
      section(
        '整体风格',
        row('深色模式', toggle(() => t.dark, v => (t.dark = v))),
        colorRow('主题色', () => t.accent, v => (t.accent = v), ACCENTS, '按钮、链接、名字的颜色'),
        colorRow('金额颜色', () => t.money, v => (t.money = v), ['#ff9500', '#fa9d3b', '#ff3b30', '#34c759'], '转账卡片、收入'),
      ),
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
              imageRow('背面图片', 'back', () => t.backImage, v => (t.backImage = v), '上传一整张手机壳背面的照片（比如网上看中的公仔壳），翻面时显示它'),
              row('正面公仔大头', toggle(() => t.plushHead, v => (t.plushHead = v)), '正面壳顶再露出一颗带脸的脑袋'),
              row('小尾巴', toggle(() => t.plushTail, v => (t.plushTail = v))),
              imageRow('耳朵图片', 'ear', () => t.earImage, v => ((t.earImage = v), v && t.caseEars === 'none' && (t.caseEars = 'bear')), '用自己找的图代替画的耳朵：上传左耳，右耳自动镜像。透明底 PNG 最好'),
              imageRow('公仔头图片', 'head', () => t.headImage, v => ((t.headImage = v), v && (t.plushHead = true)), '用自己的图代替画的大头，图片底部会被壳挡住一点'),
            ]),
      ),
      section(
        '挂饰（链子、挂绳）',
        row('款式', select(CHARMS, () => t.charm, v => ((t.charm = v), refresh()))),
        imageRow('挂饰图片', 'charm', () => t.charmImage, v => (t.charmImage = v), '上传自己的挂饰图（竖长、透明底最好），会代替上面的款式'),
        ...(t.charm === 'none' ? [] : [colorRow('挂饰颜色', () => t.charmColor, v => (t.charmColor = v), ['#ff8fab', '#c89f7f', '#ffd166', '#8ecae6', '#b8b8ff'])]),
      ),
      section('壁纸', h('div', { class: 'sp-set-row' }, swatches(WALLPAPERS.map(w => w.value), v => ((t.wallpaper = v), (t.wallpaperImage = null)), 'bg')), imageRow('壁纸图片', 'wallpaper', () => t.wallpaperImage, v => (t.wallpaperImage = v), '从素材库选，或上传自己的图片')),
      section('字体', row('手机字体', select(FONTS, () => t.font, v => (t.font = v)), '系统里没有的字体会自动用备用字体')),
      section(
        '位置与大小',
        row('自动适配窗口', toggle(() => s.scale === 0, v => (s.scale = v ? 0 : Math.round(phone.scale() * 100) / 100))),
        row(
          '收起后',
          select(
            [
              { label: '缩小成摆件', value: 'decor' as const },
              { label: '只留小图标', value: 'icon' as const },
            ],
            () => s.idle,
            v => ((s.idle = v), refresh()),
          ),
          '摆件：收起后手机缩小显示锁屏，带壳和挂饰，可以拖动，点一下打开',
        ),
        ...(s.idle === 'decor' ? [row('摆件显示背面', toggle(() => s.decorBack, v => (s.decorBack = v)), '收起时露出手机背面和公仔壳，点一下翻过来打开')] : []),
        ...(s.idle === 'decor' ? [row('摆件大小', slider(18, 80, 1, () => Math.round((s.decorScale || 0.32) * 100), v => (s.decorScale = v / 100), '%'), '收起时也可以拖摆件右下角的小角')] : []),
        row('缩放', slider(35, 120, 1, () => Math.round(phone.scale() * 100), v => (s.scale = v / 100), '%'), '也可以拖手机右下角的小角来调'),
        h('button', { class: 'sp-cell', onclick: () => phone.resetPosition() }, icon('reset', 18), ' 复位位置和大小'),
      ),
      timeSection(),
      section(
        '行为',
        row('显示约会 App', toggle(() => s.datingApp, v => (s.datingApp = v)), '可选的成年人交友模块，默认关闭'),
        row('打开时显示锁屏', toggle(() => s.lockScreen, v => (s.lockScreen = v))),
        row(
          '正文后自动更新',
          select(
            [
              { label: '智能（推荐）', value: 'smart' as const },
              { label: '仅正文提到手机时', value: 'mention' as const },
              { label: '每轮都检查', value: 'always' as const },
              { label: '关闭', value: 'off' as const },
            ],
            () => s.autoUpdate,
            v => ((s.autoUpdate = v), refresh()),
          ),
          '智能：提到手机、时间推进或每隔几轮检查一次，人物会按人设主动发消息、发圈。每次检查调用一次模型',
        ),
        ...(s.autoUpdate === 'smart' ? [row('最多隔几轮检查一次', slider(1, 10, 1, () => s.updateEvery, v => (s.updateEvery = v), ' 轮'))] : []),
        row('把手机内容提供给正文', toggle(() => s.inject, v => (s.inject = v))),
        row('正文显示手机卡片', toggle(() => s.receipts, v => (s.receipts = v))),
        row('保存后回读确认', toggle(() => s.verifySave, v => (s.verifySave = v)), '更可靠，聊天很长时会稍慢'),
      ),
      h('p', { class: 'sp-set-note' }, '聊天背景、气泡、表情和消息通知在 消息 → 我 → 消息设置 里。'),
      h(
        'button',
        {
          class: 'sp-cell sp-danger',
          onclick: () => {
            if (!confirm('把外观恢复为默认？（不影响聊天记录）')) return;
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

  const header = h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, scope === 'chat' ? '消息设置' : '设置'), h('div', { class: 'sp-nav-right' }));
  // 展开时：左边是分类目录，点一下跳到右边对应的设置；右边滚动时目录跟着高亮
  if (pane.width >= WIDE) {
    const index = h('nav', { class: 'sp-set-index' });
    const titles = () => [...body.querySelectorAll<HTMLElement>('.sp-set-section > .sp-section-title, .sp-preview-block')];
    const nameOf = (t: HTMLElement) => (t.classList.contains('sp-preview-block') ? '预览' : (t.textContent ?? ''));
    const highlight = () => {
      const list = titles();
      let cur = 0;
      const top = body.getBoundingClientRect().top + 40;
      list.forEach((t, i) => t.getBoundingClientRect().top <= top && (cur = i));
      [...index.children].forEach((b, i) => b.classList.toggle('sp-on', i === cur));
    };
    const build = () => {
      index.replaceChildren(
        ...titles().map(t =>
          h('button', { class: 'sp-set-index-item', onclick: () => body.scrollTo({ top: (t.closest('section') ?? t).offsetTop - 8, behavior: 'smooth' }) }, nameOf(t)),
        ),
      );
      requestAnimationFrame(highlight);
    };
    new MutationObserver(build).observe(body, { childList: true });
    body.addEventListener('scroll', highlight, { passive: true });
    build();
    const el = h('div', { class: 'sp-app-screen sp-two-col sp-set-wide' }, h('div', { class: 'sp-master' }, header, index), h('div', { class: 'sp-detail' }, h('div', { class: 'sp-app-screen' }, body)));
    return { el };
  }
  const el = h('div', { class: 'sp-app-screen' }, header, body);
  return { el };
}
