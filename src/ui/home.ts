/** 主屏幕：图标格子、Dock、文件夹、小组件、编辑（拖动排序、建文件夹） */
import { convList, displayName, totalUnread } from '../core/views.ts';
import { countdownBig, countdowns, countdownSay, countdownSub, recentChats } from '../core/home-widgets.ts';
import { h, icon } from './dom.ts';
import { WIDE, type Phone, type View } from './phone.ts';
import type { Archive } from '../core/types.ts';
import { saveSettings } from '../host/st.ts';
import { parts, realMinutes, storyNow, timeStr, WEEKDAYS } from '../core/clock.ts';
import { lunarOf, upcoming } from '../core/calendar.ts';
import { weatherGlyph, weatherHere } from '../core/weather.ts';
import { chatSettingsView, settingsPage, settingsView } from './settings-view.ts';
import { nn, sheet } from './social-views.ts';
import { squareState } from '../core/square.ts';
import { mailState } from '../core/mail.ts';
import { listBooks } from './books.ts';
import { onMusic, player } from './music-store.ts';
import { guideNext, guideProgress, guideSteps, guideTip, type GuideStep } from '../core/onboarding.ts';
import { APPS, appEditView, appIconEl, appName, appRoot, appSuggestion, homeLayout, importView, isFolder, openConversation, refreshAppSuggestions, renameApp, type AppDef, type FolderDef } from './apps.ts';
import { popMenu, type MenuItem } from './menu.ts';
import { askText } from './confirm.ts';

/** 第一次打开时的默认排法：常用的在 Dock 和第一屏，娱乐和工具收进文件夹 */
function ensureDefaultHome(phone: Phone): void {
  const home = phone.settings.home;
  if (home.grid.length || home.dock.length || home.folders || phone.settings.homeDefaulted) return;
  home.dock = ['messages', 'phone', 'square', 'photos', 'settings'];
  home.folders = { f_fun: { name: '娱乐', apps: ['games', 'music', 'reader'] }, f_tools: { name: '工具', apps: ['notes', 'favorites', 'search'] } };
  home.grid = ['calendar', 'weather', 'wallet', 'shop', 'mail', 'dating', 'f_fun', 'f_tools'];
  phone.settings.homeDefaulted = true;
  saveSettings();
}

