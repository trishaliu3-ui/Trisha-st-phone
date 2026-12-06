import { formatMoney, friendRequests, walletState } from '../core/social.ts';
import { convList, displayName, totalUnread } from '../core/views.ts';
import * as host from '../host/st.ts';
import type { PersonDraft } from '../app.ts';
import { imageUrl } from './assets.ts';
import { chooseImage } from './library.ts';
import { avatar, h, icon, switchEl } from './dom.ts';
import { WIDE, type AppMeta, type Phone, type View, type ViewFactory } from './phone.ts';
import type { Archive, Person } from '../core/types.ts';
import type { AppCustom, HomeLayout } from '../settings.ts';
import { ICONS } from './dom.ts';
import { saveSettings } from '../host/st.ts';
import { personaHistory } from '../core/persona.ts';
import { parts, realMinutes, storyNow, timeStr, WEEKDAYS } from '../core/clock.ts';
import { lunarOf, upcoming } from '../core/calendar.ts';
import { weatherGlyph, weatherOn } from '../core/weather.ts';
import { calendarView, weatherView } from './time-views.ts';
import { chatSettingsView, settingsPage, settingsView } from './settings-view.ts';
import { popMenu } from './chat-view.ts';
import { chatView, createGroupView, groupAvatar, groupChatView, momentsView, nav, newMomentsCount, nn, pav, sheet, transferView, walletView } from './social-views.ts';
export { chatView } from './social-views.ts';
import { squareApp } from './square-app.ts';
import { squareState } from '../core/square.ts';
import { mailState } from '../core/mail.ts';
import { listBooks } from './books.ts';
import { shopApp } from './shop-app.ts';
import { readerApp } from './reader-app.ts';
import { mailApp } from './mail-app.ts';
import { callsApp } from './calls-app.ts';
import { musicApp } from './music-app.ts';
import { datingApp } from './dating-app.ts';
import { onMusic, player } from './music-store.ts';
import { gamesApp } from './games-app.ts';
import { favsApp, notesApp, photosApp, searchApp } from './tools-apps.ts';

// ---------- 主屏幕 ----------

type Glyph = Parameters<typeof icon>[0];

interface AppDef {
  id: string;
  name: string;
  glyph: Glyph;
  /** 图标底色渐变 */
  colors: [string, string];
  /** 已可用时的首页；未完成的 App 打开“建设中”页 */
  root?: () => ViewFactory;
  /** 未完成时：计划在哪个阶段完成、会有什么 */
  stage?: string;
  plan?: string;
  dock?: boolean;
  optional?: 'dating';
}

const APPS: AppDef[] = [
  { id: 'phone', name: '电话', glyph: 'phone', colors: ['#6cf08a', '#22b84f'], root: () => callsApp, dock: true },
  { id: 'messages', name: '消息', glyph: 'chat', colors: ['#5ee07a', '#1fb34f'], root: () => messagesApp('chats'), dock: true },
  { id: 'square', name: '广场', glyph: 'square', colors: ['#5c6bff', '#2f2fb3'], root: () => squareApp, dock: true },
  { id: 'shop', name: '商店', glyph: 'bag', colors: ['#ff9a8b', '#ff5e62'], root: () => shopApp, dock: true },
  { id: 'settings', name: '设置', glyph: 'gear', colors: ['#c4c9d0', '#7d858f'], root: () => settingsView, dock: true },
  { id: 'wallet', name: '钱包', glyph: 'wallet', colors: ['#3a3a3c', '#111'], root: () => walletView },
  { id: 'calendar', name: '日历', glyph: 'calendar', colors: ['#ffffff', '#ececec'], root: () => calendarView },
  { id: 'weather', name: '天气', glyph: 'weather', colors: ['#7ec8ff', '#3d8bfd'], root: () => weatherView },
  { id: 'reader', name: '阅读', glyph: 'book', colors: ['#f6d7a7', '#c98b4b'], root: () => readerApp },
  { id: 'photos', name: '相册', glyph: 'photo', colors: ['#ffd36e', '#ff9f43'], root: () => photosApp },
  { id: 'favorites', name: '收藏', glyph: 'star', colors: ['#ffb86c', '#f7743b'], root: () => favsApp },
  { id: 'notes', name: '备忘录', glyph: 'note', colors: ['#fff3a0', '#ffd43b'], root: () => notesApp },
  { id: 'search', name: '搜索', glyph: 'search', colors: ['#9aa5b1', '#5f6b78'], root: () => searchApp },
  { id: 'mail', name: '信件', glyph: 'mail', colors: ['#8ec5ff', '#4a8fe7'], root: () => mailApp },
  { id: 'games', name: '游戏', glyph: 'smile', colors: ['#b18cff', '#7a5cff'], root: () => gamesApp },
  { id: 'music', name: '音乐', glyph: 'music', colors: ['#ff6b81', '#e8364f'], root: () => musicApp },
  { id: 'dating', name: '约会', glyph: 'flame', colors: ['#ff8a5c', '#ff3d6e'], root: () => datingApp, optional: 'dating' },
];

/** 主屏幕布局和自定义（名字、图标、颜色）；启动时由 index 传入设置 */
let homeCfg: () => HomeLayout | undefined = () => undefined;
export function useHomeSettings(get: () => HomeLayout): void {
  homeCfg = get;
}
const customOf = (id: string): AppCustom => homeCfg()?.custom?.[id] ?? {};
export const appName = (a: AppDef): string => customOf(a.id).name || a.name;

/** App 图标：底色和线条颜色由主题决定；自己改过的用自己的图标、图片和颜色 */
function appIconEl(a: AppDef, size = 28): HTMLElement {
  const c = customOf(a.id);
  const glyph = (c.glyph && c.glyph in ICONS ? c.glyph : a.glyph) as Glyph;
  const svg = icon(glyph, size);
  svg.setAttribute('stroke-width', '1.5');
  const el = h('span', { class: `sp-app-icon${c.c1 || c.image ? ' sp-app-custom' : ''}`, dataset: { app: a.id }, style: { '--ic-a': c.c1 || a.colors[0], '--ic-b': c.c2 || c.c1 || a.colors[1], ...(c.c1 ? { '--ic-fg': c.fg || '#ffffff' } : {}) } as Record<string, string> }, svg);
  if (c.image)
    void imageUrl(c.image).then(u => {
      if (!u) return;
      el.style.backgroundImage = `url("${u}")`;
      el.classList.add('sp-app-img');
    });
  return el;
}

/** 应用栏需要的名称和图标 */
export function appMeta(id: string): AppMeta | undefined {
  const a = APPS.find(x => x.id === id);
  return a ? { id, name: appName(a), iconEl: () => appIconEl(a, 24) } : undefined;
}

/** 按设置排好的主屏幕：Dock 和图标格子 */
function homeLayout(dating: boolean): { grid: AppDef[]; dock: AppDef[] } {
  const cfg = homeCfg();
  const hidden = new Set(cfg?.hidden ?? []);
  const apps = APPS.filter(a => (!a.optional || (a.optional === 'dating' && dating)) && !hidden.has(a.id));
  const byId = new Map(apps.map(a => [a.id, a]));
  const dockIds = cfg?.dock?.length ? cfg.dock.filter(id => byId.has(id)).slice(0, 5) : apps.filter(a => a.dock).map(a => a.id);
  const rest = apps.filter(a => !dockIds.includes(a.id));
  const order = cfg?.grid ?? [];
  rest.sort((x, y) => (order.indexOf(x.id) + 1 || 999) - (order.indexOf(y.id) + 1 || 999));
  return { dock: dockIds.map(id => byId.get(id)!), grid: rest };
}

export function allApps(): { id: string; name: string; defaultName: string; glyph: string }[] {
  return APPS.map(a => ({ id: a.id, name: appName(a), defaultName: a.name, glyph: a.glyph }));
}

/** App 的首页；建设中的 App 也能打开（显示建设中说明） */
export function appRoot(id: string): ViewFactory | undefined {
  const a = APPS.find(x => x.id === id);
  if (!a) return undefined;
  return a.root ? a.root() : comingSoonView(a);
}

function comingSoonView(a: AppDef) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, a.name), h('div', { class: 'sp-nav-right' })),
      h(
        'div',
        { class: 'sp-app-body sp-soon' },
        appIconEl(a, 40),
        h('div', { class: 'sp-soon-title' }, `${a.name} · 建设中`),
        h('div', { class: 'sp-soon-stage' }, `计划在${a.stage ?? '后续版本'}完成`),
        h('p', { class: 'sp-soon-plan' }, a.plan ?? ''),
      ),
    );
    return { el };
  };
}

