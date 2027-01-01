/**
 * 控制中心（任务 3.8）：从状态栏右边往下拉（电脑上点状态栏右边）；左边仍是通知中心。
 * 飞行模式、深色浅色、展开合上、从正文更新、全部刷新、正在播放。
 * 开关都改的是已有的设置，不另外存东西。
 */
import { ccTiles, level, MIN_BRIGHTNESS, nowPlayingText, type NowPlaying, type TileId } from '../core/control-center.ts';
import { lastOnly } from '../core/pattern-tile.ts';
import { chatTimeLabel, storyNow } from '../core/clock.ts';
import { playModeOf, skipOptions, type SkipKind } from '../core/phone-only.ts';
import { saveSettings } from '../host/st.ts';
import { h, icon } from './dom.ts';
import { onMusic, player } from './music-store.ts';
import type { Phone } from './phone.ts';

type Glyph = Parameters<typeof icon>[0];

const GLYPH: Record<TileId, Glyph> = { airplane: 'plane', dnd: 'moon', silent: 'belloff', dark: 'sun', fold: 'unfold', rotate: 'reset', mode: 'chat', extract: 'import', refresh: 'refresh' };

let openEl: HTMLElement | null = null;
let cleanup: (() => void) | null = null;

export function controlsOpen(): boolean {
  return !!openEl;
}

function nowPlaying(): NowPlaying | null {
  const cur = player.current;
  if (!cur) return null;
  return { title: cur.title, ...(cur.artist ? { artist: cur.artist } : {}), playing: player.playing, canToggle: cur.kind === 'file', canNext: player.queue.length > 1 };
}