export function homeView(phone: Phone): View {
  ensureDefaultHome(phone);
  void refreshAppSuggestions();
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
      { class: `sp-app${a.root ? '' : ' sp-app-soon'}`, dataset: { app: a.id }, onclick: () => clickApp(a), oncontextmenu: (e: Event) => (e.preventDefault(), editing ? undefined : appMenu(a, e.currentTarget as HTMLElement)), 'aria-label': a.root ? appName(a) : `${appName(a)}（建设中）` },
      iconEl,
      dock ? null : h('span', { class: 'sp-app-name' }, appName(a)),
    );
  };
  const BADGED = ['messages', 'square', 'mail', 'phone', 'dating'];
  const folderIcon = (f: FolderDef) => {
    const ids = f.apps.map(a => a.id).filter(id => BADGED.includes(id));
    const badge = h('span', { class: 'sp-app-badge sp-hidden' });
    if (ids.length) {
      badge.dataset.for = ids.join(',');
      badges.push(badge);
    }
    const mini = h('span', { class: 'sp-app-icon sp-folder-icon' }, ...f.apps.slice(0, 9).map(a => appIconEl(a, 9)), badge);
    return h(
      'button',
      { class: 'sp-app sp-folder', dataset: { app: f.id }, onclick: () => clickFolder(f), oncontextmenu: (e: Event) => (e.preventDefault(), setEditing(true)), 'aria-label': `文件夹：${f.name}` },
      mini,
      h('span', { class: 'sp-app-name' }, f.name),
    );
  };
  const notice = h('div', { class: 'sp-home-notice' });
  // 新手引导：三件事做完（或点“不再显示”）就不再出现
  const guide = h('div', { class: 'sp-guide sp-hidden' });
  const renderGuide = () => {
    const s = phone.app.state;
    const set = phone.settings;
    if (!s || set.guideDone) return guide.classList.add('sp-hidden');
    const steps = guideSteps({
      playStyle: !!set.playStyle,
      contacts: Object.values(s.contacts).map(c => ({ id: c.personId, name: displayName(s, c.personId), blocked: c.blocked, addedSeq: c.addedSeq })),
      storyTime: storyNow(s, phone.app.chat()).source !== 'real',
      sentFirst: s.events.some(e => e.actor === 'user' && (e.type === 'dm.send' || e.type === 'group.send')),
      replyChosen: !!set.guideReply,
    });
    const go = (x: GuideStep) => {
      if (x.id === 'style') return phone.openDetail(phone.openApp('settings', settingsView), settingsPage('story'));
      if (x.id === 'people') return phone.openApp('messages', appRoot('messages')!).push(importView);
      if (x.id === 'time') return phone.openDetail(phone.openApp('settings', settingsView), settingsPage('time'));
      if (x.id === 'first') return x.personId ? openConversation(phone, x.personId) : phone.openApp('messages', appRoot('messages')!);
      set.guideReply = true;
      saveSettings();
      phone.openApp('messages', appRoot('messages')!).push(chatSettingsView);
    };
    if (!guideNext(steps)) {
      set.guideDone = true;
      saveSettings();
      return guide.classList.add('sp-hidden');
    }
    const next = guideNext(steps);
    guide.classList.remove('sp-hidden');
    guide.replaceChildren(
      h(
        'div',
        { class: 'sp-guide-top' },
        h('b', null, '开始使用'),
        h('span', { class: 'sp-guide-count' }, guideProgress(steps)),
        h('button', { class: 'sp-guide-x', onclick: () => phone.openDetail(phone.openApp('settings', settingsView), settingsPage('help')) }, '使用说明'),
        h('button', { class: 'sp-guide-x', onclick: () => ((set.guideDone = true), saveSettings(), renderGuide()) }, '不再显示'),
      ),
      ...steps.map((x, i) =>
        h(
          'button',
          { class: `sp-guide-step${x.done ? ' sp-done' : ''}${x === next ? ' sp-next' : ''}`, dataset: { step: x.id }, onclick: () => go(x) },
          h('span', { class: 'sp-guide-n' }, x.done ? icon('check', 12) : String(i + 1)),
          h('span', null, h('b', null, x.label), h('small', null, x.hint)),
        ),
      ),
      h('p', { class: 'sp-guide-tip' }, guideTip(steps)),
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
    grid.replaceChildren(...lay.grid.map(a => (isFolder(a) ? folderIcon(a) : appIcon(a, false))));
    dock.replaceChildren(...lay.dock.map(a => appIcon(a, true)));
  };
  // ---------- 编辑主屏幕：长按图标进入，拖动排序，点图标改名字 / 图标 / 颜色 ----------
  /** 编辑时新建文件夹：选几个主屏上的 App 放进去 */
  const newFolder = () => {
    const lay = homeLayout(phone.settings.datingApp);
    const apps = lay.grid.filter((x): x is AppDef => !isFolder(x));
    if (apps.length < 1) return phone.toast('主屏上没有可以放进去的 App');
    const picked = new Set<string>();
    const name = h('input', { class: 'sp-field', placeholder: '文件夹名字', value: '文件夹' }) as HTMLInputElement;
    const chips = h('div', { class: 'sp-folder-pickgrid' });
    const draw = () => chips.replaceChildren(...apps.map(a => h('button', { class: `sp-folder-pickone${picked.has(a.id) ? ' sp-on' : ''}`, onclick: () => (picked.has(a.id) ? picked.delete(a.id) : picked.add(a.id), draw()) }, appIconEl(a, 22), h('small', null, appName(a)))));
    draw();
    const mask = h(
      'div',
      { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && mask.remove() },
      h(
        'div',
        { class: 'sp-sheet' },
        h('div', { class: 'sp-sheet-title' }, '新建文件夹'),
        name,
        chips,
        h(
          'div',
          { class: 'sp-sheet-btns' },
          h('button', { class: 'sp-btn-plain', onclick: () => mask.remove() }, '取消'),
          h('button', { class: 'sp-btn-primary', onclick: () => {
            if (!picked.size) return phone.toast('至少选一个');
            const home = phone.settings.home;
            const fid = `f_${Date.now().toString(36)}`;
            home.folders = { ...(home.folders ?? {}), [fid]: { name: name.value.trim().slice(0, 16) || '文件夹', apps: [...picked] } };
            const order = lay.grid.map(x => x.id);
            const at = Math.min(...[...picked].map(id => order.indexOf(id)).filter(i => i >= 0));
            home.grid = order.filter(id => !picked.has(id));
            home.grid.splice(Number.isFinite(at) ? at : home.grid.length, 0, fid);
            home.dock = lay.dock.map(x => x.id);
            saveSettings();
            mask.remove();
            renderIcons(true);
            phone.app.emit();
          } }, '建好'),
        ),
      ),
    );
    pane.el.append(mask);
  };
  const doneBtn = h('span', { class: 'sp-home-done-row' }, h('button', { class: 'sp-home-done sp-home-newf', onclick: () => newFolder() }, '＋文件夹'), h('button', { class: 'sp-home-done', onclick: () => setEditing(false) }, '完成'));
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
  let drag: { el: HTMLElement; x: number; y: number; moved: boolean; id: number; ghost?: HTMLElement; ox: number; oy: number; merge?: HTMLElement; mergeAt?: number } | null = null;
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
      // 长按 App 图标：弹出快捷菜单（改名、恢复默认、编辑主屏幕……）；菜单出来后不松手接着拖，就进入编辑直接拖（像 iPhone）。
      // 长按文件夹：直接进入编辑。
      const a = APPS.find(x => x.id === b.dataset.app);
      let fired = false;
      const t = setTimeout(() => {
        fired = true;
        justDragged = true;
        if (a) appMenu(a, b);
        else {
          setEditing(true);
          begin(b, e);
          cleanup();
        }
      }, 450);
      const cleanup = () => (window.removeEventListener('pointerup', cancel), window.removeEventListener('pointermove', move));
      const cancel = () => (fired || clearTimeout(t), cleanup());
      const move = (m: PointerEvent) => {
        if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) <= 8) return;
        if (!fired) return cancel();
        // 菜单已经出来了，手指接着拖：收起菜单，进入编辑开始拖
        pane.el.querySelector('.sp-pop')?.remove();
        setEditing(true);
        begin(b, e);
        cleanup();
        onMove(m);
      };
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
    // 停在另一个图标正中间：合成文件夹 / 放进文件夹（文件夹不能再放进文件夹，Dock 里不放文件夹）
    const draggingFolder = drag.el.classList.contains('sp-folder');
    if (target && target !== drag.el && el.contains(target) && !draggingFolder && target.parentElement === grid) {
      const r = target.getBoundingClientRect();
      const center = Math.abs(e.clientX - (r.left + r.width / 2)) < r.width * 0.22 && Math.abs(e.clientY - (r.top + r.width / 2)) < r.width * 0.3;
      if (center) {
        if (drag.merge !== target) {
          drag.merge?.classList.remove('sp-merge');
          drag.merge = target;
          drag.mergeAt = now;
        } else if (now - (drag.mergeAt ?? now) > 350) target.classList.add('sp-merge');
        return;
      }
    }
    if (drag.merge) {
      drag.merge.classList.remove('sp-merge');
      delete drag.merge;
    }
    if (draggingFolder && zone === dock) return;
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
    const merge = drag.merge?.classList.contains('sp-merge') ? drag.merge : null;
    drag.merge?.classList.remove('sp-merge');
    const dragged = drag.el;
    drag = null;
    if (moved && merge) {
      justDragged = true;
      mergeInto(dragged.dataset.app!, merge.dataset.app!);
      setTimeout(() => (justDragged = false), 0);
    } else if (moved) {
      justDragged = true;
      saveOrder();
      setTimeout(() => (justDragged = false), 0);
    }
  };
  /** 把 App 放到另一个图标上：对方是文件夹就放进去，是 App 就一起建个新文件夹 */
  let mergedAt = 0;
  let openFolder: HTMLElement | null = null;
  const mergeInto = (appId: string, targetId: string) => {
    mergedAt = Date.now();
    const home = phone.settings.home;
    // 先按现在的样子存一下顺序（被拖的图标可能已经挪过位置）
    const ids = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>(':scope > .sp-app')].map(b => b.dataset.app!);
    home.grid = ids(grid);
    home.dock = ids(dock).filter(x => x !== appId);
    home.folders ??= {};
    let fid = targetId;
    if (home.folders[targetId]) home.folders[targetId]!.apps.push(appId);
    else {
      fid = `f_${Date.now().toString(36)}`;
      home.folders[fid] = { name: '文件夹', apps: [targetId, appId] };
      home.grid = home.grid.map(x => (x === targetId ? fid : x));
    }
    home.grid = home.grid.filter(x => x !== appId);
    saveSettings();
    renderIcons(true);
    phone.app.emit();
    const f = homeLayout(phone.settings.datingApp).grid.find(x => x.id === fid);
    if (f && isFolder(f)) clickFolder(f, targetId !== fid);
  };
  /** 打开文件夹：浮层里显示里面的 App；编辑时可以改名、移出 */
  const clickFolder = (f: FolderDef, rename = false) => {
    if (justDragged && !rename) {
      justDragged = false;
      return;
    }
    // 拖进文件夹后松手的那次点击不要再开一个
    if (!rename && Date.now() - mergedAt < 500) return;
    if (openFolder) openFolder.remove();
    const home = phone.settings.home;
    const close = () => {
      if (openFolder === ov) openFolder = null;
      ov.classList.remove('sp-show');
      setTimeout(() => ov.remove(), 200);
    };
    const name = h('input', { class: 'sp-folder-name', value: f.name, readonly: !editing && !rename, 'aria-label': '文件夹名字' }) as HTMLInputElement;
    name.addEventListener('change', () => {
      const v = name.value.trim().slice(0, 16) || '文件夹';
      if (home.folders?.[f.id]) home.folders[f.id]!.name = v;
      saveSettings();
      renderIcons(true);
    });
    const take = (id: string) => {
      const fo = home.folders?.[f.id];
      if (!fo) return;
      fo.apps = fo.apps.filter(x => x !== id);
      const at = home.grid.indexOf(f.id);
      home.grid.splice(at < 0 ? home.grid.length : at + 1, 0, id);
      if (fo.apps.length <= 1) {
        // 只剩一个就把文件夹拆掉
        home.grid = home.grid.map(x => (x === f.id ? (fo.apps[0] ?? '') : x)).filter(Boolean);
        delete home.folders![f.id];
        close();
      } else {
        f.apps = f.apps.filter(a => a.id !== id);
        draw();
      }
      saveSettings();
      renderIcons(true);
      phone.app.emit();
    };
    const box = h('div', { class: 'sp-folder-grid' });
    const draw = () =>
      box.replaceChildren(
        ...f.apps.map(a =>
          h(
            'div',
            { class: 'sp-folder-cell' },
            h('button', { class: 'sp-app', onclick: () => (close(), editing ? pane.push(appEditView(a.id)) : phone.openApp(a.id, appRoot(a.id)!)) }, appIconEl(a), h('span', { class: 'sp-app-name' }, appName(a))),
            editing ? h('button', { class: 'sp-folder-out', onclick: () => take(a.id) }, '移出') : null,
          ),
        ),
      );
    draw();
    const panel = h('div', { class: 'sp-folder-panel' }, name, box, editing ? h('p', { class: 'sp-folder-tip' }, '点“移出”放回主屏幕；拖一个图标停在另一个图标上可以建文件夹。') : null);
    const ov = h('div', { class: 'sp-folder-ov', onclick: (e: Event) => e.target === ov && close() }, panel);
    openFolder = ov;
    phone.overlay(ov);
    requestAnimationFrame(() => ov.classList.add('sp-show'));
    if (rename) setTimeout(() => (name.focus(), name.select()), 50);
  };
  /** 长按 / 右键 App 图标的快捷菜单 */
  const appMenu = (a: AppDef, anchor: HTMLElement) => {
    const show = () => {
      const custom = phone.settings.home.custom[a.id]?.name;
      const sug = appSuggestion(a.id);
      const done = () => (saveSettings(), phone.app.emit(), renderIcons(true));
      const items: MenuItem[] = [];
      if (a.id !== 'settings')
        items.push({
          label: '改名',
          glyph: 'edit',
          run: async () => {
            const n = await askText(`给「${appName(a)}」改名`, { value: appName(a), placeholder: a.name, max: 8, note: '最多 8 个字；空着就恢复默认' });
            if (n === null) return;
            renameApp(phone.settings, a.id, n);
            done();
          },
        });
      if (sug && sug.name !== custom) items.push({ label: `叫「${sug.name}」`, glyph: sug.from === 'lore' ? 'book' : 'globe', run: () => (renameApp(phone.settings, a.id, sug.name), done(), phone.toast(sug.from === 'lore' ? '用了世界书里的名字' : '按世界观改了名字')) });
      if (custom) items.push({ label: `恢复「${a.name}」`, glyph: 'reset', run: () => (renameApp(phone.settings, a.id, ''), done()) });
      items.push({ label: '图标', glyph: 'palette', run: () => pane.push(appEditView(a.id)) });
      items.push({ label: '排列', glyph: 'grid', run: () => setEditing(true) });
      popMenu(phone, pane, anchor, items);
    };
    show();
    // 世界书第一次读（异步）：读完有建议了就重新弹一次菜单，补上“叫「…」”
    if (!appSuggestion(a.id))
      void refreshAppSuggestions().then(() => {
        if (appSuggestion(a.id) && pane.el.querySelector('.sp-pop')) show();
      });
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
  // 合上（外屏）：第一页放图标，往左划到第二页是小组件；展开（内屏）：小组件在左边一列，不分页
  const dots = h('div', { class: 'sp-home-dots' });
  const pages = wide ? null : h('div', { class: 'sp-home-pages' }, h('div', { class: 'sp-home-main sp-home-page' }, grid), h('div', { class: 'sp-home-page sp-home-page2' }, widgets));
  const goPage = (i: number) => pages?.scrollTo({ left: i * pages.clientWidth, behavior: 'smooth' });
  const syncDots = () => {
    if (!pages) return;
    const i = Math.round(pages.scrollLeft / Math.max(1, pages.clientWidth));
    dots.replaceChildren(...[0, 1].map(k => h('button', { class: k === i ? 'sp-on' : '', 'aria-label': k ? '小组件页' : '图标页', onclick: () => goPage(k) })));
  };
  pages?.addEventListener('scroll', () => syncDots(), { passive: true });
  // 电脑上用鼠标滚轮横着翻页
  pages?.addEventListener('wheel', e => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) return;
    const onPage2 = pages.scrollLeft > pages.clientWidth / 2;
    const main = pages.querySelector<HTMLElement>('.sp-home-main');
    const atEnd = main ? main.scrollTop + main.clientHeight >= main.scrollHeight - 2 : true;
    if (!onPage2 && e.deltaY > 0 && atEnd && main && main.scrollHeight <= main.clientHeight + 2) (e.preventDefault(), goPage(1));
    else if (onPage2 && e.deltaY < 0) (e.preventDefault(), goPage(0));
  }, { passive: false });
  syncDots();
  const el = h('div', { class: `sp-home${wide ? ' sp-home-wide' : ''}` }, notice, guide, doneBtn, wide ? h('div', { class: 'sp-home-main' }, widgets, grid) : pages, wide ? null : dots, dock);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  let readSig = '';
  let widgetSig = '';
  const renderWidgets = () => {
    const app = phone.app;
    const s = app.state as Archive | null;
    const now = s ? storyNow(s, app.chat()) : { minutes: realMinutes(), source: 'real' as const };
    const p = parts(now.minutes);
    const w = s && now.source !== 'real' ? weatherHere(s, app.chat(), 1, now).days[0]! : null;
    const l = lunarOf(now.minutes);
    const soon = s ? upcoming(s, app.chat(), now.minutes, 7, { real: phone.settings.festivals }).slice(0, 4) : [];
    // 内容没变就不重画（每次存档变化都会走到这里，记录多时能省不少）
    // 最近的消息、倒数日（4b.5）：没有内容时不出现
    const recent = s ? recentChats(convList(s, app.chat()), 3) : [];
    const counts = s && now.source !== 'real' ? countdowns(s, app.chat(), now.minutes, 2) : s ? countdowns(s, app.chat(), realMinutes(), 2) : [];
    const wsig = JSON.stringify([now.minutes, now.label, now.city, w?.cond, w?.hi, soon.map(u => [u.inDays, u.item.title]), recent, counts, player.current?.id, player.audio.paused, player.together, !!s, Math.floor(Date.now() / 20000)]);
    if (wsig === widgetSig) return;
    widgetSig = wsig;
    const clock = h(
      'button',
      { class: 'sp-widget sp-w-clock', onclick: () => phone.openApp('weather', appRoot('weather')!) },
      h('div', { class: 'sp-w-time' }, timeStr(p)),
      h('div', { class: 'sp-w-date' }, now.label || `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}`),
      l && !now.label ? h('div', { class: 'sp-w-sub' }, `农历${l.month}${l.day}`) : null,
      w ? h('div', { class: 'sp-w-weather' }, icon(weatherGlyph(String(w.cond)), 15), `${now.city ? `${now.city} ` : ''}${w.cond} ${w.lo}°~${w.hi}°`) : h('div', { class: 'sp-w-sub' }, now.source === 'real' ? '还不知道剧情时间' : ''),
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
    const first = counts[0];
    const count = first
      ? h(
          'button',
          { class: 'sp-widget sp-w-count', 'aria-label': `倒数日：${counts.map(countdownSay).join('；')}`, onclick: () => phone.openApp('calendar', appRoot('calendar')!) },
          h('div', { class: 'sp-w-title' }, icon('heart2', 14), '倒数日'),
          h('div', { class: 'sp-w-book' }, first.title),
          h('div', { class: `sp-w-big${first.inDays === 0 ? ' sp-today' : ''}` }, countdownBig(first)),
          h('div', { class: 'sp-w-sub' }, countdownSub(first)),
          counts[1] ? h('div', { class: 'sp-w-item' }, h('b', null, countdownBig(counts[1])), h('span', null, counts[1].title)) : null,
        )
      : null;
    const msgs = recent.length
      ? h(
          'button',
          { class: 'sp-widget sp-w-msgs', onclick: () => phone.openApp('messages', appRoot('messages')!) },
          h('div', { class: 'sp-w-title' }, icon('chat', 14), '最近的消息'),
          ...recent.map(r =>
            h(
              'span',
              { class: 'sp-w-msg', role: 'button', 'aria-label': `${r.title}${r.unread ? `，${r.unread} 条未读` : ''}${r.atMe ? '，有人@我' : ''}：${r.text}`, onclick: (e: Event) => (e.stopPropagation(), openConversation(phone, r.key, r.group)) },
              h('b', null, r.title),
              h('span', null, `${r.atMe ? '[有人@我] ' : ''}${r.text}`),
              r.unread ? h('i', null, String(Math.min(99, r.unread))) : null,
            ),
          ),
        )
      : null;
    // 合上时第二页是两列：半宽的小组件是单数时，最后一块占满一行
    const halves = ([clock, song, cal, count] as (HTMLElement | null)[]).filter((x): x is HTMLElement => !!x);
    if (halves.length % 2 === 1) halves.at(-1)!.classList.add('sp-w-span');
    widgets.classList.toggle('sp-has-music', !!song);
    widgets.replaceChildren(...nn(clock, song, cal, count, msgs, read));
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
    const countOf = (id: string) => (id === 'square' ? sqUnseen : id === 'mail' ? mailNew : id === 'phone' ? (s ? app.missedCalls() : 0) : id === 'dating' ? (s?.dating?.matches.filter(m => m.msgs.length > m.read && !m.ended).length ?? 0) : id === 'messages' ? unread : 0);
    for (const b of badges) {
      const n = (b.dataset.for ?? '').split(',').reduce((t, id) => t + countOf(id), 0);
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