export function homeView(phone: Phone): View {
  const pane = phone.creating;
  const badges: HTMLElement[] = [];
  const appIcon = (a: AppDef, dock: boolean) => {
    const badge = h('span', { class: 'sp-app-badge sp-hidden' });
    if (a.id === 'messages' || a.id === 'square' || a.id === 'mail' || a.id === 'phone' || a.id === 'dating') badges.push(badge);
    badge.dataset.for = a.id;
    const iconEl = appIconEl(a);
    iconEl.append(badge);
    if (!a.root) iconEl.append(h('span', { class: 'sp-app-wip', title: '建设中' }));
    return h(
      'button',
      { class: `sp-app${a.root ? '' : ' sp-app-soon'}`, dataset: { app: a.id }, onclick: () => clickApp(a), oncontextmenu: (e: Event) => (e.preventDefault(), setEditing(true)), 'aria-label': a.root ? appName(a) : `${appName(a)}（建设中）` },
      iconEl,
      dock ? null : h('span', { class: 'sp-app-name' }, appName(a)),
    );
  };
  const notice = h('div', { class: 'sp-home-notice' });
  // 新手引导：三件事做完（或点“不再显示”）就不再出现
  const guide = h('div', { class: 'sp-guide sp-hidden' });
  const renderGuide = () => {
    const s = phone.app.state;
    const set = phone.settings;
    if (!s || set.guideDone) return guide.classList.add('sp-hidden');
    const steps = [
      { done: Object.keys(s.contacts).length > 0, label: '导入人物', hint: '消息 → 通讯录 → 从角色卡和世界书导入', go: () => phone.openApp('messages', appRoot('messages')!) },
      { done: storyNow(s, phone.app.chat()).source !== 'real', label: '设好剧情时间', hint: '有 MVU 或状态栏会自动读；没有就手动设一次', go: () => phone.openDetail(phone.openApp('settings', settingsView), settingsPage('time')) },
      { done: set.guideReply, label: '选回复方式', hint: '对方自动回、手动让 TA 回，还是跟正文一起回', go: () => { set.guideReply = true; saveSettings(); phone.openApp('messages', appRoot('messages')!).push(chatSettingsView); } },
    ];
    if (steps.every(x => x.done)) {
      set.guideDone = true;
      saveSettings();
      return guide.classList.add('sp-hidden');
    }
    guide.classList.remove('sp-hidden');
    guide.replaceChildren(
      h('div', { class: 'sp-guide-top' }, h('b', null, '开始使用'), h('button', { class: 'sp-guide-x', onclick: () => ((set.guideDone = true), saveSettings(), renderGuide()) }, '不再显示')),
      ...steps.map((x, i) => h('button', { class: `sp-guide-step${x.done ? ' sp-done' : ''}`, onclick: x.go }, h('span', { class: 'sp-guide-n' }, x.done ? icon('check', 12) : String(i + 1)), h('span', null, h('b', null, x.label), h('small', null, x.hint)))),
    );
  };
  const grid = h('div', { class: 'sp-grid' });
  const dock = h('div', { class: 'sp-dock' });
  let sig = '';
  let editing = false;
  const renderIcons = (force = false) => {
    const next = JSON.stringify([phone.settings.datingApp, phone.settings.home]);
    if (!force && next === sig) return;
    sig = next;
    badges.length = 0;
    const lay = homeLayout(phone.settings.datingApp);
    grid.replaceChildren(...lay.grid.map(a => appIcon(a, false)));
    dock.replaceChildren(...lay.dock.map(a => appIcon(a, true)));
  };
  // ---------- 编辑主屏幕：长按图标进入，拖动排序，点图标改名字 / 图标 / 颜色 ----------
  const doneBtn = h('button', { class: 'sp-home-done', onclick: () => setEditing(false) }, '完成');
  const setEditing = (v: boolean) => {
    editing = v;
    el.classList.toggle('sp-editing', v);
    renderGuide();
  };
  const saveOrder = () => {
    const ids = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>('.sp-app')].map(b => b.dataset.app!);
    const home = phone.settings.home;
    home.grid = ids(grid);
    home.dock = ids(dock);
    saveSettings();
    renderIcons(true);
    phone.app.emit();
  };
  // 拖动：被拖的图标留在原位变淡当占位，另做一个跟着指针走的“影子”；整个主屏幕（格子和 Dock）都能放
  let drag: { el: HTMLElement; x: number; y: number; moved: boolean; id: number; ghost?: HTMLElement; ox: number; oy: number } | null = null;
  let justDragged = false;
  let lastSwap = 0;
  const scaleOf = () => {
    const r = el.getBoundingClientRect();
    return el.offsetWidth ? r.width / el.offsetWidth : 1;
  };
  const begin = (b: HTMLElement, e: PointerEvent) => {
    const r = b.getBoundingClientRect();
    drag = { el: b, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top };
  };
  const placeGhost = (e: PointerEvent) => {
    if (!drag?.ghost) return;
    const k = scaleOf();
    const hr = el.getBoundingClientRect();
    drag.ghost.style.left = `${(e.clientX - drag.ox - hr.left) / k}px`;
    drag.ghost.style.top = `${(e.clientY - drag.oy - hr.top) / k}px`;
  };
  const onDown = (e: PointerEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.sp-app');
    if (!b || e.button !== 0 || !el.contains(b)) return;
    if (!editing) {
      // 长按进入编辑，不松手就可以直接拖
      let fired = false;
      const t = setTimeout(() => {
        fired = true;
        setEditing(true);
        justDragged = true;
        begin(b, e);
        cleanup();
      }, 450);
      const cleanup = () => (window.removeEventListener('pointerup', cancel), window.removeEventListener('pointermove', move));
      const cancel = () => (fired || clearTimeout(t), cleanup());
      const move = (m: PointerEvent) => Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 8 && cancel();
      window.addEventListener('pointerup', cancel);
      window.addEventListener('pointermove', move);
      return;
    }
    begin(b, e);
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      drag.el.classList.add('sp-dragging');
      const g = drag.el.cloneNode(true) as HTMLElement;
      g.classList.remove('sp-dragging');
      g.classList.add('sp-app-ghost');
      g.removeAttribute('data-app');
      g.style.width = `${drag.el.offsetWidth}px`;
      el.append(g);
      drag.ghost = g;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* 忽略 */
      }
    }
    e.preventDefault();
    placeGhost(e);
    // 拖到图标区的上下边缘时自动滚动（图标多、看不全的时候）
    const main = el.querySelector<HTMLElement>('.sp-home-main');
    if (main) {
      const r = main.getBoundingClientRect();
      if (e.clientY > r.bottom - 36 && e.clientY < r.bottom + 10) main.scrollTop += 10;
      else if (e.clientY < r.top + 36 && e.clientY > r.top - 10) main.scrollTop -= 10;
    }
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const target = under?.closest<HTMLElement>('.sp-app[data-app]');
    const zone = under?.closest<HTMLElement>('.sp-dock, .sp-grid');
    const now = Date.now();
    if (target && target !== drag.el && el.contains(target)) {
      if (now - lastSwap < 120) return; // 换位后图标会挪动，稍等一下免得来回抖
      const r = target.getBoundingClientRect();
      const after = target.parentElement === drag.el.parentElement && target.compareDocumentPosition(drag.el) & Node.DOCUMENT_POSITION_PRECEDING ? e.clientX > r.left + r.width * 0.3 : e.clientX > r.left + r.width * 0.7;
      const ref = after ? target.nextSibling : target;
      if (ref !== drag.el && drag.el.nextSibling !== ref) {
        target.parentElement!.insertBefore(drag.el, ref);
        lastSwap = now;
      }
    } else if (zone && el.contains(zone) && !target && drag.el.parentElement !== zone) {
      zone.append(drag.el);
      lastSwap = now;
    }
    // Dock 最多 5 个：多出来的挤回格子最前面
    while (dock.querySelectorAll('.sp-app').length > 5) {
      const extra = [...dock.querySelectorAll<HTMLElement>('.sp-app')].find(x => x !== drag!.el)!;
      grid.prepend(extra);
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag.el.classList.remove('sp-dragging');
    drag.ghost?.remove();
    try {
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    } catch {
      /* 忽略 */
    }
    drag = null;
    if (moved) {
      justDragged = true;
      saveOrder();
      setTimeout(() => (justDragged = false), 0);
    }
  };
  const clickApp = (a: AppDef) => {
    if (justDragged) {
      justDragged = false;
      return;
    }
    if (editing) return void pane.push(appEditView(a.id));
    phone.openApp(a.id, appRoot(a.id)!);
  };
  // 小组件：时间天气、接下来的日程、继续阅读（展开时在左边一列，合上时在图标上方一排）
  const widgets = h('div', { class: 'sp-widgets' });
  const wide = pane.width >= WIDE;
  const el = h('div', { class: `sp-home${wide ? ' sp-home-wide' : ''}` }, notice, guide, doneBtn, h('div', { class: 'sp-home-main' }, widgets, grid), dock);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  let readSig = '';
  const renderWidgets = () => {
    const app = phone.app;
    const s = app.state as Archive | null;
    const now = s ? storyNow(s, app.chat()) : { minutes: realMinutes(), source: 'real' as const };
    const p = parts(now.minutes);
    const w = s && now.source !== 'real' ? weatherOn(now.place ?? '', now.minutes, now.weather) : null;
    const l = lunarOf(now.minutes);
    const soon = s ? upcoming(s, app.chat(), now.minutes, 7, { real: phone.settings.festivals }).slice(0, wide ? 4 : 2) : [];
    const clock = h(
      'button',
      { class: 'sp-widget sp-w-clock', onclick: () => phone.openApp('weather', appRoot('weather')!) },
      h('div', { class: 'sp-w-time' }, timeStr(p)),
      h('div', { class: 'sp-w-date' }, now.label || `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}`),
      l && !now.label ? h('div', { class: 'sp-w-sub' }, `农历${l.month}${l.day}`) : null,
      w ? h('div', { class: 'sp-w-weather' }, icon(weatherGlyph(String(w.cond)), 15), `${now.place ? `${now.place} ` : ''}${w.cond} ${w.lo}°~${w.hi}°`) : h('div', { class: 'sp-w-sub' }, now.source === 'real' ? '还不知道剧情时间' : ''),
    );
    const cal = h(
      'button',
      { class: 'sp-widget sp-w-cal', onclick: () => phone.openApp('calendar', appRoot('calendar')!) },
      h('div', { class: 'sp-w-title' }, icon('calendar', 14), '接下来'),
      ...(soon.length
        ? soon.map(u => h('div', { class: 'sp-w-item' }, h('b', null, u.inDays === 0 ? '今天' : u.inDays === 1 ? '明天' : `${u.inDays}天后`), h('span', null, u.item.title)))
        : [h('div', { class: 'sp-w-sub' }, '这周没有安排')]),
    );
    const read = h('button', { class: 'sp-widget sp-w-read sp-hidden', onclick: () => phone.openApp('reader', appRoot('reader')!) });
    // 正在放歌：小组件（合上时顶替“接下来”）
    const t = player.current;
    const song = t
      ? h(
          'button',
          { class: 'sp-widget sp-w-music', onclick: () => phone.openApp('music', appRoot('music')!) },
          h('div', { class: 'sp-w-title' }, icon('music', 14), player.together && s ? `和 ${displayName(s, player.together)} 一起听` : '正在播放'),
          h('div', { class: 'sp-w-book' }, t.title),
          h('div', { class: 'sp-w-sub' }, t.artist || t.platform || ''),
          t.kind === 'file' ? h('span', { class: 'sp-w-play', role: 'button', 'aria-label': player.audio.paused ? '播放' : '暂停', onclick: (e: Event) => (e.stopPropagation(), player.toggle()) }, icon(player.audio.paused ? 'play' : 'pause', 16)) : null,
        )
      : null;
    widgets.classList.toggle('sp-has-music', !!song);
    widgets.replaceChildren(...nn(clock, song, cal, read));
    void listBooks()
      .then(books => {
        const b = books.find(x => x.opened);
        const sig = b ? `${b.id}|${b.progress.ch}` : '';
        readSig = sig;
        if (!b) return;
        const pct = Math.min(100, Math.round(((b.progress.ch + b.progress.ratio) / Math.max(1, b.chapters.length)) * 100));
        read.replaceChildren(h('div', { class: 'sp-w-title' }, icon('book', 14), '继续阅读'), h('div', { class: 'sp-w-book' }, b.title), h('div', { class: 'sp-w-sub' }, `${b.chapters[b.progress.ch] ?? ''} · ${pct}%`), h('div', { class: 'sp-w-bar' }, h('i', { style: { width: `${pct}%` } })));
        read.classList.remove('sp-hidden');
      })
      .catch(() => {});
    void readSig;
  };
  const update = () => {
    renderIcons();
    renderWidgets();
    renderGuide();
    const app = phone.app;
    const s = app.state;
    const unread = s ? totalUnread(s, app.chat()) : 0;
    let sqUnseen = 0;
    if (s?.sqMe?.name) {
      const st = squareState(s, app.chat());
      sqUnseen = st.notices.filter(n => n.seq > (s.sqMe?.seenSeq ?? 0) && !s.sqMe?.muted?.includes(n.actor) && !s.sqMe?.blocked?.includes(n.actor)).length;
    }
    let mailNew = 0;
    if (s) {
      const read = new Set(s.mailRead ?? []);
      mailNew = mailState(s, app.chat()).mails.filter(m => m.to === 'user' && m.delivered && !read.has(m.id)).length;
    }
    for (const b of badges) {
      const n = b.dataset.for === 'square' ? sqUnseen : b.dataset.for === 'mail' ? mailNew : b.dataset.for === 'phone' ? (s ? app.missedCalls() : 0) : b.dataset.for === 'dating' ? (s?.dating?.matches.filter(m => m.msgs.length > m.read && !m.ended).length ?? 0) : unread;
      b.textContent = n ? String(Math.min(99, n)) : '';
      b.classList.toggle('sp-hidden', !n);
    }
    // 只在需要注意时出现，平时不占位置
    const msg = app.loadError ? `存档无法读取：${app.loadError}` : !s ? '先在酒馆里打开一个聊天' : '';
    notice.textContent = msg;
    notice.className = msg ? 'sp-home-notice' : 'sp-hidden';
  };
  update();
  // 换歌、暂停时更新小组件（播放进度不用跟着刷新）
  let musicSig = '';
  const offMusic = onMusic(() => {
    const sig = `${player.current?.id ?? ''}|${player.audio.paused}|${player.together ?? ''}`;
    if (sig !== musicSig) ((musicSig = sig), renderWidgets());
  });
  return {
    el,
    update,
    destroy: offMusic,
    // 状态栏文字颜色跟壁纸深浅走
    get dark() {
      return phone.settings.theme.family === 'noir' || phone.settings.theme.dark;
    },
  };
}