export function toggleControls(phone: Phone, opts: { onNotices?: () => void } = {}): void {
  if (openEl) return closeControls();
  const app = phone.app;
  const panel = h('div', { class: 'sp-cc-panel' });
  const el = h('div', { class: 'sp-cc', role: 'dialog', 'aria-label': '控制中心', onclick: (e: Event) => e.target === el && closeControls() }, panel);
  openEl = el;
  const run = (id: TileId) => {
    const st = phone.settings;
    switch (id) {
      case 'airplane':
        st.airplane = !st.airplane;
        saveSettings();
        phone.applyTheme();
        app.emit();
        phone.toast(st.airplane ? '飞行模式：不会再自动调用模型' : '已关闭飞行模式');
        break;
      case 'dnd':
        st.dnd = !st.dnd;
        saveSettings();
        phone.applyTheme();
        phone.toast(st.dnd ? '勿扰：人物暂停主动找你，回复照常；不响铃、不响提示音，音乐照放' : '已关闭勿扰');
        break;
      case 'silent':
        st.silent = !st.silent;
        saveSettings();
        phone.applyTheme();
        phone.toast(st.silent ? '静音：来电和提示音都不响，音乐照放' : '已关闭静音');
        break;
      case 'dark':
        st.theme.dark = !st.theme.dark;
        phone.applyTheme();
        saveSettings();
        break;
      case 'fold':
        closeControls();
        phone.toggleFold();
        return;
      case 'rotate':
        st.rotateLock = !st.rotateLock;
        saveSettings();
        closeControls();
        phone.applyRotateLock();
        phone.toast(st.rotateLock ? '竖屏锁定：横过来也是竖屏排版' : '已关闭竖屏锁定');
        return;
      case 'mode': {
        const on = playModeOf(st.playMode) !== 'phone';
        st.playMode = on ? 'phone' : 'story';
        saveSettings();
        app.emit();
        phone.toast(on ? '只玩手机：用“让时间过去”推进剧情时间，人物按作息主动找你' : '已切回联动正文');
        break;
      }
      case 'extract':
        closeControls();
        phone.toast('正在从正文提取…');
        void app.extractLatest().then(err => phone.toast(err ?? '提取好了'));
        return;
      case 'refresh': {
        const w = app.refreshWait();
        if (w > 0) return phone.toast(`刚刷新过，${Math.ceil(w / 1000)} 秒后再试`);
        closeControls();
        phone.toast('刷新中…');
        void app.refresh();
        return;
      }
    }
    render();
  };
  const openMusic = () => {
    const root = phone.appRoot?.('music');
    if (!root) return;
    closeControls();
    if (phone.locked) phone.unlock();
    phone.openApp('music', root);
  };
  /** 只玩手机（6.5）：让时间过去的一排按钮 */
  let skipping = false;
  const skip = (kind: SkipKind) => {
    if (skipping) return;
    skipping = true;
    void app.skipTime(kind).then(text => {
      skipping = false;
      phone.toast(text);
      if (openEl === el) render();
    });
  };
  const skipRow = (now: number) =>
    h(
      'div',
      { class: 'sp-cc-skip', role: 'group', 'aria-label': '让时间过去' },
      h('span', { class: 'sp-cc-skip-label' }, icon('clock', 14), '让时间过去'),
      h('div', { class: 'sp-cc-skip-row' }, skipOptions(now).map(o => h('button', { class: 'sp-cc-skip-btn', 'data-skip': o.kind, title: `跳到 ${o.sub}`, onclick: () => skip(o.kind) }, h('b', null, o.label), h('small', null, o.sub)))),
    );
  const saveLater = lastOnly(() => saveSettings(), 500);
  /** 亮度、音量：拖的时候马上生效，停下来再保存 */
  const slider = (id: string, label: string, glyph: Glyph, min: number, get: () => number, set: (v: number) => void) => {
    const num = h('span', { class: 'sp-cc-val' }, `${get()}%`);
    const input = h('input', { class: 'sp-cc-range', type: 'range', min: String(min), max: '100', step: '1', value: String(get()), 'aria-label': label, 'data-cc': id }) as HTMLInputElement;
    input.addEventListener('input', () => {
      const v = level(Number(input.value), min, 100);
      set(v);
      num.textContent = `${v}%`;
      saveLater();
    });
    return h('label', { class: 'sp-cc-slider', title: label }, h('span', { class: 'sp-cc-sic' }, icon(glyph, 16)), h('span', { class: 'sp-cc-slabel' }, label), input, num);
  };
  const render = () => {
    const s = app.state;
    const now = s ? storyNow(s, app.chat()) : null;
    const phoneOnly = playModeOf(phone.settings.playMode) === 'phone';
    const tiles = ccTiles({
      airplane: !!phone.settings.airplane,
      dnd: !!phone.settings.dnd,
      silent: !!phone.settings.silent,
      dark: !!phone.settings.theme.dark,
      folded: phone.mobile ? null : !phone.unfolded,
      rotateLock: phone.mobile ? !!phone.settings.rotateLock : null,
      hasChat: !!s,
      refreshWait: s ? app.refreshWait() : 0,
      busy: app.status?.kind === 'busy',
      phoneOnly,
    });
    const m = nowPlaying();
    const np = nowPlayingText(m);
    panel.replaceChildren(
      h('div', { class: 'sp-cc-head' }, h('b', null, '控制中心'), h('span', { class: 'sp-cc-time' }, now && now.source !== 'real' ? chatTimeLabel(now.minutes, now.minutes) : '')),
      h(
        'div',
        { class: 'sp-cc-grid' },
        tiles.map(t =>
          h(
            'button',
            {
              class: `sp-cc-tile${t.on ? ' sp-on' : ''}`,
              'data-cc': t.id,
              title: t.hint,
              disabled: !!t.disabled,
              ...(t.on !== undefined ? { 'aria-pressed': String(t.on) } : {}),
              onclick: () => run(t.id),
            },
            h('span', { class: 'sp-cc-ic' }, icon(t.id === 'fold' && !phone.unfolded ? 'unfold' : t.id === 'fold' ? 'fold' : GLYPH[t.id], 18)),
            h('span', { class: 'sp-cc-txt' }, h('b', null, t.label), h('small', null, t.sub)),
          ),
        ),
      ),
      ...(phoneOnly && s && now ? [skipRow(now.minutes)] : []),
      slider('brightness', '亮度', 'sun', MIN_BRIGHTNESS, () => level(phone.settings.brightness, MIN_BRIGHTNESS, 100), v => ((phone.settings.brightness = v), phone.applyBrightness())),
      slider('volume', '音乐音量', 'speaker', 0, () => level(phone.settings.volume, 0, 100), v => ((phone.settings.volume = v), player.setVolume(v))),
      h(
        'div',
        { class: `sp-cc-music${m ? '' : ' sp-empty'}` },
        h('button', { class: 'sp-cc-song', title: '打开音乐', onclick: openMusic }, h('span', { class: 'sp-cc-ic' }, icon('music', 18)), h('span', { class: 'sp-cc-txt' }, h('b', null, np.title), h('small', null, np.sub))),
        m?.canToggle ? h('button', { class: 'sp-cc-mbtn', 'data-cc': 'music', 'aria-label': m.playing ? '暂停' : '播放', onclick: () => player.toggle() }, icon(m.playing ? 'pause' : 'play', 18)) : null,
        m?.canNext ? h('button', { class: 'sp-cc-mbtn', 'data-cc': 'next', 'aria-label': '下一首', onclick: () => void player.next() }, icon('next', 18)) : null,
      ),
      h(
        'div',
        { class: 'sp-cc-foot' },
        opts.onNotices ? h('button', { class: 'sp-cc-link', onclick: () => (closeControls(), opts.onNotices!()) }, icon('bell', 14), '通知中心') : null,
        phone.openSettings ? h('button', { class: 'sp-cc-link', onclick: () => (closeControls(), phone.openSettings!()) }, icon('gear', 14), '设置') : null,
      ),
      h('div', { class: 'sp-nc-grip', onclick: () => closeControls() }),
    );
  };
  render();
  const offMusic = onMusic(() => openEl === el && render());
  const esc = (e: KeyboardEvent) => e.key === 'Escape' && closeControls();
  document.addEventListener('keydown', esc);
  cleanup = () => (offMusic(), document.removeEventListener('keydown', esc));
  phone.overlay(el);
  requestAnimationFrame(() => el.classList.add('sp-show'));
}

export function closeControls(): void {
  const el = openEl;
  openEl = null;
  cleanup?.();
  cleanup = null;
  if (!el) return;
  el.classList.remove('sp-show');
  setTimeout(() => el.remove(), 220);
}