// ---------- 消息 App ----------

type Tab = 'chats' | 'contacts' | 'discover' | 'me';

/** 分组列表里的一行：左侧线条图标、文字、右侧附加内容和箭头 */
function cellRow(glyph: Glyph, text: string, onclick: () => void, extra?: Node | null): HTMLElement {
  return h('button', { class: 'sp-cell sp-cell-row', onclick }, h('span', { class: 'sp-cell-ic' }, icon(glyph, 18)), h('span', { class: 'sp-cell-text' }, text), extra ?? null, h('span', { class: 'sp-chev' }, icon('chevron', 15)));
}
const TABS: { id: Tab; name: string; glyph: Glyph }[] = [
  { id: 'chats', name: '消息', glyph: 'chat' },
  { id: 'contacts', name: '通讯录', glyph: 'person' },
  { id: 'discover', name: '发现', glyph: 'moments' },
  { id: 'me', name: '我', glyph: 'me' },
];

/** 消息 App：窄屏单栏；宽屏（展开整屏）左边列表、右边聊天。 */
function messagesApp(initial: Tab) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const wide = pane.width >= WIDE;
    let tab: Tab = initial;
    let detail: View | null = null;
    const body = h('div', { class: 'sp-master-body' });
    const title = h('div', { class: 'sp-nav-title' });
    const right = h('div', { class: 'sp-nav-right' });
    const tabs = h('nav', { class: 'sp-tabbar' });
    const large = h('h1', { class: 'sp-large-title' });
    const master = h(
      'div',
      { class: 'sp-master' },
      h('header', { class: 'sp-nav sp-nav-plain' }, h('button', { class: 'sp-nav-btn', 'aria-label': '返回主屏幕', title: '回到主屏幕（App 留在后台）', onclick: () => pane.pop() }, icon('back')), title, right),
      h('div', { class: 'sp-app-body sp-master-scroll' }, large, body),
      tabs,
    );
    const detailHost = h('div', { class: 'sp-detail' }, h('div', { class: 'sp-empty' }, '选择一个会话'));
    const el = h('div', { class: `sp-app-screen${wide ? ' sp-two-col' : ''}` }, master, wide ? detailHost : null);

    const showDetail = (factory: (p: Phone) => View) => {
      detail?.destroy?.();
      phone.creating = pane;
      phone.embedding = true;
      phone.embedClose = () => {
        detail?.destroy?.();
        detail = null;
        detailHost.replaceChildren(h('div', { class: 'sp-empty' }, '选择一个会话'));
        render();
      };
      try {
        detail = factory(phone);
        detail.factory ??= factory;
      } finally {
        phone.embedding = false;
        phone.embedClose = null;
      }
      detailHost.replaceChildren(detail.el);
      render();
    };
    const open = (factory: (p: Phone) => View) => (wide ? showDetail(factory) : pane.push(factory));

    const render = () => {
      const app = phone.app;
      const s = app.state;
      const selected = detail?.personId;
      large.textContent = TABS.find(x => x.id === tab)!.name;
      title.textContent = '';
      right.replaceChildren();
      tabs.replaceChildren(
        ...TABS.map(t =>
          h(
            'button',
            { class: `sp-tab${t.id === tab ? ' sp-on' : ''}`, onclick: () => ((tab = t.id), render()) },
            icon(t.glyph, 22),
            h('span', null, t.name),
          ),
        ),
      );
      if (!s) {
        body.replaceChildren(h('div', { class: 'sp-empty' }, app.loadError ? `存档无法读取：${app.loadError}` : '先在酒馆里打开一个聊天'));
        return;
      }
      if (tab === 'chats') {
        right.append(
          h(
            'button',
            {
              class: 'sp-nav-btn',
              title: '刷新：让联系人按剧情决定是否发来新消息（会调用一次模型）',
              'aria-label': '刷新',
              onclick: () => {
                const wait = app.refreshWait();
                if (wait > 0) return phone.toast(`刷新冷却中，${Math.ceil(wait / 1000)} 秒后再试`);
                void app.refresh();
              },
            },
            icon('refresh'),
          ),
          h('button', { class: 'sp-nav-btn', title: '发起群聊', 'aria-label': '发起群聊', onclick: () => open(createGroupView) }, icon('plus')),
        );
        const list = convList(s, app.chat());
        body.replaceChildren(
          list.length
            ? h(
                'ul',
                { class: 'sp-list' },
                list.map(c =>
                  h(
                    'li',
                    null,
                    h(
                      'button',
                      { class: `sp-row${selected === c.key ? ' sp-selected' : ''}`, onclick: () => open(c.group ? groupChatView(c.key) : chatView(c.key)) },
                      c.group ? groupAvatar(c.group.members.map(m => s.people[m]?.name ?? '?')) : pav(s, c.key, 46),
                      h(
                        'div',
                        { class: 'sp-row-main' },
                        h('div', { class: 'sp-row-top' }, h('span', { class: 'sp-row-name' }, c.title), c.pinned ? h('span', { class: 'sp-pin' }, '置顶') : null, c.group && !c.group.userIn ? h('span', { class: 'sp-tag-warn' }, '已退出') : null),
                        h(
                          'div',
                          { class: 'sp-row-sub' },
                          app.typing.has(c.key) ? '正在输入…' : c.last ? `${c.last.mine ? '我：' : c.group && c.last.actor !== 'user' && c.last.kind !== 'system' ? `${displayName(s, c.last.actor)}：` : ''}${c.last.text}` : '',
                        ),
                      ),
                      c.unread ? h('span', { class: 'sp-unread' }, String(c.unread)) : null,
                    ),
                  ),
                ),
              )
            : h('div', { class: 'sp-empty' }, '还没有会话。去通讯录找个人聊聊吧。'),
        );
      } else if (tab === 'contacts') {
        right.append(h('button', { class: 'sp-nav-btn', 'aria-label': '添加联系人', onclick: () => open(addContactView) }, icon('plus')));
        const contactRow = (p: Person, sub: string, extra?: HTMLElement | null) =>
          h(
            'li',
            null,
            h(
              'button',
              {
                class: `sp-row${selected === p.id ? ' sp-selected' : ''}`,
                onclick: () => open(personView(p.id)),
                oncontextmenu: (e: MouseEvent) => {
                  e.preventDefault();
                  popMenu(phone, pane, e.currentTarget as HTMLElement, [
                    { label: '资料', glyph: 'person', run: () => open(personView(p.id)) },
                    ...(s.contacts[p.id] ? [{ label: '删联系人', glyph: 'minus' as const, run: () => void removePerson(phone, p.id, 'contact') }] : []),
                    { label: '彻底删除', glyph: 'trash', danger: true, run: () => void removePerson(phone, p.id, 'all') },
                  ]);
                },
              },
              pav(s, p.id, 44),
              h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-top' }, h('span', { class: 'sp-row-name' }, displayName(s, p.id)), extra ?? null), h('div', { class: 'sp-row-sub' }, sub)),
            ),
          );
        const sortByName = (a: Person, b: Person) => displayName(s, a.id).localeCompare(displayName(s, b.id), 'zh');
        const contacts = Object.values(s.people).filter(p => s.contacts[p.id]).sort(sortByName);
        const others = Object.values(s.people).filter(p => !s.contacts[p.id]).sort(sortByName);
        const incoming = friendRequests(s, app.chat()).filter(r => r.status === 'pending' && r.to === 'user').length;
        body.replaceChildren(
          ...nn(
            h(
              'div',
              { class: 'sp-cells sp-grouped' },
              cellRow('userplus', '新的朋友', () => open(friendRequestsView), incoming ? h('span', { class: 'sp-unread' }, String(incoming)) : null),
              cellRow('import', '从角色卡和世界书导入', () => open(importView)),
              cellRow('sparkle', '生成新人物', () => open(generateView)),
            ),
            contacts.length
              ? h('ul', { class: 'sp-list' }, contacts.map(p => contactRow(p, p.signature || p.summary, s.contacts[p.id]?.blocked ? h('span', { class: 'sp-tag-warn' }, '已拉黑') : null)))
              : h('div', { class: 'sp-empty' }, '通讯录是空的。可以从角色卡和世界书导入人物，或生成新人物。'),
            others.length
              ? h(
                  'div',
                  null,
                  h('div', { class: 'sp-section-title sp-pad' }, '其他人物（还不是联系人）'),
                  h('ul', { class: 'sp-list' }, others.map(p => contactRow(p, p.status ? `${p.status === 'dead' ? '已故' : '失踪'} · ${p.summary}` : p.source === 'story' ? `剧情中出现 · ${p.summary}` : p.summary))),
                )
              : null,
          ),
        );
      } else if (tab === 'discover') {
        const fresh = newMomentsCount(s, app.chat());
        body.replaceChildren(
          h('div', { class: 'sp-cells sp-grouped' }, cellRow('moments', '朋友圈', () => pane.push(momentsView), fresh ? h('span', { class: 'sp-dot' }) : null)),
          h('div', { class: 'sp-cells sp-grouped' }, cellRow('shake', '摇一摇', () => open(shakeView))),
        );
      } else {
        const w = walletState(s, app.chat());
        const me = s.me ?? {};
        body.replaceChildren(
          h(
            'button',
            { class: 'sp-me sp-me-row', onclick: () => open(meView) },
            pav(s, 'user', 64),
            h('div', { class: 'sp-me-text' }, h('div', { class: 'sp-me-name' }, me.nickname || host.names().user), h('div', { class: 'sp-row-sub' }, me.signature || '设置头像、签名和朋友圈封面')),
            h('span', { class: 'sp-chev' }, icon('chevron', 16)),
          ),
          h('div', { class: 'sp-cells sp-grouped' }, cellRow('wallet', '服务 · 钱包', () => void phone.openApp('wallet', walletView), h('span', { class: 'sp-cell-val' }, w.initialized ? formatMoney(w.balance, w.currency) : '未设置'))),
          h('div', { class: 'sp-cells sp-grouped' }, cellRow('palette', '消息设置', () => open(chatSettingsView), h('span', { class: 'sp-cell-val' }, '背景 · 气泡 · 表情'))),
        );
      }
    };
    render();
    return {
      el,
      update: () => {
        render();
        detail?.update?.();
      },
      destroy: () => detail?.destroy?.(),
      get personId() {
        return detail?.personId;
      },
      get detailFactory() {
        return detail?.factory;
      },
      ...(wide ? { showDetail } : {}),
    };
  };
}

// ---------- 添加联系人 / 导入 / 生成 / 摇一摇 ----------

/** 选择“加为联系人 / 只记为认识的人”的分段控件 */
function addModeSeg(init: 'contact' | 'known', onChange: (v: 'contact' | 'known') => void): HTMLElement {
  let mode = init;
  const seg = h('div', { class: 'sp-seg', role: 'radiogroup' });
  const render = () =>
    seg.replaceChildren(
      ...(
        [
          ['contact', '加为联系人'],
          ['known', '只存资料'],
        ] as const
      ).map(([v, label]) => h('button', { class: `sp-seg-btn${mode === v ? ' sp-on' : ''}`, role: 'radio', 'aria-checked': String(mode === v), onclick: () => ((mode = v), onChange(v), render()) }, label)),
    );
  render();
  return seg;
}

/** 可勾选的人物草稿列表（导入和生成共用）；editable 时可以直接改名字和设定 */
function draftList(drafts: PersonDraft[], picks: Set<number>, editable: boolean, only?: number[]): HTMLElement {
  return h(
    'ul',
    { class: 'sp-list sp-rounded sp-drafts' },
    (only ?? drafts.map((_, i) => i)).map(i => {
      const d = drafts[i]!;
      const check = h('input', { type: 'checkbox', class: 'sp-check', checked: picks.has(i), 'aria-label': `选择 ${d.name}` }) as HTMLInputElement;
      check.addEventListener('change', () => (check.checked ? picks.add(i) : picks.delete(i)));
      const main = editable
        ? h(
            'div',
            { class: 'sp-row-main sp-draft-edit' },
            h('input', { class: 'sp-field sp-field-sm', value: d.name, 'aria-label': '名字', oninput: (e: Event) => (d.name = (e.target as HTMLInputElement).value) }),
            h('textarea', { class: 'sp-field sp-field-sm', rows: 2, value: d.summary, 'aria-label': '人物设定', oninput: (e: Event) => (d.summary = (e.target as HTMLTextAreaElement).value) }),
            h('input', { class: 'sp-field sp-field-sm', value: d.speechStyle, placeholder: '说话习惯', 'aria-label': '说话习惯', oninput: (e: Event) => (d.speechStyle = (e.target as HTMLInputElement).value) }),
          )
        : h(
            'div',
            { class: 'sp-row-main' },
            h('div', { class: 'sp-row-name' }, d.name),
            h('div', { class: 'sp-row-sub sp-wrap' }, d.summary || '（资料里没有更多介绍）'),
            d.relation ? h('div', { class: 'sp-draft-rel' }, `与你：${d.relation}`) : null,
            d.note ? h('div', { class: 'sp-draft-note' }, d.note) : null,
          );
      return h('li', null, h('label', { class: 'sp-row sp-row-top-align' }, check, avatar(d.name || '?', 40), main));
    }),
  );
}

function importControls(phone: Phone, getDrafts: () => PersonDraft[], picks: Set<number>, source: 'worldbook' | 'generated', done: () => void): HTMLElement[] {
  let mode: 'contact' | 'known' = 'contact';
  const btn = h('button', { class: 'sp-btn-primary' }, '添加所选') as HTMLButtonElement;
  btn.addEventListener('click', async () => {
    const list = getDrafts().filter((_, i) => picks.has(i)).filter(d => d.name.trim());
    if (!list.length) return phone.toast('先勾选要添加的人');
    btn.disabled = true;
    const r = await phone.app.importPeople(list, source, mode === 'contact');
    btn.disabled = false;
    phone.toast(r.ok ? `已添加 ${list.length} 人` : r.reason);
    if (r.ok) done();
  });
  return [h('div', { class: 'sp-section-title' }, '添加方式'), addModeSeg(mode, v => (mode = v)), btn];
}

function importView(phone: Phone): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-form' });
  const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '导入人物'), h('div', { class: 'sp-nav-right' })), body);
  let drafts: PersonDraft[] = [];
  const picks = new Set<number>();
  const run = async () => {
    body.replaceChildren(h('div', { class: 'sp-loading' }, h('span', { class: 'sp-spinner' }), '正在阅读角色卡和世界书…'));
    const r = await app.extractCharacters();
    if (typeof r === 'string') {
      body.replaceChildren(h('div', { class: 'sp-empty' }, r), h('button', { class: 'sp-btn-primary', onclick: () => void run() }, '重试'));
      return;
    }
    drafts = r.list;
    picks.clear();
    const idx = drafts.map((_, i) => i);
    const known = idx.filter(i => !drafts[i]!.status && drafts[i]!.knows !== 'no' && drafts[i]!.knows !== 'unclear');
    const strangers = idx.filter(i => !drafts[i]!.status && (drafts[i]!.knows === 'no' || drafts[i]!.knows === 'unclear'));
    const gone = idx.filter(i => !!drafts[i]!.status);
    for (const i of known) picks.add(i);
    const goneBox = h('div', { class: 'sp-hidden' }, gone.length ? draftList(drafts, picks, false, gone) : null);
    body.replaceChildren(
      ...nn(
        h('p', { class: 'sp-hint' }, `从角色卡${r.books ? `和 ${r.books} 本世界书` : ''}里找到 ${drafts.length} 位人物。已经在通讯录里的不会重复列出。`),
        !drafts.length ? h('div', { class: 'sp-empty' }, '没有找到新的具体人物。可以手动创建，或用“生成新人物”。') : null,
        known.length ? h('div', { class: 'sp-section-title' }, `你认识的人（${known.length}）`) : null,
        known.length ? draftList(drafts, picks, false, known) : null,
        strangers.length ? h('div', { class: 'sp-section-title' }, `可能还不认识你（${strangers.length}）`) : null,
        strangers.length ? h('p', { class: 'sp-hint' }, '例如角色的家人、只在设定里出现的人。勾选后只存为人物资料，不进通讯录；想认识可以之后在资料卡里发好友申请。') : null,
        strangers.length ? draftList(drafts, picks, false, strangers) : null,
        gone.length
          ? h(
              'button',
              {
                class: 'sp-btn-plain sp-block',
                onclick: (e: Event) => {
                  goneBox.classList.toggle('sp-hidden');
                  (e.currentTarget as HTMLElement).textContent = goneBox.classList.contains('sp-hidden') ? `显示已故 / 失踪的人物（${gone.length}）` : '隐藏已故 / 失踪的人物';
                },
              },
              `显示已故 / 失踪的人物（${gone.length}）`,
            )
          : null,
        gone.length ? goneBox : null,
        gone.length ? h('p', { class: 'sp-hint' }, '已故或失踪的人只能存为资料，不会进通讯录，也不会给你发消息。') : null,
        ...(drafts.length ? importControls(phone, () => drafts, picks, 'worldbook', back) : []),
        h('button', { class: 'sp-btn-plain sp-block', onclick: () => void run() }, '重新读取'),
      ),
    );
  };
  body.replaceChildren(
    h('p', { class: 'sp-hint' }, '会读取当前角色卡（群聊时为所有成员）、角色绑定的世界书和聊天世界书，让模型从中找出具体人物的名字和设定，你勾选后再添加。会调用一次模型。'),
    h('button', { class: 'sp-btn-primary', onclick: () => void run() }, '开始读取'),
  );
  return { el };
}

function generateView(phone: Phone): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const hint = h('textarea', { class: 'sp-field', rows: 3, placeholder: '想要什么样的人？例如：同社团的学妹，活泼，有点粘人；或者：楼下便利店的夜班店员' }) as HTMLTextAreaElement;
  let count = 1;
  const seg = h('div', { class: 'sp-seg' });
  const renderSeg = () => seg.replaceChildren(...[1, 3, 5].map(n => h('button', { class: `sp-seg-btn${count === n ? ' sp-on' : ''}`, onclick: () => ((count = n), renderSeg()) }, `${n} 人`)));
  renderSeg();
  const results = h('div');
  let drafts: PersonDraft[] = [];
  const picks = new Set<number>();
  const gen = h('button', { class: 'sp-btn-primary' }, '生成') as HTMLButtonElement;
  gen.addEventListener('click', async () => {
    gen.disabled = true;
    gen.textContent = '生成中…';
    const r = await app.generatePeople(hint.value, count);
    gen.disabled = false;
    gen.textContent = '重新生成';
    if (typeof r === 'string') return phone.toast(r);
    drafts = r;
    picks.clear();
    drafts.forEach((_, i) => picks.add(i));
    results.replaceChildren(h('div', { class: 'sp-section-title' }, '生成结果（可以直接修改）'), draftList(drafts, picks, true), ...importControls(phone, () => drafts, picks, 'generated', back));
  });
  const el = h(
    'div',
    { class: 'sp-app-screen' },
    h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '生成新人物'), h('div', { class: 'sp-nav-right' })),
    h(
      'div',
      { class: 'sp-app-body sp-form' },
      h('div', { class: 'sp-section-title' }, '描述'),
      hint,
      h('div', { class: 'sp-section-title' }, '数量'),
      seg,
      gen,
      h('p', { class: 'sp-hint' }, '按当前世界观生成，不会编造和你的共同经历。也可以点右上角 + 完全手动创建。'),
      results,
    ),
  );
  return { el };
}

function shakeView(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const result = h('div', { class: 'sp-shake-result' });
  const phoneIc = h('div', { class: 'sp-shake-ic' }, icon('shake', 64));
  const btn = h('button', { class: 'sp-btn-primary sp-shake-btn' }, '摇一摇') as HTMLButtonElement;
  let found: PersonDraft | null = null;
  const shake = async () => {
    btn.disabled = true;
    result.replaceChildren(h('div', { class: 'sp-loading' }, h('span', { class: 'sp-spinner' }), '正在搜寻同一时刻摇晃手机的人…'));
    phoneIc.classList.remove('sp-shaking');
    void phoneIc.offsetWidth;
    phoneIc.classList.add('sp-shaking');
    const r = await app.shake();
    btn.disabled = false;
    btn.textContent = '再摇一次';
    if (typeof r === 'string') return result.replaceChildren(h('div', { class: 'sp-empty' }, r));
    found = r;
    result.replaceChildren(
      h(
        'div',
        { class: 'sp-shake-card' },
        avatar(r.name, 52),
        h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-top' }, h('span', { class: 'sp-row-name' }, r.name), r.distance ? h('span', { class: 'sp-shake-dist' }, r.distance) : null), h('div', { class: 'sp-row-sub sp-wrap' }, r.signature || r.summary)),
      ),
      h('p', { class: 'sp-hint' }, r.summary),
      h(
        'button',
        {
          class: 'sp-btn-primary',
          onclick: async () => {
            if (!found) return;
            const v = await sheet(phone, `向 ${found.name} 打招呼`, [{ label: '打招呼的话', placeholder: '你好，刚刚也在摇手机吗？' }], '发送');
            if (!v) return;
            const c = await app.createPerson({ name: found.name, summary: found.summary, speechStyle: found.speechStyle, signature: found.signature, source: 'generated', addContact: false });
            if (!c.ok) return phone.toast(c.reason);
            const q = await app.sendFriendRequest(c.eventId, v[0] || '你好');
            phone.toast(q.ok ? '已打招呼，等对方通过' : q.reason);
            found = null;
            result.replaceChildren();
          },
        },
        '打招呼',
      ),
    );
  };
  btn.addEventListener('click', () => void shake());
  const el = h(
    'div',
    { class: 'sp-app-screen sp-shake' },
    h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '摇一摇'), h('div', { class: 'sp-nav-right' })),
    h('div', { class: 'sp-app-body sp-form sp-shake-body' }, phoneIc, btn, result, h('p', { class: 'sp-hint sp-center' }, '会按当前场景找一个附近的陌生人，调用一次模型。打招呼后对方会按人设决定是否通过。')),
  );
  return { el };
}

function addContactView(phone: Phone): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const name = h('input', { class: 'sp-field', placeholder: '姓名或称呼（必填）', maxlength: 40 }) as HTMLInputElement;
  const summary = h('textarea', { class: 'sp-field', rows: 3, placeholder: '一句人物设定，例如：大学室友，嘴硬心软，学医' }) as HTMLTextAreaElement;
  const style = h('textarea', { class: 'sp-field', rows: 2, placeholder: '说话习惯（可选），例如：短句、冷幽默、少表情' }) as HTMLTextAreaElement;
  const remark = h('input', { class: 'sp-field', placeholder: '备注名（可选）', maxlength: 40 }) as HTMLInputElement;
  const greeting = h('input', { class: 'sp-field', placeholder: '申请附言（可选），例如：我是今天坐你旁边的', maxlength: 60 }) as HTMLInputElement;
  let mode: 'direct' | 'request' = 'direct';
  const modeSeg = h('div', { class: 'sp-seg', role: 'radiogroup', 'aria-label': '添加方式' });
  const renderSeg = () =>
    modeSeg.replaceChildren(
      ...(
        [
          ['direct', '直接添加（已经认识）'],
          ['request', '发送好友申请'],
        ] as const
      ).map(([v, label]) =>
        h('button', { class: `sp-seg-btn${mode === v ? ' sp-on' : ''}`, role: 'radio', 'aria-checked': String(mode === v), onclick: () => ((mode = v), renderSeg(), greeting.classList.toggle('sp-hidden', mode !== 'request')) }, label),
      ),
    );
  renderSeg();
  greeting.classList.add('sp-hidden');

  const aiBtn = h('button', { class: 'sp-mini-btn', title: '根据已填的名字或一句设定，让 AI 补全人物资料（会调用一次模型）' }, 'AI 补全') as HTMLButtonElement;
  aiBtn.addEventListener('click', async () => {
    const seed = [name.value.trim(), summary.value.trim()].filter(Boolean).join('，');
    if (!seed) return phone.toast('先写个名字或一句设定');
    aiBtn.disabled = true;
    aiBtn.textContent = '补全中…';
    const r = await app.completePerson(seed);
    aiBtn.disabled = false;
    aiBtn.textContent = 'AI 补全';
    if (typeof r === 'string') return phone.toast(r);
    if (!name.value.trim()) name.value = r.name;
    summary.value = r.summary || summary.value;
    if (!style.value.trim()) style.value = r.speechStyle;
    phone.toast('已补全，可以再修改');
  });

  const submitNew = async () => {
    if (!name.value.trim()) return phone.toast('请填写姓名');
    const base = { name: name.value, summary: summary.value, ...(style.value.trim() ? { speechStyle: style.value } : {}), ...(remark.value.trim() ? { remark: remark.value } : {}) };
    if (mode === 'direct') {
      const r = await app.createPerson({ ...base, addContact: true });
      phone.toast(r.ok ? '已添加' : r.reason);
      if (r.ok) back();
      return;
    }
    const r = await app.createPerson({ ...base, addContact: false });
    if (!r.ok) return phone.toast(r.reason);
    const q = await app.sendFriendRequest(r.eventId, greeting.value);
    phone.toast(q.ok ? '好友申请已发送' : q.reason);
    if (q.ok) back();
  };

  const el = h(
    'div',
    { class: 'sp-app-screen' },
    h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '创建人物'), h('div', { class: 'sp-nav-right' })),
    h(
      'div',
      { class: 'sp-app-body sp-form' },
      h('div', { class: 'sp-cells sp-grouped sp-flush' }, cellRow('import', '从角色卡和世界书导入', () => pane.push(importView)), cellRow('sparkle', '生成新人物', () => pane.push(generateView))),
      h('div', { class: 'sp-section-title sp-row-between' }, h('span', null, '手动创建'), aiBtn),
      name,
      summary,
      style,
      remark,
      h('div', { class: 'sp-section-title' }, '添加方式'),
      modeSeg,
      greeting,
      h('p', { class: 'sp-hint' }, '可以只写名字或一句设定，点“AI 补全”生成资料后再改。不清楚的关系和经历留空，插件不会自动编成既定事实。'),
      h('button', { class: 'sp-btn-primary', onclick: () => void submitNew() }, '创建'),
    ),
  );
  return { el };
}

/** 新的朋友：别人发来的申请可以接受或忽略；自己发出的显示状态 */
function friendRequestsView(phone: Phone): View {
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-form' });
  const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav' }, phone.backButton(phone.creating), h('div', { class: 'sp-nav-title' }, '新的朋友'), h('div', { class: 'sp-nav-right' })), body);
  const render = () => {
    const s = app.state;
    if (!s) return;
    const list = friendRequests(s, app.chat());
    body.replaceChildren(
      list.length
        ? h(
            'ul',
            { class: 'sp-list sp-rounded sp-mt' },
            list.map(r => {
              const other = r.from === 'user' ? r.to : r.from;
              const p = s.people[other];
              const status =
                r.status === 'accepted'
                  ? h('span', { class: 'sp-req-done' }, '已添加')
                  : r.status === 'declined'
                    ? h('span', { class: 'sp-req-done' }, r.from === 'user' ? '未通过' : '已忽略')
                    : r.from === 'user'
                      ? h('span', { class: 'sp-req-done' }, '等待验证')
                      : h(
                          'span',
                          { class: 'sp-req-actions' },
                          h('button', { class: 'sp-mini-btn', onclick: async () => (phone.toast((await app.respondFriendRequest(r.eventId, false)).ok ? '已忽略' : '操作失败'), render()) }, '忽略'),
                          h('button', { class: 'sp-mini-btn sp-solid', onclick: async () => (phone.toast((await app.respondFriendRequest(r.eventId, true)).ok ? '已添加为联系人' : '操作失败'), render()) }, '接受'),
                        );
              return h(
                'li',
                null,
                h(
                  'div',
                  { class: 'sp-row' },
                  h('button', { class: 'sp-avbtn', 'aria-label': '查看资料', onclick: () => phone.creating.push(personView(other)) }, pav(s, other, 44)),
                  h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-name' }, p?.name ?? '未知'), h('div', { class: 'sp-row-sub' }, r.greeting || (r.from === 'user' ? '你发出的申请' : '请求添加你为好友'))),
                  status,
                ),
              );
            }),
          )
        : h('div', { class: 'sp-empty' }, '暂时没有好友申请'),
    );
  };
  render();
  return { el, update: render };
}

// ---------- 资料卡 ----------

/** 头像按钮：点开选择上传 / 更换 / 移除 */
function avatarEditor(phone: Phone, current: () => HTMLElement, currentId: () => string | null | undefined, set: (id: string | null) => Promise<unknown>): HTMLElement {
  const box = h('button', { class: 'sp-prof-av', 'aria-label': '更换头像', title: '从素材库选头像，或上传新的' });
  const render = () => box.replaceChildren(current(), h('span', { class: 'sp-prof-cam' }, icon('camera', 14)));
  box.addEventListener('click', async () => {
    const id = await chooseImage(phone, 'avatar', '选择头像', currentId());
    if (id === null) return;
    await set(id || null);
    render();
  });
  render();
  return box;
}

/** {{user}} 记下的“不像 TA”：以后生成时都会带上；可以补充和删除 */
function dontsBlock(phone: Phone, personId: string, rerender: () => void): HTMLElement {
  const app = phone.app;
  const p = app.state?.people[personId];
  const list = p?.donts ?? [];
  return h(
    'div',
    null,
    h('div', { class: 'sp-section-title sp-pad' }, `注意事项（${list.length}）`),
    h(
      'ul',
      { class: 'sp-list sp-rounded' },
      ...list.map(t => h('li', null, h('div', { class: 'sp-row sp-row-compact' }, h('div', { class: 'sp-row-main sp-wrap' }, t), h('button', { class: 'sp-mini-btn', onclick: async () => (await app.removeDont(personId, t), rerender()) }, '删除')))),
      h('li', null, h('button', { class: 'sp-row sp-row-compact sp-set-add', onclick: async () => { const v = await sheet(phone, '加一条注意事项', [{ label: '例如：TA 不会撒娇 / TA 说话不带语气词 / TA 不知道我在学画画', multiline: true }], '记下'); if (!v) return; const r = await app.addDont(personId, v[0] ?? ''); if (!r.ok) phone.toast(r.reason); rerender(); } }, h('span', { class: 'sp-row-main' }, '＋ 加一条'))),
    ),
    h('p', { class: 'sp-hint sp-pad' }, '聊天里长按 TA 的消息选“不像 TA”也会记到这里。所有 App 生成 TA 的内容时都会遵守。'),
  );
}

/** 人设变化记录：随剧情的自动变化和手动修改，可以单独撤销 */
function historyBlock(phone: Phone, personId: string, rerender: () => void): HTMLElement | null {
  const app = phone.app;
  const s = app.state;
  if (!s) return null;
  const list = personaHistory(s as Archive, app.chat(), personId);
  if (!list.length) return null;
  const diff = (a: string, b: string) => (a === b ? null : h('div', { class: 'sp-hist-diff' }, h('del', null, a || '（空）'), h('span', null, '→'), h('ins', null, b || '（空）')));
  return h(
    'div',
    null,
    h('div', { class: 'sp-section-title sp-pad' }, `人设变化记录（${list.length}）`),
    h(
      'ul',
      { class: 'sp-list sp-rounded sp-hist' },
      list.map(c =>
        h(
          'li',
          null,
          h(
            'div',
            { class: 'sp-hist-item' },
            h('div', { class: 'sp-hist-head' }, h('span', { class: 'sp-prof-tag' }, c.origin === 'user' ? '手动修改' : '随剧情变化'), h('span', { class: 'sp-hist-basis' }, c.basis), h('button', { class: 'sp-mini-btn', onclick: async () => { if (!confirm('撤销这次人设变化？会恢复到变化之前的人设。')) return; const r = await app.revoke(c.eventId, true); phone.toast(r.ok ? '已撤销' : (r.reason ?? '撤销失败')); rerender(); } }, '撤销')),
            diff(c.before.summary, c.after.summary),
            diff(c.before.speechStyle, c.after.speechStyle),
          ),
        ),
      ),
    ),
    h('p', { class: 'sp-hint sp-pad' }, '随剧情的变化跟着楼层走：重新生成或回退到变化之前，人设会自动恢复。'),
  );
}

const SOURCE_LABEL: Record<Person['source'], string> = { manual: '手动创建', worldbook: '世界书', character: '角色卡', story: '剧情中出现', generated: '模型生成' };

/** 删除人物：只删联系人，或连资料一起删 */
async function removePerson(phone: Phone, personId: string, mode: 'contact' | 'all', after?: () => void): Promise<void> {
  const s = phone.app.state;
  const name = s ? displayName(s, personId) : '这个人';
  const msg =
    mode === 'contact'
      ? `从通讯录删除「${name}」？\n会话也会从列表里移除，资料保留在“其他人物”里，之后可以重新添加。`
      : `彻底删除「${name}」？\n资料、联系人和会话都会移除，之后的手机更新里也不会再出现这个人（已经写进正文的剧情不受影响）。\n适合删掉读取错误的人物。`;
  if (!confirm(msg)) return;
  const r = await phone.app.deletePerson(personId, mode);
  phone.toast(r.ok ? '已删除' : r.reason);
  if (r.ok) after?.();
}

export function personView(personId: string) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-profile' });
    const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav sp-nav-plain' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }), h('div', { class: 'sp-nav-right' })), body);
    const render = () => {
      const s = app.state;
      const p = s?.people[personId];
      if (!s || !p) return body.replaceChildren(h('div', { class: 'sp-empty' }, '人物不存在'));
      const c = s.contacts[personId];
      const nameIn = h('input', { class: 'sp-inline-field', value: p.name, maxlength: 40, 'aria-label': '名字' }) as HTMLInputElement;
      const remark = h('input', { class: 'sp-inline-field', value: c?.remark ?? '', placeholder: '未设置', maxlength: 40, 'aria-label': '备注名' }) as HTMLInputElement;
      const sign = h('input', { class: 'sp-inline-field', value: p.signature ?? '', placeholder: '未设置', maxlength: 60, 'aria-label': '个性签名' }) as HTMLInputElement;
      const bday = h('input', { class: 'sp-inline-field', value: p.birthday ?? '', placeholder: '月-日，例如 03-21', maxlength: 5, 'aria-label': '生日' }) as HTMLInputElement;
      const summary = h('textarea', { class: 'sp-field', rows: 3, value: p.summary, placeholder: '身份、性格、和你的关系（只写确定的）' }) as HTMLTextAreaElement;
      const style = h('textarea', { class: 'sp-field', rows: 2, value: p.speechStyle ?? '', placeholder: '说话习惯（可选）' }) as HTMLTextAreaElement;
      const save = async () => {
        if (bday.value.trim() && !/^\d{2}-\d{2}$/.test(bday.value.trim())) return phone.toast('生日格式：月-日，例如 03-21');
        const r = await app.updatePerson(personId, { name: nameIn.value, remark: remark.value, signature: sign.value, summary: summary.value, speechStyle: style.value, birthday: bday.value });
        phone.toast(r.ok ? '已保存' : r.reason);
        render();
      };
      const inline = (label: string, input: HTMLElement) => h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, label), input);
      const pending = c ? undefined : friendRequests(s, app.chat()).find(r => r.status === 'pending' && (r.to === personId || r.from === personId));
      body.replaceChildren(
        ...nn(
          h(
            'div',
            { class: 'sp-prof-head' },
            avatarEditor(
              phone,
              () => pav(app.state ?? s, personId, 72),
              () => app.state?.people[personId]?.avatar,
              id => app.updatePerson(personId, { avatar: id }),
            ),
            h(
              'div',
              { class: 'sp-prof-text' },
              h('div', { class: 'sp-prof-name' }, displayName(s, personId)),
              c?.remark ? h('div', { class: 'sp-prof-sub' }, `名字：${p.name}`) : null,
              h('div', { class: 'sp-prof-sub' }, p.signature || '这个人很懒，什么都没写'),
              h('span', { class: 'sp-prof-tag' }, SOURCE_LABEL[p.source] ?? ''),
            ),
          ),
          c
            ? h(
                'div',
                { class: 'sp-prof-actions' },
                h('button', { class: 'sp-prof-act', onclick: () => phone.openDetail(pane, chatView(personId)) }, icon('chat', 20), '发消息'),
                h('button', { class: 'sp-prof-act', onclick: async () => phone.toast((await app.pat({ dm: personId }, personId)).ok ? `你拍了拍「${displayName(s, personId)}」` : '对方不是可聊天的联系人') }, icon('hand', 20), '拍一拍'),
                h('button', { class: 'sp-prof-act', onclick: () => pane.push(transferView(personId)) }, icon('wallet', 20), '转账'),
              )
            : null,
          h('div', { class: 'sp-section-title sp-pad' }, '资料'),
          h('div', { class: 'sp-cells sp-grouped' }, inline('名字', nameIn), c ? inline('备注', remark) : null, inline('签名', sign), inline('生日', bday)),
          h('div', { class: 'sp-section-title sp-pad' }, '人设（会提供给模型）'),
          h('div', { class: 'sp-pad' }, summary, style),
          h('div', { class: 'sp-pad' }, h('button', { class: 'sp-btn-primary', onclick: () => void save() }, '保存资料')),
          dontsBlock(phone, personId, render),
          historyBlock(phone, personId, render),
          h(
            'div',
            { class: 'sp-cells sp-grouped sp-mt' },
            c ? h('button', { class: 'sp-cell sp-cell-row sp-danger', onclick: () => void removePerson(phone, personId, 'contact', back) }, h('span', { class: 'sp-cell-text' }, '删除联系人（保留资料）')) : null,
            h('button', { class: 'sp-cell sp-cell-row sp-danger', onclick: () => void removePerson(phone, personId, 'all', back) }, h('span', { class: 'sp-cell-text' }, '删除这个人物（连资料一起）')),
          ),
          c
            ? h(
                'div',
                { class: 'sp-cells sp-grouped sp-mt' },
                h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '置顶聊天'), switchEl(c.pinned, v => void app.updatePerson(personId, { pinned: v }))),
                h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '消息免打扰'), switchEl(c.muted, v => void app.updatePerson(personId, { muted: v }))),
                h('button', { class: 'sp-cell sp-cell-row sp-danger', onclick: async () => (await app.setBlocked(personId, !c.blocked), render()) }, h('span', { class: 'sp-cell-text' }, c.blocked ? '解除拉黑' : '拉黑（只在本 App）')),
              )
            : p.status
              ? h(
                  'div',
                  { class: 'sp-cells sp-grouped sp-mt' },
                  h('div', { class: 'sp-cell sp-cell-row' }, h('span', { class: 'sp-cell-text' }, p.status === 'dead' ? '这个人已经不在了，不会出现在通讯录里' : '这个人现在联系不上（失踪 / 下落不明）')),
                  h('button', { class: 'sp-cell sp-cell-row', onclick: async () => (await app.updatePerson(personId, { status: null }), render()) }, h('span', { class: 'sp-cell-text sp-accent' }, p.status === 'dead' ? '设定有误：其实还在世' : '已经找到 / 恢复联系')),
                )
            : pending
              ? h('p', { class: 'sp-hint sp-center sp-mt' }, pending.from === 'user' ? '好友申请已发送，等待对方验证' : '对方向你发了好友申请，可以在“新的朋友”里处理')
              : h(
                  'div',
                  { class: 'sp-cells sp-grouped sp-mt' },
                  h('button', { class: 'sp-cell sp-cell-row', onclick: async () => (phone.toast((await app.addContact(personId)).ok ? '已添加为联系人' : '添加失败'), render()) }, h('span', { class: 'sp-cell-text sp-accent' }, '直接加为联系人（已经认识）')),
                  h(
                    'button',
                    {
                      class: 'sp-cell sp-cell-row',
                      onclick: async () => {
                        const v = await sheet(phone, '发送好友申请', [{ label: '申请附言（可以留空）', placeholder: '例如：我是今天坐你旁边的' }], '发送');
                        if (!v) return;
                        phone.toast((await app.sendFriendRequest(personId, v[0] ?? '')).ok ? '好友申请已发送' : '发送失败');
                        render();
                      },
                    },
                    h('span', { class: 'sp-cell-text sp-accent' }, '发送好友申请'),
                  ),
                ),
        ),
      );
    };
    render();
    // 资料页的输入框不随后台更新重绘，避免冲掉正在编辑的内容
    return { el, personId };
  };
}

/** 我的资料：头像、昵称、签名、朋友圈封面（存在这个聊天里） */
function meView(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-profile' });
  const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav sp-nav-plain' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '个人资料'), h('div', { class: 'sp-nav-right' })), body);
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const me = s.me ?? {};
    const nick = h('input', { class: 'sp-inline-field', value: me.nickname ?? '', placeholder: host.names().user, maxlength: 40, 'aria-label': '昵称' }) as HTMLInputElement;
    const sign = h('input', { class: 'sp-inline-field', value: me.signature ?? '', placeholder: '未设置', maxlength: 60, 'aria-label': '个性签名' }) as HTMLInputElement;
    const bday = h('input', { class: 'sp-inline-field', value: me.birthday ?? '', placeholder: '月-日，例如 03-21', maxlength: 5, 'aria-label': '生日' }) as HTMLInputElement;
    const cover = h('span', { class: 'sp-thumb sp-thumb-wide' });
    void imageUrl(me.cover).then(u => u && (cover.style.backgroundImage = `url("${u}")`));
    body.replaceChildren(
      h(
        'div',
        { class: 'sp-prof-head' },
        avatarEditor(
          phone,
          () => pav(app.state ?? s, 'user', 72),
          () => app.state?.me?.avatar,
          id => app.setMe({ avatar: id ?? undefined }),
        ),
        h('div', { class: 'sp-prof-text' }, h('div', { class: 'sp-prof-name' }, me.nickname || host.names().user), h('div', { class: 'sp-prof-sub' }, me.signature || '还没有签名')),
      ),
      h('div', { class: 'sp-cells sp-grouped' }, h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '昵称'), nick), h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '签名'), sign), h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '生日'), bday)),
      h(
        'div',
        { class: 'sp-cells sp-grouped' },
        h(
          'button',
          {
            class: 'sp-cell sp-cell-row',
            onclick: async () => {
              const id = await chooseImage(phone, 'cover', '朋友圈封面', me.cover);
              if (id === null) return;
              await app.setMe({ cover: id || undefined });
              render();
            },
          },
          h('span', { class: 'sp-cell-text' }, '朋友圈封面'),
          me.cover ? cover : h('span', { class: 'sp-cell-val' }, '未设置'),
          h('span', { class: 'sp-chev' }, icon('chevron', 15)),
        ),
        me.cover ? h('button', { class: 'sp-cell sp-cell-row sp-danger', onclick: async () => (await app.setMe({ cover: undefined }), render()) }, h('span', { class: 'sp-cell-text' }, '移除封面')) : null,
      ),
      h('div', { class: 'sp-pad' }, h('button', { class: 'sp-btn-primary', onclick: async () => (phone.toast((/^\d{2}-\d{2}$/.test(bday.value.trim()) || !bday.value.trim()) && (await app.setMe({ nickname: nick.value, signature: sign.value, birthday: bday.value.trim() })).ok ? '已保存' : '保存失败'), render()) }, '保存')),
      h('p', { class: 'sp-hint sp-pad' }, '头像和封面图片只保存在这台设备的浏览器里，不会发给模型。昵称为空时使用酒馆里的用户名。'),
    );
  };
  render();
  return { el };
}

export const meViewFactory = meView;


// ---------- 锁屏 ----------

export function lockView(phone: Phone, unlock: () => void): HTMLElement {
  const app = phone.app;
  const s = app.state;
  const items = s
    ? convList(s, app.chat())
        .filter(c => c.unread && !(c.person && s.contacts[c.person.id]?.muted))
        .slice(0, 4)
    : [];
  const openConv = (key: string, isGroup: boolean) => {
    unlock();
    openConversation(phone, key, isGroup);
  };
  // 上滑解锁：锁屏跟着手指走，松手时上滑够多就解锁，不够就弹回。
  // 指针被锁屏“抓住”，手指滑出手机范围再松开也算数。
  let startY: number | null = null;
  let pid = -1;
  const layer = () => el.closest<HTMLElement>('.sp-lock');
  const dy = (e: PointerEvent) => (e.clientY - (startY ?? e.clientY)) / phone.scale();
  const el = h(
    'div',
    {
      class: 'sp-lock-inner',
      onpointerdown: (e: PointerEvent) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
        startY = e.clientY;
        pid = e.pointerId;
        el.setPointerCapture(e.pointerId);
        layer()?.classList.add('sp-lock-drag');
      },
      onpointermove: (e: PointerEvent) => {
        if (startY === null || e.pointerId !== pid) return;
        const d = Math.min(0, dy(e));
        const l = layer();
        if (l) l.style.transform = `translateY(${d}px)`;
      },
      onpointerup: (e: PointerEvent) => {
        if (startY === null || e.pointerId !== pid) return;
        const d = dy(e);
        startY = null;
        const l = layer();
        l?.classList.remove('sp-lock-drag');
        if (d < -50) {
          if (l) l.style.transform = 'translateY(-100%)';
          unlock();
        } else if (l) l.style.transform = '';
      },
      onpointercancel: () => {
        startY = null;
        const l = layer();
        l?.classList.remove('sp-lock-drag');
        if (l) l.style.transform = '';
      },
    },
    ...lockClock(phone),
    h(
      'div',
      { class: 'sp-lock-notes' },
      ...todayNotes(phone, unlock),
      items.map(c =>
        h(
          'button',
          { class: 'sp-lock-note', onclick: () => openConv(c.key, !!c.group) },
          h('span', { class: 'sp-banner-app' }, '消息'),
          h('b', null, c.title),
          h('span', { class: 'sp-banner-text' }, c.unread > 1 ? `${c.unread} 条新消息` : (c.last?.text ?? '')),
        ),
      ),
    ),
    h('button', { class: 'sp-lock-hint', onclick: () => unlock() }, '点按或上滑解锁'),
  );
  return el;
}

/** 锁屏上的日期、时间、农历、天气 */
function lockClock(phone: Phone): HTMLElement[] {
  const s = phone.app.state;
  const now = s ? storyNow(s as Archive, phone.app.chat()) : { minutes: realMinutes(), source: 'real' as const };
  const p = parts(now.minutes);
  const l = lunarOf(now.minutes);
  const w = s && now.source !== 'real' ? weatherOn(now.place ?? '', now.minutes, now.weather) : null;
  const out: (HTMLElement | null)[] = [
    h('div', { class: 'sp-lock-date' }, now.label || `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}`, l && !now.label ? h('span', { class: 'sp-lock-lunar' }, `${l.month}${l.day}`) : null),
    h('div', { class: 'sp-lock-time' }, timeStr(p)),
    w ? h('div', { class: 'sp-lock-weather' }, icon(weatherGlyph(String(w.cond)), 16), `${now.place ? `${now.place} ` : ''}${w.cond} ${w.lo}°~${w.hi}°`) : null,
  ];
  return out.filter((x): x is HTMLElement => !!x);
}

/** 锁屏通知：今天的节日、生日和约定 */
function todayNotes(phone: Phone, unlock: () => void): HTMLElement[] {
  const s = phone.app.state;
  if (!s) return [];
  const now = storyNow(s as Archive, phone.app.chat());
  if (now.source === 'real') return [];
  return upcoming(s as Archive, phone.app.chat(), now.minutes, 1, { real: phone.settings.festivals })
    .slice(0, 3)
    .map(u =>
      h(
        'button',
        { class: 'sp-lock-note', onclick: () => (unlock(), phone.openApp('calendar', appRoot('calendar')!)) },
        h('span', { class: 'sp-banner-app' }, '日历'),
        h('b', null, u.item.title),
        h('span', { class: 'sp-banner-text' }, `${u.inDays === 0 ? '今天' : '明天'}${u.item.time ? ` ${u.item.time}` : ''}${u.item.note ? ` · ${u.item.note}` : ''}`),
      ),
    );
}

/** 从通知、锁屏打开某个会话：宽屏时先进消息 App 再在右栏打开。 */
export function openConversation(phone: Phone, key: string, isGroup = false): void {
  const pane = phone.openApp('messages', messagesApp('chats'));
  pane.popToRoot();
  phone.openDetail(pane, isGroup ? groupChatView(key) : chatView(key));
}

export function openMoments(phone: Phone): void {
  const pane = phone.openApp('messages', messagesApp('chats'));
  pane.popToRoot();
  pane.push(momentsView);
}

// ---------- 自定义 App：名字、图标、颜色、隐藏 ----------

const PICK_GLYPHS: Glyph[] = ['chat', 'square', 'bag', 'gear', 'wallet', 'calendar', 'weather', 'book', 'photo', 'star', 'note', 'search', 'heart', 'heart2', 'moments', 'person', 'me', 'mail', 'bell', 'home', 'globe', 'gift', 'cart', 'box', 'camera', 'clock', 'cake', 'sparkle', 'sun', 'cloud', 'rain', 'snow', 'fire', 'smile', 'location', 'link', 'palette', 'grid', 'hash', 'mic'];

export function appEditView(id: string) {
  return (phone: Phone): View => {
    const a = APPS.find(x => x.id === id)!;
    const home = phone.settings.home;
    const cur = (): AppCustom => (home.custom[id] ??= {});
    const save = () => {
      const c = home.custom[id];
      if (c) for (const k of Object.keys(c) as (keyof AppCustom)[]) if (!c[k]) delete c[k];
      if (c && !Object.keys(c).length) delete home.custom[id];
      saveSettings();
      phone.app.emit();
      draw();
    };
    const body = h('div', { class: 'sp-app-body sp-form sp-appedit' });
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '编辑 App'), body);
    const colorInput = (label: string, key: 'c1' | 'c2' | 'fg', fallback: string) => {
      const inp = h('input', { type: 'color', value: cur()[key] || fallback }) as HTMLInputElement;
      inp.addEventListener('change', () => ((cur()[key] = inp.value), save()));
      return h('label', { class: 'sp-appedit-color' }, inp, h('span', null, label));
    };
    const draw = () => {
      const c = home.custom[id] ?? {};
      const name = h('input', { class: 'sp-field', value: c.name ?? '', placeholder: a.name, maxlength: 8 }) as HTMLInputElement;
      name.addEventListener('change', () => ((cur().name = name.value.trim()), save()));
      body.replaceChildren(
        ...nn(h('div', { class: 'sp-appedit-prev' }, appIconEl(a, 34), h('span', null, c.name || a.name)),
        h('label', { class: 'sp-label' }, '名字（最多 8 个字）', name),
        h('div', { class: 'sp-label' }, '图标'),
        h(
          'div',
          { class: 'sp-appedit-glyphs' },
          PICK_GLYPHS.map(g => h('button', { class: `sp-appedit-glyph${(c.glyph || a.glyph) === g ? ' sp-on' : ''}`, 'aria-label': g, onclick: () => ((cur().glyph = g === a.glyph ? '' : g), save()) }, icon(g, 20))),
        ),
        h(
          'div',
          { class: 'sp-api-row' },
          h(
            'button',
            {
              class: 'sp-btn-small',
              onclick: async () => {
                const img = await chooseImage(phone, 'icon', 'App 图标', c.image ?? null);
                if (img === null) return;
                cur().image = img;
                save();
              },
            },
            c.image ? '换一张图片' : '用图片做图标',
          ),
          c.image ? h('button', { class: 'sp-btn-small', onclick: () => ((cur().image = ''), save()) }, '不用图片') : null,
        ),
        h('div', { class: 'sp-label' }, '颜色（设置后不再跟随主题）'),
        h('div', { class: 'sp-appedit-colors' }, colorInput('底色', 'c1', a.colors[0]), colorInput('渐变', 'c2', a.colors[1]), colorInput('图标', 'fg', '#ffffff')),
        c.c1 || c.c2 || c.fg ? h('button', { class: 'sp-btn-small', onclick: () => ((cur().c1 = ''), (cur().c2 = ''), (cur().fg = ''), save()) }, '颜色跟随主题') : null,
        h('button', { class: 'sp-btn-plain', onclick: () => (delete home.custom[id], save()) }, '恢复默认名字、图标和颜色'),
        h(
          'button',
          {
            class: 'sp-cell sp-danger',
            onclick: () => {
              if (!confirm(`在主屏幕上隐藏「${c.name || a.name}」？可以在 设置 → App 与锁屏 里重新显示。`)) return;
              home.hidden = [...new Set([...home.hidden, id])];
              save();
              phone.backFn(phone.activePane)();
            },
          },
          '在主屏幕隐藏',
        )),
      );
    };
    draw();
    return { el };
  };
}
