import { dimOpacity, statusZone, type StatusZone } from '../core/control-center.ts';
import type { PhoneApp } from '../app.ts';
import { saveSettings } from '../host/st.ts';
import { rgba, type Settings } from '../settings.ts';
import { patternTile } from '../core/pattern-tile.ts';
import { unreadableCount, type FormSample } from '../core/form-guard.ts';
import type { PendingSpot, Ringing } from '../core/collapsed.ts';
import { coverFace, coverSize, coverTitle, type CoverInput } from '../core/cover.ts';
import { islandFace, type IslandFace, type IslandInput } from '../core/island.ts';
import { backFace, type BackFace, type BackInput } from '../core/back-screen.ts';
import { textScaleOf } from '../core/text-scale.ts';
import { fxMode, noteDue, noteGap, noteLook } from '../core/music-fx.ts';
import { launcherSpot, looksLikeFloatingButton, type Box as SpotBox } from '../core/launcher-spot.ts';
import { imageUrl } from './assets.ts';
import { charmSvg } from './charms.ts';
import { clamp, h, icon, longPress } from './dom.ts';
import { setConfirmHost } from './confirm.ts';

/** 提示里“撤销”按钮做什么 */
export interface UndoOffer {
  label: string;
  at: number;
  /** 现在还能不能撤 */
  valid: () => boolean;
  run: () => Promise<{ ok: boolean; reason?: string }>;
}

/**
 * 尺寸参考 iPhone Fold 的公开报道（爆料与模型机，非官方精确数据，以后可调）：
 * 外屏约 5.49 英寸、2088×1422（约 1.47:1，竖向“护照”比例）；
 * 内屏约 7.76 英寸、2713×1920（约 1.41:1，横向）；两块屏高度相同。
 * 按与 iPhone 一致的约 140 点/英寸换算成逻辑尺寸。
 */
export const SCREEN_H = 630;

/** 看得见的那块屏幕（手机上缩放、弹出键盘时比窗口小） */
function viewport(): { w: number; h: number; x: number; y: number } {
  const v = window.visualViewport;
  const r = v ? { w: v.width, h: v.height, x: v.offsetLeft, y: v.offsetTop } : { w: window.innerWidth, h: window.innerHeight, x: 0, y: 0 };
  // 刘海、圆角、底部横条：网页设置了 viewport-fit=cover 时浏览器会告诉我们要让开多少
  const s = safeArea();
  return { w: r.w - s.l - s.r, h: r.h - s.t - s.b, x: r.x + s.l, y: r.y + s.t };
}

/**
 * 收起时小图标要躲开的东西（3.6c）：酒馆底部的输入栏（输入框、发送按钮），和别的插件固定在屏幕上的小按钮。
 * 只看 body 下面两层，不翻整个页面。
 */
function launcherAvoid(): SpotBox[] {
  const out: SpotBox[] = [];
  const box = (el: Element): SpotBox => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  const form = document.getElementById('send_form') ?? document.getElementById('form_sheld');
  if (form) {
    const b = box(form);
    if (b.w > 0 && b.h > 0) out.push(b);
  }
  for (const el of document.querySelectorAll('body > *, body > * > *')) {
    if (el.id.startsWith('stphone') || el.classList.contains('stphone') || el.closest('#stphone-root, #form_sheld, #send_form')) continue;
    const b = box(el);
    if (b.w > 120 || b.h > 120 || b.w < 16 || b.h < 16) continue;
    const st = getComputedStyle(el);
    if (looksLikeFloatingButton(b, st)) out.push(b);
  }
  return out;
}

/** 收起时的横幅、来电卡片放在酒馆顶栏下面，不盖住顶栏的按钮 */
function outerTop(): number {
  const bar = document.getElementById('top-bar') ?? document.getElementById('top-settings-holder');
  const b = bar?.getBoundingClientRect();
  const vv = window.visualViewport;
  return Math.round(Math.max(16, b && b.height > 0 && b.height < 120 ? b.bottom + 8 : 0) + (vv?.offsetTop ?? 0));
}

let probe: HTMLElement | null = null;
function safeArea(): { t: number; r: number; b: number; l: number } {
  if (!probe) {
    probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(probe);
  }
  const cs = getComputedStyle(probe);
  return { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
}

/** 手机上排版用的最小宽度：比这更窄的屏幕按这个宽度排版再整体缩小，免得挤成一团 */
const MOBILE_MIN_W = 340;
export const OUTER_W = 430;
export const INNER_W = 888;
/** 展开时左侧的应用栏宽度 */
export const RAIL_W = 68;
/** 展开时侧边小窗的宽度 */
export const SIDE_W = 360;
const BEZEL = 5;
const MARGIN = 8;
/** 自动大小时手机占窗口高度的比例（不挡住正文） */
const AUTO_HEIGHT = 0.64;
/** 挂饰在壳下方占用的高度 */
const CHARM_H = 150;
/** 壳耳朵高出壳顶的高度（按耳朵形状） */
type Box = { x: number; y: number; w: number; h: number; rot?: number };

/**
 * 公仔装饰（耳朵、大头、尾巴、爪子）的位置和大小，单位是手机壳坐标（壳左上角为原点）。
 * 比例参考流行的毛绒手机壳：耳朵直径约为手机宽度的 1/3，大头约占手机宽度的 4/5。
 */
export function decoGeometry(t: { caseEars: string; earScale: number; plushHead: boolean; plushTail: boolean; plushPaws: boolean; caseStyle: string }, W: number, H: number, Wf: number): { protrude: number; earL?: Box; earR?: Box; head?: Box; tail?: Box; pawL?: Box; pawR?: Box } {
  if (t.caseStyle === 'none') return { protrude: 0 };
  const k = Math.max(0.4, Math.min(2.2, t.earScale || 1));
  const cx = W / 2;
  const out: ReturnType<typeof decoGeometry> = { protrude: 0 };
  let head: Box | undefined;
  if (t.plushHead) {
    const hw = Wf * 0.8;
    const hh = hw * 0.66;
    head = { x: cx - hw / 2, y: -hh * 0.7, w: hw, h: hh };
    out.head = head;
  }
  const d = Wf * 0.3 * k;
  if (t.caseEars === 'bear') {
    const y = head ? head.y - d * 0.32 : -d * 0.62;
    const off = head ? head.w * 0.36 : cx - Wf * 0.22;
    out.earL = { x: cx - off - d / 2, y, w: d, h: d };
    out.earR = { x: cx + off - d / 2, y, w: d, h: d };
  } else if (t.caseEars === 'cat') {
    const s = d * 0.78;
    const y = head ? head.y - s * 0.32 : -s * 0.55;
    const off = head ? head.w * 0.3 : cx - Wf * 0.22;
    out.earL = { x: cx - off - s / 2, y, w: s, h: s, rot: -12 };
    out.earR = { x: cx + off - s / 2, y, w: s, h: s, rot: 12 };
  } else if (t.caseEars === 'dog') {
    // 垂耳：从壳顶两角垂到两侧，大半露在壳外
    const w = d * 0.62;
    const hgt = d * 1.3;
    out.earL = { x: -w * 0.62, y: -d * 0.12, w, h: hgt, rot: 14 };
    out.earR = { x: W - w * 0.38, y: -d * 0.12, w, h: hgt, rot: -14 };
  } else if (t.caseEars === 'frog') {
    // 青蛙：两只鼓鼓的大眼睛顶在壳上
    const e = d * 0.82;
    const off = cx - Wf * 0.25;
    out.earL = { x: cx - off - e / 2, y: -e * 0.66, w: e, h: e };
    out.earR = { x: cx + off - e / 2, y: -e * 0.66, w: e, h: e };
  } else if (t.caseEars === 'sheep') {
    // 小羊：两侧卷卷的羊角
    const e = d * 0.72;
    out.earL = { x: -e * 0.3, y: -e * 0.38, w: e, h: e, rot: -10 };
    out.earR = { x: W - e * 0.7, y: -e * 0.38, w: e, h: e, rot: 10 };
  } else if (t.caseEars === 'bunny') {
    const w = d * 0.46;
    const hgt = d * 1.45;
    const y = head ? head.y - hgt * 0.78 : -hgt * 0.86;
    const off = head ? head.w * 0.17 : Wf * 0.17;
    out.earL = { x: cx - off - w / 2, y, w, h: hgt, rot: -9 };
    out.earR = { x: cx + off - w / 2, y, w, h: hgt, rot: 9 };
  }
  if (t.plushTail) {
    const tw = Wf * 0.2;
    out.tail = { x: W - tw * 0.2, y: H * 0.64, w: tw, h: tw };
  }
  const tops = [out.head?.y, out.earL?.y].filter((v): v is number => v !== undefined);
  out.protrude = Math.ceil(Math.max(0, ...tops.map(v => -v)));
  return out;
}

export interface View {
  el: HTMLElement;
  /** 数据变化时调用；视图自己决定如何增量更新，保住输入框、草稿和滚动位置 */
  update?(): void;
  destroy?(): void;
  /** true = 状态栏用白字 */
  dark?: boolean;
  /** 详情类视图（会话）：展开时优先放在右屏 */
  detail?: boolean;
  /** 私聊视图对应的人物 */
  readonly personId?: string;
  /** 宽屏两栏 App：在右栏打开详情 */
  showDetail?(factory: ViewFactory): void;
  /** 宽屏两栏 App 右栏当前打开的页面 */
  readonly detailFactory?: ViewFactory | undefined;
  /** 创建这个页面的工厂，展开/合上重建时用来恢复页面 */
  factory?: ViewFactory;
}

/** 宽于此值的屏使用两栏布局 */
export const WIDE = 640;

export type ViewFactory = (phone: Phone) => View;

/**
 * 一个正在运行的 App（包括主屏幕）：有自己的视图栈。
 * 切到别的 App 时它留在后台，切回来还是原来的页面；从应用栏关闭才会退出。
 */
export class Pane {
  readonly el: HTMLElement;
  readonly stack: View[] = [];
  /** 上次排版时是否为宽屏（两栏） */
  wide?: boolean;
  constructor(
    readonly phone: Phone,
    readonly appId: string,
  ) {
    const homeBar = h('button', { class: 'sp-homebar', title: '回到主屏幕（点一下或往上划）', 'aria-label': '回到主屏幕', onclick: () => phone.goHome() });
    this.el = h('div', { class: 'sp-pane', dataset: { app: appId } }, homeBar);
    this.el.addEventListener('pointerdown', () => phone.setActive(this), true);
    this.installGestures(homeBar);
  }

  /**
   * 手势：从左边缘往右划 = 返回上一页；底部横条往上划 = 回主屏幕。
   * 只认从边缘、横条开始的划动，不影响页面里的滚动和点击。
   */
  private installGestures(homeBar: HTMLElement): void {
    let edge: { x: number; y: number; id: number; view: HTMLElement; dx: number } | null = null;
    this.el.addEventListener('pointerdown', e => {
      if (this.stack.length <= 1 || e.button !== 0) return;
      const r = this.el.getBoundingClientRect();
      const k = this.phone.scale() || 1;
      if ((e.clientX - r.left) / k > 18) return;
      const view = this.top?.el;
      if (!view) return;
      edge = { x: e.clientX, y: e.clientY, id: e.pointerId, view, dx: 0 };
    });
    this.el.addEventListener('pointermove', e => {
      if (!edge || e.pointerId !== edge.id) return;
      const k = this.phone.scale() || 1;
      const dx = (e.clientX - edge.x) / k;
      const dy = (e.clientY - edge.y) / k;
      if (edge.dx === 0 && Math.abs(dy) > Math.abs(dx) + 4) return void (edge = null); // 竖着划：是在滚动
      edge.dx = Math.max(0, dx);
      edge.view.style.transform = `translateX(${edge.dx}px)`;
      edge.view.style.transition = 'none';
    });
    const end = (e: PointerEvent) => {
      if (!edge || e.pointerId !== edge.id) return;
      const g = edge;
      edge = null;
      g.view.style.transition = 'transform 0.18s';
      if (g.dx > Math.min(90, this.el.clientWidth * 0.3)) {
        g.view.style.transform = `translateX(${this.el.clientWidth}px)`;
        setTimeout(() => (this.top?.el === g.view ? this.pop() : undefined), 170);
      } else g.view.style.transform = '';
      setTimeout(() => (g.view.style.transition = ''), 200);
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    let up: { y: number; id: number } | null = null;
    homeBar.addEventListener('pointerdown', e => (up = { y: e.clientY, id: e.pointerId }));
    homeBar.addEventListener('pointerup', e => {
      if (up && e.pointerId === up.id && up.y - e.clientY > 24) this.phone.goHome();
      up = null;
    });
  }

  get width(): number {
    return this.phone.paneWidth(this);
  }

  /** 兼容旧代码：主屏幕以外都视为“左”，侧边小窗为“右” */
  get side(): 'left' | 'right' {
    return this.phone.sidePane === this ? 'right' : 'left';
  }

  get top(): View | undefined {
    return this.stack.at(-1);
  }

  push(factory: ViewFactory): View {
    this.phone.creating = this;
    const v = factory(this.phone);
    v.factory ??= factory;
    this.top?.el.classList.add('sp-behind');
    v.el.classList.add('sp-view');
    this.el.insertBefore(v.el, this.el.lastChild);
    this.stack.push(v);
    this.phone.syncChrome();
    return v;
  }

  /** 返回上一页；已经在 App 首页时回到主屏幕（App 留在后台） */
  pop(): void {
    if (this.stack.length <= 1) {
      if (this.appId !== 'home') this.phone.goHome(this);
      return;
    }
    const v = this.stack.pop();
    v?.destroy?.();
    v?.el.remove();
    this.top?.el.classList.remove('sp-behind');
    this.top?.update?.();
    this.phone.syncChrome();
  }

  popToRoot(): void {
    while (this.stack.length > 1) this.pop();
  }

  goHome(): void {
    this.phone.goHome(this);
  }

  clear(): void {
    for (const v of this.stack) {
      v.destroy?.();
      v.el.remove();
    }
    this.stack.length = 0;
  }
}

export interface AppMeta {
  id: string;
  name: string;
  iconEl: () => HTMLElement;
}

/** 长按合上的小折叠屏弹出的一项快捷操作（3.7c）。reply：直接在菜单里打字回复 */
export interface QuickItem {
  label: string;
  glyph: Parameters<typeof icon>[0];
  run?: () => void;
  reply?: { title: string; last: string; send: (text: string) => Promise<string | null> };
}

export class Phone {
  readonly root: HTMLElement;
  private readonly caseEl: HTMLElement;
  private readonly screen: HTMLElement;
  private readonly statusBar: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly lockEl: HTMLElement;
  private readonly charmEl: HTMLElement;
  /** 壳耳朵：放在壳的后面，下半截被壳挡住，看起来像从壳上长出来 */
  private readonly earsEl: HTMLElement;
  /** 公仔爪子：在壳的前面，像抱着手机 */
  private readonly pawsEl: HTMLElement;
  /** 手机背面（翻面后看到的） */
  private backEl!: HTMLElement;
  private readonly foldBtn: HTMLButtonElement;
  private readonly rail: HTMLElement;
  private readonly sideBar: HTMLElement;
  private readonly launcher: HTMLElement;
  private readonly resizeEl: HTMLElement;
  private readonly badge: HTMLElement;
  /** 小图标上的黄色标记：有待确认的事，点它直达 */
  private readonly pendEl: HTMLElement;
  private readonly outerBanner: HTMLElement;
  /** 正在拖小图标 */
  private dragLauncher = false;
  /** 收起时的来电卡片 */
  private callCard: HTMLElement | null = null;
  /** 收起时要显示的事（index.ts 每次存档变化时更新） */
  collapsed: { pending: PendingSpot[]; ringing: Ringing | null } = { pending: [], ringing: null };
  /** 点小图标上的黄色标记：打开手机，直接去第一处待确认 */
  onPendingOpen: (() => void) | null = null;
  /** 合上的小折叠屏（3.7）的外屏：时间（剧情时间，index.ts 提供）、刚来的消息、正在放的歌 */
  coverClock: () => { time: string; date: string } = () => {
    const d = new Date();
    return { time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, date: `${d.getMonth() + 1}月${d.getDate()}日` };
  };
  private coverFlash: (NonNullable<CoverInput['flash']> & { until: number }) | null = null;
  private coverFlashTimer: ReturnType<typeof setTimeout> | undefined;
  private coverMusic: CoverInput['music'] = null;
  /** 灵动岛（4b.1）：顶部的小胶囊；正在进行的通话（calls-app.ts 报告） */
  private readonly dynEl: HTMLButtonElement;
  private callLive: (NonNullable<IslandInput['call']> & { restore: () => void }) | null = null;
  private dynTimer: ReturnType<typeof setInterval> | undefined;
  private dynFace: IslandFace | null = null;
  /** 背面副屏（4b.3）：摄像头平台里的小屏；刚来的消息（带点了打开哪条） */
  private backSub: { el: HTMLButtonElement; glyph: HTMLElement; big: HTMLElement; small: HTMLElement; pend: HTMLElement; next: HTMLButtonElement } | null = null;
  private backFlash: (NonNullable<BackInput['flash']> & { until: number; onOpen: () => void }) | null = null;
  private backFlashTimer: ReturnType<typeof setTimeout> | undefined;
  private backTick: ReturnType<typeof setInterval> | undefined;
  private backLast: BackFace | null = null;
  private backInput: Omit<BackInput, 'flash' | 'call' | 'music'> | null = null;
  /** 背面副屏上暂停 / 下一首（index.ts 接到播放器）；canToggle 导入的文件才能暂停 */
  musicCtl: { toggle: () => void; next: () => void; can: () => { canToggle: boolean; canNext: boolean } } | null = null;
  /** 长按合上的小折叠屏弹出的快捷操作（3.7c，index.ts 提供） */
  quickItems: (() => QuickItem[]) | null = null;
  private quickEl: HTMLElement | null = null;
  private readonly cover: { screen: HTMLElement; glyph: HTMLElement; big: HTMLElement; small: HTMLElement };
  /** 正在运行的 App（含主屏幕），按打开顺序 */
  readonly tasks = new Map<string, Pane>();
  mainPane!: Pane;
  sidePane: Pane | null = null;
  private active!: Pane;
  /** App 名称与图标，由 apps.ts 提供，用于应用栏 */
  appMeta: (id: string) => AppMeta | undefined = () => undefined;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private bannerTimer: ReturnType<typeof setTimeout> | undefined;
  private outerTimer: ReturnType<typeof setTimeout> | undefined;
  private cleanups: (() => void)[] = [];
  private current = { x: 0, y: 0 };
  /** 正在创建视图的屏，视图工厂里用 phone.creating 拿到自己所在的屏 */
  creating!: Pane;
  /** 正在创建的视图是否嵌在宽屏 App 的右栏里 */
  embedding = false;
  embedClose: (() => void) | null = null;
  /** 右栏里还有上一页：显示返回按钮（返回上一页而不是清空右栏） */
  embedBack = false;
  home!: ViewFactory;
  openAppearance?: () => void;
  /** 点状态栏：左边通知中心，右边控制中心（3.8） */
  onStatusTap?: (zone: StatusZone) => void;
  /** 来通知时（4b.4）：要不要响提示音、调小音乐由 index 决定 */
  onChime?: (appName: string) => void;
  /** 打开设置首页（控制中心底下的“设置”） */
  openSettings?: () => void;
  personViewFactory?: (personId: string) => ViewFactory;
  /** 我的资料页 */
  meViewFactory?: ViewFactory;
  lockView!: (phone: Phone, unlock: () => void) => HTMLElement;

  constructor(
    readonly app: PhoneApp,
    readonly settings: Settings,
  ) {
    setConfirmHost(this);
    // 5.3 删除后悔一次：删完的提示里带“撤销”
    app.onUndoReady = u => this.offerUndo({ label: u.label, at: u.at, valid: () => this.app.undoAvailable() === u, run: () => this.app.undoLast() });
    this.statusBar = h(
      'div',
      { class: 'sp-statusbar', title: '点左边看通知，点右边打开控制中心；按住拖动手机' },
      h('span', { class: 'sp-time' }, '9:41'),
      h('span', { class: 'sp-island' }),
      h('span', { class: 'sp-sys' }, h('i', { class: 'sp-dnd-ic', title: '勿扰：人物暂停主动找你' }, '☾'), h('i', { class: 'sp-silent-ic', title: '静音：来电和提示音都不响' }, icon('bell', 11)), h('i', { class: 'sp-plane', title: '飞行模式：暂停所有自动调用' }, '✈'), h('i', { class: 'sp-signal' }), h('i', { class: 'sp-wifi' }), h('i', { class: 'sp-battery' })),
    );
    this.dynEl = h(
      'button',
      { class: 'sp-dyn', hidden: true, onclick: (e: Event) => (e.stopPropagation(), this.islandTap()), onpointerdown: (e: Event) => e.stopPropagation() },
      h('i', { class: 'sp-dyn-ic', 'aria-hidden': 'true' }),
      h('span', { class: 'sp-dyn-label' }),
      h('i', { class: 'sp-dyn-wave', 'aria-hidden': 'true' }, h('b'), h('b'), h('b'), h('b')),
      h('i', { class: 'sp-dyn-extra', 'aria-hidden': 'true' }),
    ) as HTMLButtonElement;
    this.statusBar.append(this.dynEl);
    this.toastEl = h('div', { class: 'sp-toast', role: 'status', 'aria-live': 'polite' });
    this.bannerEl = h('button', { class: 'sp-banner', 'aria-live': 'polite' });
    this.lockEl = h('div', { class: 'sp-lock sp-hidden' });
    this.screen = h(
      'div',
      { class: 'sp-screen' },
      this.statusBar,
      h('div', { class: 'sp-crease', 'aria-hidden': 'true' }),
      this.bannerEl,
      this.lockEl,
      this.toastEl,
      h('div', { class: 'sp-dim', 'aria-hidden': 'true' }),
    );
    this.rail = h('nav', { class: 'sp-rail', 'aria-label': '正在运行的 App' });
    this.sideBar = h('div', { class: 'sp-sidebar' });
    this.screen.append(this.rail, this.sideBar);

    this.foldBtn = h('button', { class: 'sp-ctl', onclick: () => this.toggleFold() }) as HTMLButtonElement;
    const controls = h(
      'div',
      { class: 'sp-controls', role: 'toolbar', 'aria-label': '手机控制' },
      h('button', { class: 'sp-ctl', title: '收起（Alt+P）', 'aria-label': '收起', onclick: () => this.hide() }, icon('minus', 16)),
      this.foldBtn,
      h('button', { class: 'sp-ctl', title: '翻面：看看手机背面和公仔壳', 'aria-label': '翻面', onclick: () => this.flip() }, icon('swap', 16)),
      h('button', { class: 'sp-ctl', title: '外观：颜色、手机壳、挂饰', 'aria-label': '外观设置', onclick: () => this.openAppearance?.() }, icon('palette', 16)),
      h('button', { class: 'sp-ctl', title: '复位位置和大小', 'aria-label': '复位', onclick: () => this.resetPosition() }, icon('reset', 16)),
    );
    const power = h('button', { class: 'sp-side sp-power', title: '收起手机（Alt+P）', 'aria-label': '收起手机', onclick: () => this.hide() });
    this.charmEl = h('div', { class: 'sp-charm', 'aria-hidden': 'true' });
    this.earsEl = h(
      'span',
      { class: 'sp-ears', 'aria-hidden': 'true' },
      h('span', { class: 'sp-ear sp-ear-l' }, h('i')),
      h('span', { class: 'sp-ear sp-ear-r' }, h('i')),
      h('span', { class: 'sp-tail' }),
      h('span', { class: 'sp-head' }),
      h('span', { class: 'sp-face' }, h('i', { class: 'sp-eye sp-eye-l' }), h('i', { class: 'sp-eye sp-eye-r' }), h('i', { class: 'sp-blush sp-blush-l' }), h('i', { class: 'sp-blush sp-blush-r' }), h('i', { class: 'sp-nose' })),
    );
    this.pawsEl = h('span', { class: 'sp-ears sp-front', 'aria-hidden': 'true' }, h('span', { class: 'sp-paw sp-paw-l' }, h('i'), h('i'), h('i')), h('span', { class: 'sp-paw sp-paw-r' }, h('i'), h('i'), h('i')));
    this.caseEl = h(
      'div',
      { class: 'sp-case' },
      h('span', { class: 'sp-case-stitch', 'aria-hidden': 'true' }),
      h('span', { class: 'sp-case-fur', 'aria-hidden': 'true' }),
      h('span', { class: 'sp-lanyard', 'aria-hidden': 'true' }),
      h('span', { class: 'sp-side sp-action' }),
      h('span', { class: 'sp-side sp-vol1' }),
      h('span', { class: 'sp-side sp-vol2' }),
      power,
      h('span', { class: 'sp-hinge sp-hinge-top' }),
      h('span', { class: 'sp-hinge sp-hinge-bottom' }),
      h('div', { class: 'sp-device' }, this.screen),
      (this.backEl = h('div', { class: 'sp-back' })),
    );
    this.resizeEl = h('div', { class: 'sp-resize', title: '拖动调整大小；双击恢复自动大小', 'aria-label': '调整大小' }, icon('resize', 14));
    this.root = h('div', { id: 'stphone-root', class: 'stphone', role: 'dialog', 'aria-label': 'SillyPhone Duo' }, this.charmEl, this.earsEl, this.caseEl, this.pawsEl, controls, this.resizeEl);
    {
    // 手绘图标用的抖动滤镜
    const NS = 'http://www.w3.org/2000/svg';
    const defs = document.createElementNS(NS, 'svg');
    defs.setAttribute('width', '0');
    defs.setAttribute('height', '0');
    defs.setAttribute('aria-hidden', 'true');
    defs.style.position = 'absolute';
    const f = document.createElementNS(NS, 'filter');
    f.id = 'sp-rough';
    const turb = document.createElementNS(NS, 'feTurbulence');
    turb.setAttribute('type', 'fractalNoise');
    turb.setAttribute('baseFrequency', '0.05');
    turb.setAttribute('numOctaves', '2');
    turb.setAttribute('result', 'n');
    const disp = document.createElementNS(NS, 'feDisplacementMap');
    disp.setAttribute('in', 'SourceGraphic');
    disp.setAttribute('in2', 'n');
    disp.setAttribute('scale', '1.8');
    f.append(turb, disp);
    defs.append(f);
    this.root.append(defs);
    }

    this.badge = h('span', { class: 'sp-badge' });
    this.pendEl = h('span', { class: 'sp-pend sp-hidden', title: '有待确认的事，点这里直接去确认' });
    // 合上的小折叠屏（3.7）：机身 + 左边的转轴 + 外屏（外屏上一次显示一件事，见 core/cover.ts）
    const cv = {
      screen: h('span', { class: 'sp-fold-screen' }),
      glyph: h('span', { class: 'sp-fold-glyph' }),
      big: h('span', { class: 'sp-fold-big' }),
      small: h('span', { class: 'sp-fold-small' }),
    };
    cv.screen.append(h('span', { class: 'sp-fold-cam' }), cv.glyph, cv.big, cv.small, h('span', { class: 'sp-fold-wave', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i')));
    this.cover = cv;
    // 外屏亮一下只亮一次：收起 / 打开时元素重新显示，动画会从头再放，所以放完就把记号拿掉
    for (const ev of ['animationend', 'animationcancel'] as const) cv.screen.addEventListener(ev, e => e.animationName === 'sp-fold-lit' && cv.screen.classList.remove('sp-fold-lit'));
    this.launcher = h(
      'button',
      { id: 'stphone-launcher', class: 'stphone sp-fold', title: 'SillyPhone Duo · 特蕾莎小手机（Alt+P）', 'aria-label': '打开 SillyPhone Duo' },
      h('span', { class: 'sp-fold-body' }, h('span', { class: 'sp-fold-hinge' }), cv.screen),
      this.badge,
      this.pendEl,
    );
    this.outerBanner = h('button', { id: 'stphone-banner', class: 'stphone sp-hidden' });

    // 毛绒壳边缘的“毛茸茸”扰动滤镜
    const NS = 'http://www.w3.org/2000/svg';
    const defs = document.createElementNS(NS, 'svg');
    defs.setAttribute('width', '0');
    defs.setAttribute('height', '0');
    defs.setAttribute('aria-hidden', 'true');
    defs.style.position = 'absolute';
    const filter = document.createElementNS(NS, 'filter');
    filter.id = 'sp-fuzz';
    for (const [k, v] of [['x', '-5%'], ['y', '-5%'], ['width', '110%'], ['height', '110%']]) filter.setAttribute(k!, v!);
    const turb = document.createElementNS(NS, 'feTurbulence');
    turb.setAttribute('type', 'fractalNoise');
    turb.setAttribute('baseFrequency', '0.9');
    turb.setAttribute('numOctaves', '2');
    turb.setAttribute('result', 't');
    const disp = document.createElementNS(NS, 'feDisplacementMap');
    disp.setAttribute('in', 'SourceGraphic');
    disp.setAttribute('in2', 't');
    disp.setAttribute('scale', '5');
    disp.setAttribute('xChannelSelector', 'R');
    disp.setAttribute('yChannelSelector', 'G');
    filter.append(turb, disp);
    defs.append(filter);
    this.root.append(defs);
    document.body.append(this.root, this.launcher, this.outerBanner);
    this.applyTheme();
    this.setupDrag();
    this.setupResize();
    this.setupLauncher();
    // 手机上点状态栏（不能拖，所以单独处理点击）
    let swipedAt = 0;
    this.statusBar.addEventListener('click', e => this.mobile && !this.locked && Date.now() - swipedAt > 400 && this.onStatusTap?.(this.statusZoneAt(e.clientX)));
    // 手机上从状态栏往下划：拉出通知中心
    let sdown: { x: number; y: number; id: number } | null = null;
    this.statusBar.addEventListener('pointerdown', e => (sdown = this.mobile ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null));
    this.statusBar.addEventListener('pointerup', e => {
      // 从哪一边开始往下划，就拉出哪一边（左通知、右控制中心）
      if (sdown && e.pointerId === sdown.id && e.clientY - sdown.y > 24 && !this.locked) ((swipedAt = Date.now()), this.onStatusTap?.(this.statusZoneAt(sdown.x)));
      sdown = null;
    });
    // 转屏、改窗口大小：手机 / 电脑、横 / 竖、宽度明显变了，就按新宽度把 App 重新排版（键盘弹出只改高度，不重排）
    let shape = '';
    const shapeOf = () => `${this.mobile}|${this.unfolded}|${Math.round(this.screenW() / 40)}`;
    const onResize = () => {
      this.layout();
      const next = shapeOf();
      if (shape && next !== shape && this.visible) this.rebuild();
      shape = next;
    };
    shape = shapeOf();
    window.addEventListener('resize', onResize);
    this.cleanups.push(() => window.removeEventListener('resize', onResize));
    // 手机上：键盘弹出、缩放时跟着看得见的区域走
    const vv = window.visualViewport;
    // 收起时的小图标也跟着走（键盘弹起时挪到键盘上面）
    const onVV = () => (this.mobile ? onResize() : this.placeLauncher());
    vv?.addEventListener('resize', onVV);
    vv?.addEventListener('scroll', onVV);
    this.cleanups.push(() => (vv?.removeEventListener('resize', onVV), vv?.removeEventListener('scroll', onVV)));
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyP') {
        e.preventDefault();
        this.toggle();
      }
    };
    document.addEventListener('keydown', onKey);
    this.cleanups.push(() => document.removeEventListener('keydown', onKey));
    // 输入框保护（0.50）：美化主题用 !important 把输入框改成白底浅字之类时，自动换回手机的配色
    const formObs = new MutationObserver(() => this.checkFormsSoon());
    formObs.observe(this.screen, { childList: true, subtree: true });
    const onFocus = (e: FocusEvent) => this.isTextControl(e.target) && this.checkForms();
    this.root.addEventListener('focusin', onFocus);
    this.cleanups.push(() => (formObs.disconnect(), this.root.removeEventListener('focusin', onFocus), clearTimeout(this.formTimer)));
  }

  // ---------- 显示 ----------
  get visible(): boolean {
    return this.settings.visible;
  }

  get unfolded(): boolean {
    // 手机上：横过来、够宽时用内屏的两栏排版，竖着用外屏
    if (this.mobile) {
      if (this.settings.rotateLock) return false; // 控制中心的竖屏锁定
      const b = this.mobileBox();
      return b.w > b.h && b.w >= 600;
    }
    return !this.settings.folded;
  }

  /** 手机上铺满时屏幕的大小（排版用的 CSS 像素）和缩放 */
  mobileBox(): { w: number; h: number; scale: number } {
    const v = viewport();
    const scale = v.w < MOBILE_MIN_W ? v.w / MOBILE_MIN_W : 1;
    return { w: Math.round(v.w / scale), h: Math.round(v.h / scale), scale };
  }

  /** 屏幕排版宽度 */
  screenW(): number {
    if (this.mobile) return this.mobileBox().w;
    return this.unfolded ? INNER_W : OUTER_W;
  }

  /**
   * 手机浏览器里打开酒馆：小手机铺满整个屏幕（只用外屏，没有壳和装饰，不能拖），
   * 屏幕高度跟着手机屏幕走。设置里可以改成总是 / 从不。
   */
  get mobile(): boolean {
    const m = this.settings.mobileMode ?? 'auto';
    if (m === 'off') return false;
    if (m === 'on') return true;
    // 触屏、屏幕短边不到 900（各种手机，横竖都算；平板不算）
    const short = Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight);
    if (short <= 900 && !!window.matchMedia?.('(pointer: coarse)').matches) return true;
    // 窗口太小，带壳的手机缩到六成也放不下
    const fit = Math.min((window.innerHeight * 0.96) / (SCREEN_H + 40), (window.innerWidth - 16) / (OUTER_W + 40));
    return fit < 0.6;
  }

  /** 收起后作为摆件：缩小显示锁屏，带壳和挂饰（手机上只留小图标） */
  get decor(): boolean {
    return !this.settings.visible && this.settings.idle === 'decor' && !this.mobile;
  }

  show(): void {
    const closing = !!this.foldAnim;
    const wasHidden = !this.root.classList.contains('sp-open') || this.root.classList.contains('sp-decor') || closing;
    // 从合上的小折叠屏打开（3.7b）：记下它在哪，手机从那里展开
    const from = !this.root.classList.contains('sp-decor') && !this.launcher.classList.contains('sp-hidden') ? this.launcher.getBoundingClientRect() : null;
    this.settings.visible = true;
    saveSettings();
    this.root.classList.remove('sp-decor', 'sp-show-back');
    this.root.classList.add('sp-open');
    this.launcher.classList.remove('sp-fold-wait', 'sp-fold-pop');
    this.closeQuick();
    this.ensureHome();
    if (wasHidden && this.settings.lockScreen) this.lock();
    this.layout();
    this.refreshLauncher();
    if (from && from.width > 0) this.foldMotion('open', from);
    else if (closing) this.foldMotion('open', null);
    this.outerBanner.classList.add('sp-hidden');
    // 来电时打开了手机：手机里的来电界面接手，收起时的卡片不要了
    this.closeCallCard();
    // 打开时正文后的更新还没好：告诉你正在更新，别以为没有
    if (wasHidden && this.app.status.kind === 'busy') this.toast(this.app.status.text, 120_000);
  }

  hide(): void {
    this.settings.visible = false;
    saveSettings();
    if (this.decor) {
      this.ensureHome();
      this.root.classList.add('sp-open', 'sp-decor');
      this.root.classList.toggle('sp-show-back', this.settings.decorBack);
      this.lock();
      this.layout();
    } else if (this.root.classList.contains('sp-open') && !this.root.classList.contains('sp-decor')) {
      // 合上（3.7b）：手机对折、缩到小折叠屏的位置，再让小折叠屏“落”下来
      this.launcher.classList.add('sp-fold-wait');
      this.refreshLauncher();
      this.foldMotion('close', this.launcher.getBoundingClientRect(), () => {
        this.root.classList.remove('sp-open', 'sp-decor');
        this.launcher.classList.remove('sp-fold-wait');
        this.launcher.classList.remove('sp-fold-pop');
        void this.launcher.offsetWidth;
        this.launcher.classList.add('sp-fold-pop');
      });
      return;
    } else {
      this.root.classList.remove('sp-open', 'sp-decor');
    }
    this.refreshLauncher();
  }

  /** 正在合上 / 展开的动画（3.7b） */
  private foldAnim: Animation | null = null;

  /**
   * 合上：手机先对折（右半边折到左半边上），再缩到小折叠屏的位置；展开反过来。
   * 系统开了“减少动态效果”、浏览器不支持、手机铺满屏幕时不放动画，直接到位。
   * 放到一半又点了打开 / 收起：前一个动画停下，不做它的收尾。
   */
  private foldMotion(dir: 'close' | 'open', at: DOMRect | null, done?: () => void): void {
    const prev = this.foldAnim;
    this.foldAnim = null;
    prev?.cancel();
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([\d.]+)\)/.exec(this.root.style.transform);
    const w = parseFloat(this.root.style.width);
    const ht = parseFloat(this.root.style.height);
    const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!m || !at || !(at.width > 0) || !(w > 0) || !(ht > 0) || still || typeof this.root.animate !== 'function') return done?.();
    const [x, y, sc] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const full = { transform: `translate(${x}px, ${y}px) scale(${sc})`, opacity: 1 };
    const half = { transform: `translate(${x}px, ${y}px) scale(${sc * 0.5}, ${sc})`, opacity: 1, offset: 0.42 };
    const tiny = { transform: `translate(${at.left}px, ${at.top}px) scale(${at.width / w}, ${at.height / ht})`, opacity: 0.25 };
    // 每一段各自缓动：先折（慢慢合上），再飞（越飞越快 / 展开时先快后慢）
    const frames =
      dir === 'close'
        ? [{ ...full, easing: 'ease-in-out' }, { ...half, easing: 'cubic-bezier(0.5, 0, 0.75, 0.4)' }, tiny]
        : [{ ...tiny, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' }, { ...half, offset: 0.55, easing: 'ease-in-out' }, full];
    const a = this.root.animate(frames, { duration: dir === 'close' ? 440 : 400, easing: 'linear' });
    this.foldAnim = a;
    a.onfinish = () => {
      if (this.foldAnim !== a) return;
      this.foldAnim = null;
      done?.();
    };
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }

  // ---------- 锁屏 ----------
  lock(): void {
    if (!this.lockView) return;
    this.lockEl.replaceChildren(this.lockView(this, () => this.unlock()));
    this.lockEl.classList.remove('sp-hidden', 'sp-unlocking');
  }

  unlock(): void {
    this.lockEl.classList.add('sp-unlocking');
    // 解锁后确保下面有可见的页面（主屏幕或之前打开的 App）
    this.ensureHome();
    this.syncSlots();
    setTimeout(() => {
      this.lockEl.classList.add('sp-hidden');
      this.lockEl.classList.remove('sp-unlocking');
      this.lockEl.style.transform = '';
      this.lockEl.replaceChildren();
      this.mainPane?.top?.update?.();
    }, 220);
  }

  get locked(): boolean {
    return !this.lockEl.classList.contains('sp-hidden');
  }

  // ---------- 多任务（折叠屏） ----------
  private ensureHome(): Pane {
    let home = this.tasks.get('home');
    if (!home) {
      home = new Pane(this, 'home');
      this.tasks.set('home', home);
      this.screen.insertBefore(home.el, this.screen.querySelector('.sp-crease'));
      home.push(this.home);
    }
    if (!this.mainPane) {
      this.mainPane = home;
      this.active = home;
    }
    return home;
  }

  setActive(p: Pane): void {
    this.active = p;
  }

  /**
   * 打开 App：已经在运行就切过去（保留原来的页面），否则新建。
   * side = true 时放进展开状态下的侧边小窗。
   */
  openApp(appId: string, root: ViewFactory, opts: { side?: boolean } = {}): Pane {
    this.ensureHome();
    let pane = this.tasks.get(appId);
    if (!pane) {
      pane = new Pane(this, appId);
      this.tasks.set(appId, pane);
      this.screen.insertBefore(pane.el, this.screen.querySelector('.sp-crease'));
      this.placePane(pane, opts.side && this.unfolded ? 'side' : 'main');
      pane.push(root);
    } else {
      this.tasks.delete(appId);
      this.tasks.set(appId, pane); // 移到最近使用
      this.placePane(pane, opts.side && this.unfolded ? 'side' : 'main');
    }
    this.syncSlots();
    return pane;
  }

  private placePane(pane: Pane, slot: 'main' | 'side'): void {
    if (slot === 'side') {
      if (this.mainPane === pane) this.mainPane = this.tasks.get('home')!;
      this.sidePane = pane;
    } else {
      if (this.sidePane === pane) this.sidePane = null;
      this.mainPane = pane;
    }
    this.active = pane;
  }

  /** 回到主屏幕；从侧边小窗里点“回到主屏幕”时只收起小窗 */
  goHome(from?: Pane): void {
    const home = this.ensureHome();
    if (from && from === this.sidePane) {
      this.sidePane = null;
    } else {
      home.popToRoot();
      this.mainPane = home;
      this.active = home;
    }
    this.syncSlots();
  }

  /** 退出 App：清掉它的页面；正在显示就回到主屏幕 */
  closeApp(appId: string): void {
    const pane = this.tasks.get(appId);
    if (!pane || appId === 'home') return;
    pane.clear();
    pane.el.remove();
    this.tasks.delete(appId);
    if (this.sidePane === pane) this.sidePane = null;
    if (this.mainPane === pane) this.mainPane = this.ensureHome();
    if (this.active === pane) this.active = this.mainPane;
    this.syncSlots();
  }

  /** 侧边小窗和主窗口互换 */
  swapSide(): void {
    if (!this.sidePane) return;
    const side = this.sidePane;
    const main = this.mainPane;
    this.mainPane = side;
    this.sidePane = main.appId === 'home' ? null : main;
    this.active = side;
    this.syncSlots();
  }

  paneWidth(p: Pane): number {
    if (!this.unfolded) return this.screenW();
    if (p === this.sidePane) return SIDE_W;
    return this.screenW() - RAIL_W;
  }

  /** 这块屏现在是否看得见（用于已读判断） */
  paneVisible(p: Pane): boolean {
    if (!this.visible || this.locked) return false;
    return p === this.mainPane || (this.unfolded && p === this.sidePane);
  }

  isConvOpen(personId: string): boolean {
    return [...this.tasks.values()].some(p => this.paneVisible(p) && p.top?.personId === personId);
  }

  /** 新内容（通知点开等）在这里打开：主窗口 */
  get activePane(): Pane {
    this.ensureHome();
    return this.active && this.paneVisible(this.active) ? this.active : this.mainPane;
  }

  /** 合上 / 展开：右半屏像书页一样翻过来（或翻开），机身宽度跟着变 */
  /**
   * 书本式折叠（iPhone Duo）：转轴在中间、竖着。
   * 合上：左半块绕转轴翻过来，盖在右半块上，翻过来的背面就是外屏；右边缘不动。
   * 展开：反过来，外屏那一面绕转轴翻回左边，露出内屏的左半块。
   * 动画期间用一块“翻页”盖住左半边：正面是内屏左半边的样子，背面是外屏。
   */
  toggleFold(): void {
    if (this.root.classList.contains('sp-folding')) return;
    if (this.mobile) return this.toast('手机上只用外屏；在电脑上可以展开');
    const folding = !this.settings.folded;
    // 看着背面时：相机那一半不动（在左边），外屏那一半往后翻过去 / 翻回来，所以左边缘不动
    const back = this.showingBack;
    const animate = this.visible && !this.decor && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const apply = () => {
      const before = this.caseSize().w;
      this.settings.folded = folding;
      const after = this.caseSize().w;
      // 以眼前实际的位置为准（存的位置可能因为窗口太小被挤过）
      const cur = this.current;
      const shifted = { x: cur.x + (back ? 0 : (before - after) * this.scale()), y: cur.y };
      if (this.decor) this.settings.decorPos = shifted;
      else this.settings.pos = shifted;
      saveSettings();
      this.syncFold(true);
    };
    if (!animate) return apply();
    const DUR = 620;
    this.root.classList.add('sp-folding');
    if (folding) {
      // 先在展开的样子上做翻页，翻完再换成合上的手机
      const flap = this.makeFlap(0, back);
      requestAnimationFrame(() => requestAnimationFrame(() => flap.turn(180)));
      setTimeout(() => {
        apply();
        flap.remove();
        this.root.classList.remove('sp-folding');
      }, DUR);
    } else {
      // 先换成展开的手机（左半边藏起来），再把外屏那一面翻回左边
      apply();
      requestAnimationFrame(() => {
        const flap = this.makeFlap(180, back);
        requestAnimationFrame(() => requestAnimationFrame(() => flap.turn(0)));
        setTimeout(() => {
          flap.remove();
          this.root.classList.remove('sp-folding');
        }, DUR);
      });
    }
  }

  /** 折叠动画用的翻页：盖在展开手机的左半边，绕中间的转轴转 */
  private makeFlap(start: 0 | 180, back = false): { turn: (deg: number) => void; remove: () => void } {
    const c = this.caseEl;
    const w = c.offsetWidth;
    const hgt = c.offsetHeight;
    // 正面：此刻机身左半边的样子（复制一份，滚动位置也带上）
    const clone = c.cloneNode(true) as HTMLElement;
    const src = c.querySelectorAll<HTMLElement>('*');
    const dst = clone.querySelectorAll<HTMLElement>('*');
    src.forEach((el, i) => {
      if (el.scrollTop && dst[i]) dst[i]!.dataset.st = String(el.scrollTop);
    });
    clone.classList.add('sp-flap-clone');
    clone.removeAttribute('title');
    clone.style.width = `${w}px`;
    clone.style.height = `${hgt}px`;
    const time = this.statusBar.querySelector('.sp-time')?.textContent ?? '';
    // 背面：翻的是右半边（外屏那一半），往后翻，翻过去以后被相机那一半挡住，所以只有一面
    const front = h('div', { class: 'sp-flap-face sp-flap-front' }, clone, h('i', { class: 'sp-flap-shade' }));
    const cover = back ? null : h('div', { class: 'sp-flap-face sp-flap-back' }, h('div', { class: 'sp-flap-cover' }, h('span', { class: 'sp-flap-island' }), h('b', null, time)));
    const flap = h('div', { class: `sp-flap${back ? ' sp-flap-rear' : ''}`, style: { width: `${w / 2}px`, transform: `rotateY(${start}deg)`, ...(back ? { left: `${w / 2}px` } : {}) } }, front, cover);
    const wrap = h('div', { class: 'sp-flap-wrap', 'aria-hidden': 'true', style: { left: `${c.offsetLeft}px`, top: `${c.offsetTop}px`, width: `${w}px`, height: `${hgt}px` } }, flap);
    this.root.append(wrap);
    for (const el of clone.querySelectorAll<HTMLElement>('[data-st]')) el.scrollTop = Number(el.dataset.st);
    this.root.classList.add('sp-flap-on');
    this.root.classList.toggle('sp-flap-rear-on', back);
    return {
      turn: deg => {
        flap.classList.add('sp-flap-go');
        flap.style.transform = `rotateY(${deg}deg)`;
        wrap.classList.toggle('sp-flap-closing', deg === 180);
      },
      remove: () => {
        wrap.remove();
        this.root.classList.remove('sp-flap-on', 'sp-flap-rear-on');
      },
    };
  }

  private foldTimer: ReturnType<typeof setTimeout> | undefined;
  private flipTimer: ReturnType<typeof setTimeout> | undefined;

  get showingBack(): boolean {
    return this.root.classList.contains('sp-show-back');
  }

  /** 翻面：机身先转到侧面（压扁），换成另一面，再转回来 */
  flip(toBack = !this.showingBack, done?: () => void): void {
    if (toBack === this.showingBack) return done?.();
    clearTimeout(this.flipTimer);
    this.root.classList.add('sp-flip-out');
    this.flipTimer = setTimeout(() => {
      this.root.classList.toggle('sp-show-back', toBack);
      this.root.classList.remove('sp-flip-out');
      this.refreshBack();
      done?.();
    }, 170);
  }

  /** 背面：机身玻璃 + 相机平台（左上角横向黑色平台，两颗镜头、闪光灯、麦克风）；装了壳就是壳的背面和开孔，公仔壳画出公仔 */
  private renderBack(): void {
    const t = this.settings.theme;
    const sub = this.buildBackSub();
    const cam = h(
      'div',
      { class: 'sp-cam sp-cam-sub' },
      h('i', { class: 'sp-lens', 'aria-hidden': 'true' }),
      h('i', { class: 'sp-lens', 'aria-hidden': 'true' }),
      t.backImage ? null : sub,
      h('span', { class: 'sp-cam-side', 'aria-hidden': 'true' }, h('i', { class: 'sp-flash' }), h('i', { class: 'sp-mic' })),
    );
    const ch = t.caseStyle !== 'none' ? (t.caseCharacter ?? 'none') : 'none';
    const face =
      ch === 'none'
        ? null
        : h(
            'div',
            { class: 'sp-char', dataset: { char: ch } },
            h('i', { class: 'sp-c-belly' }),
            h('i', { class: 'sp-c-patch sp-c-patch-l' }),
            h('i', { class: 'sp-c-patch sp-c-patch-r' }),
            h('i', { class: 'sp-c-eye sp-c-eye-l' }),
            h('i', { class: 'sp-c-eye sp-c-eye-r' }),
            h('i', { class: 'sp-c-blush sp-c-blush-l' }),
            h('i', { class: 'sp-c-blush sp-c-blush-r' }),
            h('i', { class: 'sp-c-snout' }),
            h('i', { class: 'sp-c-nose' }),
            h('i', { class: 'sp-c-mouth' }),
            h('i', { class: 'sp-c-extra sp-c-extra-l' }),
            h('i', { class: 'sp-c-extra sp-c-extra-r' }),
          );
    this.backEl.replaceChildren(
      h('div', { class: 'sp-back-cover' }, h('span', { class: 'sp-back-time' })),
      h('div', { class: 'sp-back-half' }, t.backImage ? h('div', { class: 'sp-back-img' }) : null, t.backImage ? null : face, t.backImage ? null : cam, t.backImage ? (sub.classList.add('sp-sub-solo'), sub) : null),
    );
    this.backLast = null;
    this.backEl.dataset.case = t.caseStyle;
    this.backEl.classList.toggle('sp-has-char', ch !== 'none');
    if (t.backImage)
      void imageUrl(t.backImage).then(u => {
        const el = this.backEl.querySelector<HTMLElement>('.sp-back-img');
        if (u && el) el.style.backgroundImage = `url("${u}")`;
      });
    this.syncBackTime();
    this.refreshBack();
  }

  // ---------- 背面副屏（4b.3） ----------
  /** 副屏：头像字、大字、小字、音浪、黄点、“下一首”。整块是一个按钮，点了做什么看 backFace 的 tap */
  private buildBackSub(): HTMLButtonElement {
    const glyph = h('span', { class: 'sp-sub-glyph', 'aria-hidden': 'true' });
    const big = h('b', { class: 'sp-sub-big' });
    const small = h('small', { class: 'sp-sub-small' });
    const pend = h('span', { class: 'sp-sub-pend', 'aria-hidden': 'true' });
    const wave = h('span', { class: 'sp-sub-wave', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
    const next = h('button', { class: 'sp-sub-next', type: 'button', title: '下一首', 'aria-label': '下一首' }, icon('next', 12)) as HTMLButtonElement;
    next.addEventListener('click', e => {
      e.stopPropagation();
      this.musicCtl?.next();
    });
    const el = h('button', { class: 'sp-sub', type: 'button', dataset: { mode: 'idle' } }, glyph, h('span', { class: 'sp-sub-text' }, big, small), wave, pend, next) as HTMLButtonElement;
    el.addEventListener('click', e => {
      e.stopPropagation();
      this.backTap();
    });
    // 摆件时整只手机按下就开始拖：副屏上的按下别传上去
    el.addEventListener('pointerdown', e => e.stopPropagation());
    this.backSub = { el, glyph, big, small, pend, next };
    return el;
  }

  /** 看一眼副屏该显示什么（只在看得到背面时动手） */
  refreshBack(): void {
    const sub = this.backSub;
    if (!sub || !this.showingBack || !this.backInput) {
      if (this.backTick) (clearInterval(this.backTick), (this.backTick = undefined));
      return;
    }
    if (this.backFlash && this.backFlash.until <= Date.now()) this.backFlash = null;
    const m = this.coverMusic;
    const can = this.musicCtl?.can() ?? { canToggle: false, canNext: false };
    const call = this.callLive ? { name: this.callLive.name, ...(this.callLive.video ? { video: true } : {}), since: this.callLive.since ?? null } : null;
    const face = backFace({
      ...this.backInput,
      now: Date.now(),
      flash: this.backFlash ? { who: this.backFlash.who, text: this.backFlash.text, ...(this.backFlash.app ? { app: this.backFlash.app } : {}) } : null,
      call,
      music: m && m.title ? { ...m, ...can } : null,
    });
    const last = this.backLast;
    this.backLast = face;
    if (sub.big.textContent !== face.big) sub.big.textContent = face.big;
    if (sub.small.textContent !== face.small) sub.small.textContent = face.small;
    if (sub.glyph.textContent !== face.glyph) sub.glyph.textContent = face.glyph;
    if (sub.pend.textContent !== face.pend) sub.pend.textContent = face.pend;
    sub.pend.hidden = !face.pend;
    sub.next.hidden = !face.next;
    sub.el.dataset.playing = face.playing ? '1' : '0';
    if (sub.el.dataset.mode !== face.mode) {
      sub.el.dataset.mode = face.mode;
      // 来消息、来电时副屏亮一下
      if (face.mode === 'flash' || face.mode === 'ring') (sub.el.classList.remove('sp-sub-lit'), void sub.el.offsetWidth, sub.el.classList.add('sp-sub-lit'));
    }
    if (!last || last.label !== face.label) (sub.el.title = face.label), sub.el.setAttribute('aria-label', face.label);
    // 通话时长每秒走一次
    const ticking = face.mode === 'call' && !!this.callLive?.since;
    if (ticking && !this.backTick) this.backTick = setInterval(() => this.refreshBack(), 1000);
    if (!ticking && this.backTick) (clearInterval(this.backTick), (this.backTick = undefined));
  }

  /** 翻回正面（摆件时就是打开手机），再做 then */
  private toFront(then?: () => void): void {
    if (this.decor) {
      this.show();
      this.unlock();
      return void then?.();
    }
    this.flip(false, then);
  }

  /** 点副屏 */
  private backTap(): void {
    const face = this.backLast;
    if (!face) return;
    switch (face.tap) {
      case 'toggle':
        this.musicCtl?.toggle();
        return;
      case 'open': {
        const open = this.backFlash?.onOpen;
        this.backFlash = null;
        return this.toFront(() => {
          if (this.locked) this.unlock();
          open?.();
        });
      }
      case 'pending':
        return this.toFront(() => {
          if (this.locked) this.unlock();
          this.onPendingOpen?.();
        });
      default:
        return this.toFront();
    }
  }

  /** 看着背面时来了消息：副屏亮一下，点了翻回正面打开那条（6 秒后回到平常） */
  private flashBack(who: string, text: string, app: string, onOpen: () => void): void {
    this.backFlash = { who, text, app, until: Date.now() + 6000, onOpen };
    clearTimeout(this.backFlashTimer);
    this.backFlashTimer = setTimeout(() => this.refreshBack(), 6050);
    this.refreshBack();
  }

  /** 展开时背面的外屏显示时间（像息屏显示） */
  syncBackTime(text?: string): void {
    const el = this.backEl?.querySelector('.sp-back-time');
    if (!el) return;
    el.textContent = text ?? this.statusBar.querySelector('.sp-time')?.textContent ?? '';
  }

  /** 按当前形态把各个 App 放到主窗口、侧边小窗或后台 */
  private syncSlots(): void {
    this.ensureHome();
    queueMicrotask(() => this.refreshIsland());
    for (const p of [...this.tasks.values()]) {
      const slot = p === this.mainPane ? 'main' : this.unfolded && p === this.sidePane ? 'side' : 'bg';
      p.el.dataset.slot = slot;
      p.el.style.setProperty('--sp-pane-w', `${this.paneWidth(p)}px`);
      // 在主窗口和侧边小窗之间移动后宽窄变了：按新宽度重排这个 App（保留打开的页面）
      const wide = this.paneWidth(p) >= WIDE;
      if (slot !== 'bg' && p.wide !== undefined && p.wide !== wide) this.relayoutPane(p);
      if (slot !== 'bg') p.wide = wide;
      p.el.classList.toggle('sp-wide', wide && slot !== 'bg');
    }
    this.root.classList.toggle('sp-has-side', this.unfolded && !!this.sidePane);
    this.renderRail();
    this.renderSideBar();
    this.syncChrome();
    this.mainPane.top?.update?.();
  }

  /** 展开时左侧的应用栏：主屏幕 + 正在运行的 App；点击切换，悬停可退出或放进侧边小窗 */
  private renderRail(): void {
    const items: HTMLElement[] = [
      h('button', { class: `sp-rail-home${this.mainPane.appId === 'home' ? ' sp-on' : ''}`, title: '主屏幕', 'aria-label': '主屏幕', onclick: () => this.goHome() }, icon('grid', 22)),
    ];
    for (const p of [...this.tasks.values()].reverse()) {
      if (p.appId === 'home') continue;
      const meta = this.appMeta(p.appId);
      if (!meta) continue;
      const state = p === this.mainPane ? ' sp-on' : p === this.sidePane ? ' sp-side-on' : '';
      items.push(
        h(
          'div',
          { class: `sp-rail-item${state}` },
          longPress(h(
            'button',
            {
              class: 'sp-rail-app',
              title: `${meta.name}（长按：放到侧边 / 退出）`,
              'aria-label': meta.name,
              onclick: () => this.openApp(p.appId, () => ({ el: h('div') })),
            },
            meta.iconEl(),
          ), () => this.railMenu(p, meta)),
          h('button', { class: 'sp-rail-close', title: `退出${meta.name}`, 'aria-label': `退出${meta.name}`, onclick: () => this.closeApp(p.appId) }, icon('close', 10)),
          h('span', { class: 'sp-rail-name' }, meta.name),
        ),
      );
    }
    this.rail.replaceChildren(...items);
  }

  private railMenu(p: Pane, meta: AppMeta): void {
    const menu = h(
      'div',
      { class: 'sp-rail-menu', role: 'menu' },
      h('div', { class: 'sp-rail-menu-title' }, meta.name),
      p !== this.mainPane ? h('button', { role: 'menuitem', onclick: () => (menu.remove(), this.openApp(p.appId, () => ({ el: h('div') }))) }, '在主窗口打开') : null,
      p !== this.sidePane ? h('button', { role: 'menuitem', onclick: () => (menu.remove(), this.openApp(p.appId, () => ({ el: h('div') }), { side: true })) }, '放到侧边小窗') : null,
      h('button', { role: 'menuitem', class: 'sp-danger', onclick: () => (menu.remove(), this.closeApp(p.appId)) }, '退出'),
      h('button', { role: 'menuitem', onclick: () => menu.remove() }, '取消'),
    );
    this.screen.querySelector('.sp-rail-menu')?.remove();
    this.screen.append(menu);
  }

  /** 侧边小窗顶部的把手：换到主窗口、收起、退出 */
  private renderSideBar(): void {
    const p = this.unfolded ? this.sidePane : null;
    if (!p) {
      this.sideBar.replaceChildren();
      return;
    }
    const meta = this.appMeta(p.appId);
    this.sideBar.replaceChildren(
      h('span', { class: 'sp-sidebar-name' }, meta?.name ?? ''),
      h('button', { class: 'sp-sidebar-btn', title: '和主窗口互换', 'aria-label': '和主窗口互换', onclick: () => this.swapSide() }, icon('swap', 15)),
      h('button', { class: 'sp-sidebar-btn', title: '收起小窗（App 留在应用栏）', 'aria-label': '收起小窗', onclick: () => this.goHome(p) }, icon('minus', 15)),
      h('button', { class: 'sp-sidebar-btn', title: `退出${meta?.name ?? ''}`, 'aria-label': '退出', onclick: () => this.closeApp(p.appId) }, icon('close', 13)),
    );
  }

  /** 竖屏锁定改了（控制中心）：按新的形态重新排版 */
  applyRotateLock(): void {
    this.layout();
    this.syncFold(true);
  }

  private syncFold(rebuild = false): void {
    this.root.classList.toggle('sp-unfolded', this.unfolded);
    this.screen.style.setProperty('--sp-screen-w', `${this.screenW()}px`);
    this.foldBtn.replaceChildren(icon(this.unfolded ? 'fold' : 'unfold', 16));
    this.foldBtn.title = this.unfolded ? '合上' : '展开';
    this.foldBtn.setAttribute('aria-label', this.foldBtn.title);
    // 形态变化后屏幕宽度不同：各 App 回到首页按新宽度重新排版（草稿另有保存）
    if (rebuild && this.visible) {
      this.rebuild();
      return;
    }
    if (this.tasks.size) this.syncSlots();
    this.layout();
  }

  /**
   * 打开详情（会话、联系人资料）：
   * 屏幕够宽且当前 App 支持左右两栏时，在 App 右栏打开；否则压栈打开。
   */
  openDetail(from: Pane, factory: ViewFactory): void {
    const top = from.top;
    if (top?.showDetail && from.width >= WIDE) {
      top.showDetail(factory);
      return;
    }
    from.push(factory);
  }

  /** 视图的“返回”：嵌在右栏时清空右栏，否则出栈。在视图创建时调用。 */
  backFn(pane: Pane): () => void {
    const close = this.embedding ? this.embedClose : null;
    return close ?? (() => pane.pop());
  }

  /** 视图顶栏的返回按钮；嵌在右栏时不显示 */
  backButton(pane: Pane): HTMLElement {
    if (this.embedding) {
      const close = this.embedClose;
      return this.embedBack && close ? h('button', { class: 'sp-nav-btn', 'aria-label': '返回', title: '返回', onclick: () => close() }, icon('back')) : h('span', { class: 'sp-nav-btn', 'aria-hidden': 'true' });
    }
    const root = pane.stack.length === 0;
    return h('button', { class: 'sp-nav-btn', 'aria-label': root ? '返回主屏幕' : '返回', title: root ? '回到主屏幕（App 留在后台）' : '返回', onclick: () => pane.pop() }, icon('back'));
  }

  syncChrome(): void {
    const top = this.mainPane?.top;
    this.statusBar.classList.toggle('sp-light', !!top?.dark);
    this.refreshIsland();
  }

  // ---------- 灵动岛（4b.1） ----------
  /** 通话开始、接通、收起、回来、结束时 calls-app.ts 报告一下 */
  setCallLive(c: (NonNullable<IslandInput['call']> & { restore: () => void }) | null): void {
    this.callLive = c;
    this.refreshIsland();
    this.refreshBack();
  }

  /** 看一眼现在有什么正在进行：通话（界面收起时）、正在从正文更新、正在放歌 */
  refreshIsland(): void {
    if (!this.dynEl) return;
    const here = [this.mainPane?.appId, this.unfolded ? this.sidePane?.appId : undefined].filter((x): x is string => !!x);
    const st = this.app.status;
    const face = islandFace({ now: Date.now(), call: this.callLive, ...(st?.kind === 'busy' ? { busy: st.text } : {}), music: this.coverMusic, here });
    this.dynFace = face;
    const el = this.dynEl;
    el.hidden = !face;
    this.statusBar.classList.toggle('sp-dyn-on', !!face);
    // 通话时长每秒走一次；没有通话就不用定时器
    const ticking = face?.mode === 'call' && !!this.callLive?.since;
    if (ticking && !this.dynTimer) this.dynTimer = setInterval(() => this.refreshIsland(), 1000);
    if (!ticking && this.dynTimer) (clearInterval(this.dynTimer), (this.dynTimer = undefined));
    if (!face) return;
    if (el.dataset.mode !== face.mode) el.dataset.mode = face.mode;
    el.dataset.extra = face.extra;
    el.dataset.wave = face.wave ? '1' : '0';
    const label = el.querySelector('.sp-dyn-label')!;
    if (label.textContent !== face.label) label.textContent = face.label;
    if (el.title !== face.title) (el.title = face.title), el.setAttribute('aria-label', face.title);
  }

  /** 点胶囊：回到通话 / 打开音乐 / 说一下正在更新到哪了 */
  private islandTap(): void {
    const face = this.dynFace;
    if (!face) return;
    if (face.mode === 'call') return void this.callLive?.restore();
    if (face.mode === 'music') {
      if (this.locked) this.unlock();
      const root = this.appRoot?.('music');
      if (root) this.openApp('music', root);
      return;
    }
    const st = this.app.status;
    this.toast(st.kind === 'busy' ? `${st.text}好了会告诉你` : '更新好了', 3000);
  }

  // ---------- 外观 ----------
  private formTimer: ReturnType<typeof setTimeout> | undefined;
  /** 页面变了以后（新开 App、翻页）稍等一下再看输入框；已经开了保护就不用再看 */
  private checkFormsSoon(): void {
    if (this.root.classList.contains('sp-form-guard') || !this.visible) return;
    clearTimeout(this.formTimer);
    this.formTimer = setTimeout(() => this.checkForms(), 300);
  }

  private isTextControl(el: EventTarget | null): el is HTMLElement {
    if (!(el instanceof HTMLElement)) return false;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    return el instanceof HTMLInputElement && !/^(checkbox|radio|range|color|file|hidden|button|submit|reset|image)$/.test(el.type);
  }

  /**
   * 看一眼屏幕上的输入框、下拉框、多行框：字色和实际底色的对比度太低（比如美化主题强制白底，手机是深色主题的浅字），
   * 就给小手机加上 sp-form-guard，所有输入框改用手机卡片的底色和文字色（样式表里用更高的优先级压过美化主题）。
   * 只在真的看不清时才开，平时小手机自己的输入框样式（透明框、圆角胶囊）不变。换主题时重新判断。
   */
  checkForms(): boolean {
    if (this.root.classList.contains('sp-form-guard')) return true;
    const samples: FormSample[] = [];
    for (const el of this.screen.querySelectorAll<HTMLElement>('input, textarea, select')) {
      if (!this.isTextControl(el) || !el.offsetParent) continue;
      const layers: FormSample['layers'] = [];
      for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') {
          // 有图片但底色不透明时，底色挡住了后面，按底色算（图片画在底色上面，多半是小图标，比如下拉箭头）
          const bg = cs.backgroundColor;
          if (n === el && !/rgba\([^)]*,\s*0\)|transparent/.test(bg)) {
            layers.push(bg);
            if (/^rgb\(/.test(bg)) break;
            continue;
          }
          layers.push('image');
          break;
        }
        layers.push(cs.backgroundColor);
      }
      samples.push({ color: getComputedStyle(el).color, layers });
      if (samples.length >= 40) break;
    }
    const bad = unreadableCount(samples);
    if (bad) this.root.classList.add('sp-form-guard');
    return bad > 0;
  }

  /** 正文里的手机卡片跟着小手机的配色、气泡和字体（变量写在页面根上，卡片不在小手机里面） */
  syncReceiptTheme(): void {
    const de = document.documentElement.style;
    const vars = ['--sp-card', '--sp-text', '--sp-sub', '--sp-line', '--sp-accent', '--sp-mine-bg', '--sp-mine-fg', '--sp-other-bg', '--sp-other-fg', '--sp-bubble-r', '--sp-font', '--sp-bg', '--sp-money'];
    if (this.settings.receiptTheme === false) {
      for (const v of vars) if (de.getPropertyValue(v.replace('--sp-', '--spr-'))) de.removeProperty(v.replace('--sp-', '--spr-'));
      return;
    }
    const cs = getComputedStyle(this.root);
    for (const v of vars) {
      // 只写变了的：页面根上的变量一改，整页（包括很长的正文）都要重算样式
      const val = cs.getPropertyValue(v).trim();
      const k = v.replace('--sp-', '--spr-');
      if (val) {
        if (de.getPropertyValue(k) !== val) de.setProperty(k, val);
      } else if (de.getPropertyValue(k)) de.removeProperty(k);
    }
  }

  applyTheme(): void {
    const t = this.settings.theme;
    const s = this.root.style;
    s.setProperty('--sp-case', rgba(t.caseColor, t.caseTransparency));
    s.setProperty('--sp-case-solid', t.caseColor);
    s.setProperty('--sp-case-t', `${this.caseT()}px`);
    s.setProperty('--sp-body', t.bodyColor);
    s.setProperty('--sp-wall', t.wallpaper);
    s.setProperty('--sp-font', t.font);
    s.setProperty('--sp-mine-bg', rgba(t.mine.bg, t.mine.transparency));
    s.setProperty('--sp-mine-fg', t.mine.text);
    s.setProperty('--sp-other-bg', rgba(t.other.bg, t.other.transparency));
    s.setProperty('--sp-other-fg', t.other.text);
    s.setProperty('--sp-bubble-r', `${t.bubbleRadius}px`);
    s.setProperty('--sp-bubble-fs', `${t.bubbleFontSize}px`);
    s.setProperty('--sp-bubble-w', `${t.bubbleMaxWidth}%`);
    s.setProperty('--sp-bubble-p', `${t.bubblePadding}px`);
    // 深色模式下，仍是默认浅色的聊天背景和对方气泡自动换成深色，避免白底刺眼
    const chatBg = t.dark && t.chatBgColor.toLowerCase() === '#ffffff' ? '#000000' : t.chatBgColor;
    s.setProperty('--sp-chat-bg', rgba(chatBg, t.chatBgTransparency));
    s.setProperty('--sp-accent', t.accent);
    s.setProperty('--sp-money', t.money);
    if (t.dark && t.other.bg.toLowerCase() === '#e9e9eb') {
      s.setProperty('--sp-other-bg', rgba('#262629', t.other.transparency));
      if (t.other.text.toLowerCase() === '#111111') s.setProperty('--sp-other-fg', '#ffffff');
    }
    s.setProperty('--sp-chat-dim', String(t.chatBgDim / 100));
    s.setProperty('--sp-slice', `${t.bubbleSlice}px`);
    s.setProperty('--sp-slice-n', String(t.bubbleSlice));
    s.setProperty('--sp-bimg-mode', t.bubbleImageRepeat ? 'round' : 'stretch');
    void this.applyImages();
    this.caseEl.dataset.style = t.caseStyle;
    this.caseEl.dataset.ears = t.caseStyle === 'none' ? 'none' : t.caseEars;
    const deco = t.caseStyle !== 'none' && (t.caseEars !== 'none' || t.plushHead || t.plushTail);
    this.earsEl.dataset.ears = deco ? t.caseEars : 'none';
    this.earsEl.dataset.style = t.caseStyle;
    this.earsEl.classList.toggle('sp-has-head', !!t.plushHead);
    this.pawsEl.dataset.ears = 'none';
    this.earsEl.dataset.char = t.caseCharacter ?? 'none';
    this.renderBack();
    this.root.classList.toggle('sp-dark', t.dark);
    // 换了主题：输入框保护重新判断
    this.root.classList.remove('sp-form-guard');
    this.checkFormsSoon();
    this.root.classList.toggle('sp-airplane', !!this.settings.airplane);
    this.root.classList.toggle('sp-dnd', !!this.settings.dnd);
    this.root.classList.toggle('sp-silent', !!this.settings.silent);
    this.root.classList.toggle('sp-less-motion', this.settings.lessMotion === true);
    this.launcher?.classList.toggle('sp-less-motion', this.settings.lessMotion === true);
    // 字号（5.4）：dist/style.css 里的字号都乘 --sp-ts（见 src/core/text-scale.ts）
    s.setProperty('--sp-ts', String(textScaleOf(this.settings.textSize)));
    this.root.dataset.textSize = this.settings.textSize ?? 'm';
    this.scheduleNote();
    this.applyBrightness();
    this.root.dataset.family = t.family ?? 'porcelain';
    this.launcher.dataset.family = t.family ?? 'porcelain';
    this.outerBanner.dataset.family = t.family ?? 'porcelain';
    // 新主题：整套底色直接写成变量（旧的三套由样式表决定）
    const pal = t.palette;
    const keys: [keyof NonNullable<typeof pal>, string][] = [['bg', '--sp-bg'], ['card', '--sp-card'], ['text', '--sp-text'], ['sub', '--sp-sub'], ['line', '--sp-line'], ['onWall', '--sp-on-wall'], ['icon', '--sp-icon-bg'], ['iconFg', '--sp-icon-fg']];
    for (const [k, v] of keys) {
      if (pal && !(t.dark && !t.family.match(/cyber|starry/) && (k === 'bg' || k === 'card' || k === 'text' || k === 'sub'))) s.setProperty(v, pal[k]);
      else s.removeProperty(v);
    }
    this.root.classList.toggle('sp-palette', !!pal);
    for (const el of [this.launcher, this.outerBanner]) {
      if (pal) {
        el.style.setProperty('--sp-card', pal.card);
        el.style.setProperty('--sp-text', pal.text);
        el.style.setProperty('--sp-accent', t.accent);
      } else for (const v of ['--sp-card', '--sp-text', '--sp-accent']) el.style.removeProperty(v);
    }
    this.syncReceiptTheme();
    this.root.dataset.icon = t.iconStyle ?? 'line';
    this.root.dataset.corner = t.corner ?? 'normal';
    this.root.dataset.appAccent = t.appAccent ?? 'brand';
    this.applyPattern();
    this.charmEl.replaceChildren();
    if (t.charmImage) this.charmEl.append(h('span', { class: 'sp-charm-img' }));
    else if (t.charm !== 'none') this.charmEl.append(charmSvg(t.charm, t.charmColor));
    // 合上的小折叠屏（3.7c）：壳色、挂饰跟着手机走（挂饰缩小挂在左下角）
    if (t.caseColor) this.launcher.style.setProperty('--sp-fold-shell', t.caseColor);
    else this.launcher.style.removeProperty('--sp-fold-shell');
    this.launcher.querySelector('.sp-fold-charm')?.remove();
    if (t.charmImage || t.charm !== 'none') {
      const mini = h('span', { class: 'sp-fold-charm', 'aria-hidden': 'true' }, t.charmImage ? h('span', { class: 'sp-fold-charm-img' }) : charmSvg(t.charm, t.charmColor));
      this.launcher.prepend(mini);
    }
    this.root.classList.toggle('sp-has-charm', t.charm !== 'none' || !!t.charmImage);
    this.syncFold();
  }

  /**
   * 只换花纹这一层（设置里点花纹、拖浓淡时用，不重画整个主题）。
   * 花纹画成小块图片平铺，颜色跟着文字色、浓淡可调；同样的花纹不重复写，免得整块屏幕白白重绘。
   */
  applyPattern(): void {
    const t = this.settings.theme;
    const s = this.root.style;
    const id = t.pattern ?? 'none';
    const text = id === 'none' ? '' : getComputedStyle(this.root).getPropertyValue('--sp-text').trim() || '#888888';
    const tile = patternTile(id, text, t.patternStrength ?? 18);
    const on = t.patternOn ?? 'both';
    const put = (k: string, v: string) => {
      if (s.getPropertyValue(k) !== v) s.setProperty(k, v);
    };
    put('--sp-pat-w', on !== 'app' ? tile.image : 'none');
    put('--sp-pat-a', on !== 'wall' ? tile.image : 'none');
    put('--sp-pat-size', tile.size);
  }

  /** 图片素材异步从本机素材库取出；找不到时退回颜色设置 */
  private async applyImages(): Promise<void> {
    const t = this.settings.theme;
    const pairs: [string, string | null, string][] = [
      ['--sp-chat-img', t.chatBgImage, ''],
      ['--sp-mine-img', t.mineImage, 'sp-mine-img'],
      ['--sp-other-img', t.otherImage, 'sp-other-img'],
      ['--sp-ear-img', t.earImage, 'sp-has-ear-img'],
      ['--sp-head-img', t.headImage, 'sp-has-head-img'],
      ['--sp-charm-img', t.charmImage, ''],
    ];
    for (const [prop, id, cls] of pairs) {
      const url = id ? await imageUrl(id) : null;
      if (url) this.root.style.setProperty(prop, `url("${url}")`);
      else this.root.style.removeProperty(prop);
      if (prop === '--sp-charm-img') (url ? this.launcher.style.setProperty(prop, `url("${url}")`) : this.launcher.style.removeProperty(prop));
      if (cls) this.root.classList.toggle(cls, !!url);
    }
    // 壁纸图片代替渐变壁纸
    const wall = t.wallpaperImage ? await imageUrl(t.wallpaperImage) : null;
    this.root.style.setProperty('--sp-wall', wall ? `center / cover no-repeat url("${wall}")` : t.wallpaper);
  }

  // ---------- 尺寸与位置 ----------
  private caseSize(): { w: number; h: number } {
    if (this.mobile) {
      const b = this.mobileBox();
      return { w: b.w, h: b.h };
    }
    const c = this.caseT();
    const screenW = this.unfolded ? INNER_W : OUTER_W;
    return { w: screenW + 2 * (BEZEL + c), h: SCREEN_H + 2 * (BEZEL + c) };
  }

  /** 实际壳厚：不装壳时只留机身边框的位置 */
  private caseT(): number {
    return this.settings.theme.caseStyle === 'none' ? 4 : this.settings.theme.caseThickness;
  }

  private deco() {
    const c = this.caseSize();
    const t = this.settings.theme;
    return decoGeometry(t, c.w, c.h, OUTER_W + 2 * (BEZEL + this.caseT()));
  }

  /** 公仔装饰（耳朵、大头）往壳外长：不占手机的尺寸，只用来尽量让它们留在窗口里 */
  private earsH(): number {
    return 0;
  }

  private protrude(): number {
    return this.deco().protrude;
  }

  /** 整个手机（含耳朵和挂饰）占用的大小 */
  /** 决定缩放和位置的大小：机身加耳朵。挂饰挂在外面，不影响手机大小，也可以垂出窗口 */
  private fitSize(): { w: number; h: number } {
    const c = this.caseSize();
    return { w: c.w, h: this.earsH() + c.h };
  }

  private naturalSize(): { w: number; h: number } {
    const c = this.caseSize();
    return { w: c.w, h: this.earsH() + c.h + (this.settings.theme.charm !== 'none' || this.settings.theme.charmImage ? CHARM_H : 0) };
  }

  scale(): number {
    if (this.mobile && !this.decor) return this.mobileBox().scale;
    const { h: nh, w: nw } = this.fitSize();
    const fit = Math.min((window.innerHeight * AUTO_HEIGHT) / nh, (window.innerWidth - 2 * MARGIN) / nw, 1);
    if (this.decor) return clamp(this.settings.decorScale || 0.32, 0.18, 0.8);
    const s = this.settings.scale > 0 ? this.settings.scale : fit;
    return clamp(s, 0.35, 1.2);
  }

  /** 把手机限制在窗口内；窗口比手机还小时保证左上角（拖动区域）可见。 */
  private clampPos(x: number, y: number): { x: number; y: number } {
    if (this.mobile) {
      const v = viewport();
      return { x: v.x, y: v.y };
    }
    const s = this.scale();
    const { w, h: hh } = this.fitSize();
    const top = Math.min(MARGIN + this.protrude() * s, Math.max(MARGIN, window.innerHeight - hh * s - MARGIN));
    return { x: clamp(x, MARGIN, window.innerWidth - w * s - MARGIN), y: clamp(y, top, window.innerHeight - hh * s - MARGIN) };
  }

  defaultPos(): { x: number; y: number } {
    const s = this.scale();
    const { w, h: hh } = this.fitSize();
    return this.clampPos(window.innerWidth - w * s - 28, window.innerHeight - hh * s - 28);
  }

  layout(): void {
    const mobile = this.mobile;
    this.root.classList.toggle('sp-mobile', mobile);
    const sh = mobile ? this.mobileBox().h : SCREEN_H;
    this.root.style.setProperty('--sp-sh', mobile ? `${sh}px` : '');
    // 矮屏（手机横过来、键盘弹出）：主屏和几个 App 用紧凑排版
    this.root.classList.toggle('sp-short', sh < 520);
    this.root.classList.toggle('sp-unfolded', this.unfolded);
    this.screen.style.setProperty('--sp-screen-w', `${this.screenW()}px`);
    const c = this.caseSize();
    const n = this.naturalSize();
    this.caseEl.style.width = `${c.w}px`;
    this.caseEl.style.height = `${c.h}px`;
    this.caseEl.style.top = `${this.earsH()}px`;
    this.earsEl.style.top = `${this.earsH()}px`;
    this.earsEl.style.width = `${c.w}px`;
    this.pawsEl.style.top = `${this.earsH()}px`;
    this.pawsEl.style.width = `${c.w}px`;
    const g = this.deco();
    const place = (sel: string, host: HTMLElement, b?: Box) => {
      const el = host.querySelector<HTMLElement>(sel);
      if (!el) return;
      el.style.display = b ? '' : 'none';
      if (!b) return;
      Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, transform: b.rot ? `rotate(${b.rot}deg)` : '' });
    };
    place('.sp-ear-l', this.earsEl, g.earL);
    place('.sp-ear-r', this.earsEl, g.earR);
    place('.sp-head', this.earsEl, g.head);
    place('.sp-face', this.earsEl, g.head);
    place('.sp-tail', this.earsEl, g.tail);
    place('.sp-paw-l', this.pawsEl, g.pawL);
    place('.sp-paw-r', this.pawsEl, g.pawR);
    this.charmEl.style.top = `${this.earsH() + c.h - 14}px`;
    this.resizeEl.style.left = `${c.w - 10}px`;
    this.resizeEl.style.top = `${this.earsH() + c.h - 10}px`;
    this.root.style.width = `${n.w}px`;
    this.root.style.height = `${n.h}px`;
    const s = this.scale();
    const d = this.defaultPos();
    const saved = this.decor ? this.settings.decorPos : this.settings.pos;
    const p = this.clampPos(saved?.x ?? d.x, saved?.y ?? d.y);
    this.root.style.transform = `translate(${p.x}px, ${p.y}px) scale(${s})`;
    this.current = p;
    this.placeLauncher();
  }

  resetPosition(): void {
    this.settings.pos = null;
    this.settings.decorPos = null;
    this.settings.launcherPos = null;
    this.settings.scale = 0;
    saveSettings();
    this.layout();
    this.toast('已复位');
  }

  private setupDrag(): void {
    let start: { px: number; py: number; x: number; y: number; id: number } | null = null;
    let statusTap = false;
    const isHandle = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      if (!el) return false;
      if (this.decor) return !el.closest('.sp-resize, .sp-sub'); // 摆件：整只手机都可以拖，点一下打开
      if (this.mobile) return false; // 手机上铺满屏幕，不拖
      if (el.closest('button, input, textarea, select, a, [contenteditable], .sp-lock')) return false;
      return el === this.caseEl || el.classList.contains('sp-device') || el.classList.contains('sp-side') || !!el.closest('.sp-ears') || !!el.closest('.sp-statusbar, .sp-charm, .sp-back');
    };
    // 提示只在真正能拖的地方出现：title 放在外壳上会被屏幕里所有元素继承（商品、消息上都会冒出来）
    const HINT = '拖动手机壳移动；双击复位';
    this.root.addEventListener('mouseover', e => {
      const want = !this.decor && isHandle(e.target) ? HINT : '';
      if (this.caseEl.title !== want) this.caseEl.title = want;
    });
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !isHandle(e.target)) return;
      statusTap = !this.decor && !this.locked && !!(e.target as HTMLElement).closest('.sp-statusbar');
      start = { px: e.clientX, py: e.clientY, x: this.current.x, y: this.current.y, id: e.pointerId };
      this.root.setPointerCapture(e.pointerId);
      this.root.classList.add('sp-dragging');
      e.preventDefault();
    };
    let lastX = 0;
    const move = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const p = this.clampPos(start.x + e.clientX - start.px, start.y + e.clientY - start.py);
      // 挂饰随移动方向摆动
      this.charmEl.style.setProperty('--sp-swing', `${clamp((lastX - p.x) * 1.5, -25, 25)}deg`);
      lastX = p.x;
      this.current = p;
      this.root.style.transform = `translate(${p.x}px, ${p.y}px) scale(${this.scale()})`;
    };
    const up = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const s0 = start;
      start = null;
      this.root.classList.remove('sp-dragging');
      this.charmEl.style.setProperty('--sp-swing', '0deg');
      if (this.root.hasPointerCapture(e.pointerId)) this.root.releasePointerCapture(e.pointerId);
      if (this.decor) {
        const moved = Math.hypot(e.clientX - s0.px, e.clientY - s0.py) > 5;
        if (!moved) {
          const open = () => {
            this.show();
            this.unlock();
          };
          if (this.showingBack) this.flip(false, open);
          else open();
          return;
        }
        this.settings.decorPos = { ...this.current };
      } else {
        // 点一下状态栏（没拖动）：打开通知中心
        if (statusTap && Math.hypot(e.clientX - s0.px, e.clientY - s0.py) <= 4) {
          statusTap = false;
          this.onStatusTap?.(this.statusZoneAt(s0.px));
          return;
        }
        this.settings.pos = { ...this.current };
      }
      saveSettings();
    };
    this.root.addEventListener('pointerdown', down);
    this.root.addEventListener('pointermove', move);
    this.root.addEventListener('pointerup', up);
    this.root.addEventListener('pointercancel', up);
    this.caseEl.addEventListener('dblclick', e => {
      if (isHandle(e.target)) this.resetPosition();
    });
  }

  /** 右下角拖角调整大小：按指针到手机左上角的距离换算缩放 */
  private setupResize(): void {
    let id: number | null = null;
    this.resizeEl.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      id = e.pointerId;
      // 以左上角为锚点缩放，拖角跟着指针走
      if (this.decor) this.settings.decorPos = { ...this.current };
      else this.settings.pos = { ...this.current };
      this.resizeEl.setPointerCapture(e.pointerId);
      this.root.classList.add('sp-resizing');
    });
    this.resizeEl.addEventListener('pointermove', e => {
      if (id !== e.pointerId) return;
      const c = this.caseSize();
      const sx = (e.clientX - this.current.x) / c.w;
      const sy = (e.clientY - this.current.y) / (this.earsH() + c.h);
      const max = Math.min((window.innerHeight - this.current.y - MARGIN) / this.fitSize().h, (window.innerWidth - this.current.x - MARGIN) / this.fitSize().w);
      if (this.decor) this.settings.decorScale = Math.round(clamp(Math.max(sx, sy), 0.18, Math.min(0.8, max)) * 100) / 100;
      else this.settings.scale = Math.round(clamp(Math.max(sx, sy), 0.35, Math.min(1.2, Math.max(0.35, max))) * 100) / 100;
      this.layout();
    });
    const end = (e: PointerEvent) => {
      if (id !== e.pointerId) return;
      id = null;
      this.root.classList.remove('sp-resizing');
      if (this.decor) this.settings.decorPos = { ...this.current };
      else this.settings.pos = { ...this.current };
      saveSettings();
    };
    this.resizeEl.addEventListener('pointerup', end);
    this.resizeEl.addEventListener('pointercancel', end);
    this.resizeEl.addEventListener('dblclick', () => {
      if (this.decor) this.settings.decorScale = 0.32;
      else this.settings.scale = 0;
      saveSettings();
      this.layout();
    });
  }

  // ---------- 收起时的小按钮 ----------
  private setupLauncher(): void {
    // 外屏的时间：收起着（看得见合上的小折叠屏）时每 20 秒看一下
    const tick = setInterval(() => {
      if (!this.launcher.classList.contains('sp-hidden') || this.showingBack) (this.refreshLauncher(), this.syncBackTime());
    }, 20_000);
    this.cleanups.push(() => clearInterval(tick));
    let start: { px: number; py: number; x: number; y: number; moved: boolean; pend: boolean; long: boolean } | null = null;
    let pressTimer: ReturnType<typeof setTimeout> | undefined;
    this.launcher.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const r = this.launcher.getBoundingClientRect();
      const pend = !!(e.target as HTMLElement).closest?.('.sp-pend') && !this.pendEl.classList.contains('sp-hidden');
      start = { px: e.clientX, py: e.clientY, x: r.left, y: r.top, moved: false, pend, long: false };
      this.launcher.setPointerCapture(e.pointerId);
      // 长按（3.7c）：弹快捷操作，松手时不再打开手机
      clearTimeout(pressTimer);
      const s0 = start;
      pressTimer = setTimeout(() => {
        if (start !== s0 || s0.moved) return;
        s0.long = true;
        this.openQuick();
      }, 480);
    });
    // 电脑上右键同样弹快捷操作
    this.launcher.addEventListener('contextmenu', e => {
      e.preventDefault();
      clearTimeout(pressTimer);
      if (start) start.long = true;
      this.openQuick();
    });
    this.launcher.addEventListener('pointermove', e => {
      if (!start) return;
      const dx = e.clientX - start.px;
      const dy = e.clientY - start.py;
      if (!start.moved && Math.hypot(dx, dy) < 5) return;
      if (start.long) return;
      clearTimeout(pressTimer);
      start.moved = true;
      this.dragLauncher = true;
      this.settings.launcherPos = this.clampLauncher(start.x + dx, start.y + dy);
      this.placeLauncher();
    });
    this.launcher.addEventListener('pointercancel', () => (clearTimeout(pressTimer), (start = null), (this.dragLauncher = false)));
    this.launcher.addEventListener('pointerup', () => {
      clearTimeout(pressTimer);
      if (!start) return;
      const { moved, pend, long } = start;
      start = null;
      this.dragLauncher = false;
      if (long) return;
      if (moved) (saveSettings(), this.placeLauncher());
      else if (pend && this.onPendingOpen) this.onPendingOpen();
      else this.toggle();
    });
  }

  /**
   * 长按合上的小折叠屏（3.7c）：在它旁边弹出快捷操作。
   * 点别处、按 Esc、打开手机时关掉。“回复某人”点了以后在菜单里直接打字发出去，不用打开手机。
   */
  openQuick(): void {
    this.closeQuick();
    const items = this.quickItems?.() ?? [];
    if (!items.length) return;
    const menu = h('div', { id: 'stphone-quick', class: 'stphone', role: 'menu', 'aria-label': '小手机快捷操作' });
    menu.dataset.family = this.launcher.dataset.family ?? 'porcelain';
    for (const v of ['--sp-card', '--sp-text', '--sp-accent']) {
      const x = this.launcher.style.getPropertyValue(v);
      if (x) menu.style.setProperty(v, x);
    }
    const replyBox = (r: NonNullable<QuickItem['reply']>) => {
      const input = h('input', { class: 'sp-qk-input', type: 'text', placeholder: `回复 ${r.title}…`, 'aria-label': `回复 ${r.title}`, enterkeyhint: 'send' }) as HTMLInputElement;
      const note = h('div', { class: 'sp-qk-note' });
      const go = async () => {
        const text = input.value.trim();
        if (!text) return input.focus();
        input.disabled = true;
        const err = await r.send(text);
        if (err) {
          input.disabled = false;
          note.textContent = err;
          return;
        }
        this.closeQuick();
        this.toast(`已发给 ${r.title}`);
      };
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) (e.preventDefault(), void go());
      });
      return h('div', { class: 'sp-qk-reply' }, h('div', { class: 'sp-qk-last' }, h('b', null, r.title), h('span', null, r.last)), h('div', { class: 'sp-qk-row' }, input, h('button', { class: 'sp-qk-send', 'aria-label': '发送', title: '发送', onclick: () => void go() }, icon('send', 16))), note);
    };
    for (const it of items) {
      const btn = h('button', { class: 'sp-qk-item', role: 'menuitem' }, icon(it.glyph, 17), h('span', null, it.label));
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (it.reply) {
          const box = replyBox(it.reply);
          btn.replaceWith(box);
          box.querySelector('input')?.focus();
          this.positionQuick();
          return;
        }
        this.closeQuick();
        it.run?.();
      });
      menu.append(btn);
    }
    this.quickEl = menu;
    document.body.append(menu);
    this.positionQuick();
    menu.querySelector<HTMLElement>('.sp-qk-item')?.focus({ preventScroll: true });
    const away = (e: Event) => {
      if (menu.contains(e.target as Node) || this.launcher.contains(e.target as Node)) return;
      this.closeQuick();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (this.closeQuick(), this.launcher.focus());
    setTimeout(() => document.addEventListener('pointerdown', away, true));
    document.addEventListener('keydown', esc);
    this.quickOff = () => (document.removeEventListener('pointerdown', away, true), document.removeEventListener('keydown', esc));
  }

  private quickOff: (() => void) | null = null;

  closeQuick(): void {
    this.quickOff?.();
    this.quickOff = null;
    this.quickEl?.remove();
    this.quickEl = null;
  }

  get quickOpen(): boolean {
    return !!this.quickEl;
  }

  /** 菜单放在小折叠屏旁边：左边放得下放左边，否则右边；上下对齐，不出屏幕 */
  private positionQuick(): void {
    const m = this.quickEl;
    if (!m) return;
    const r = this.launcher.getBoundingClientRect();
    const v = viewport();
    const mw = m.offsetWidth;
    const mh = m.offsetHeight;
    const left = r.left - mw - 10 >= v.x + MARGIN ? r.left - mw - 10 : Math.min(r.right + 10, v.x + v.w - mw - MARGIN);
    const top = clamp(r.bottom - mh, v.y + MARGIN, Math.max(v.y + MARGIN, v.y + v.h - mh - MARGIN));
    m.style.left = `${Math.max(v.x + MARGIN, left)}px`;
    m.style.top = `${top}px`;
  }

  /** 换合上的小折叠屏的大小（大 / 小） */
  setCoverSize(size: 'small' | 'large'): void {
    this.settings.coverSize = size;
    saveSettings();
    this.placeLauncher();
  }

  /** 合上的小折叠屏多大（手机上小一点） */
  private get coverDims(): { w: number; h: number } {
    return coverSize(this.settings.coverSize ?? 'small', this.mobile);
  }

  private clampLauncher(x: number, y: number) {
    const { w, h: ht } = this.coverDims;
    return { x: clamp(x, MARGIN, window.innerWidth - w - MARGIN), y: clamp(y, MARGIN, window.innerHeight - ht - MARGIN) };
  }

  private placeLauncher(): void {
    const d = this.coverDims;
    this.launcher.style.width = `${d.w}px`;
    this.launcher.style.height = `${d.h}px`;
    this.launcher.style.setProperty('--sp-cs', String(Math.round((d.w / 58) * 100) / 100));
    const p = this.settings.launcherPos ?? { x: window.innerWidth - d.w - 20, y: window.innerHeight - d.h - 120 };
    const c = this.clampLauncher(p.x, p.y);
    // 拖动时跟着手走；放下后、窗口变化时躲开输入框和别的浮动按钮（只改画的位置，不改你放的位置）
    const spot = this.dragLauncher || this.launcher.classList.contains('sp-hidden') ? c : launcherSpot(c, d, (({ w, h, x, y }) => ({ w, h, left: x, top: y }))(viewport()), launcherAvoid(), MARGIN);
    this.launcher.style.left = `${spot.x}px`;
    this.launcher.style.top = `${spot.y}px`;
  }

  refreshLauncher(unread = Number(this.badge.dataset.n ?? 0)): void {
    this.badge.dataset.n = String(unread);
    const wasHidden = this.launcher.classList.contains('sp-hidden');
    this.launcher.classList.toggle('sp-hidden', this.visible || this.decor);
    if (wasHidden && !this.launcher.classList.contains('sp-hidden')) this.placeLauncher();
    // 藏起来时把“亮一下”拿掉，下次收起时别再亮一遍
    if (this.launcher.classList.contains('sp-hidden')) this.cover.screen.classList.remove('sp-fold-lit');
    const pending = this.collapsed.pending.reduce((n, x) => n + x.n, 0);
    const st = this.app.status;
    if (this.coverFlash && this.coverFlash.until <= Date.now()) this.coverFlash = null;
    let clock = { time: '', date: '' };
    try {
      clock = this.coverClock();
    } catch {
      /* 存档还没读好：外屏先不显示时间 */
    }
    const face = coverFace({ ...clock, unread, pending, ringing: this.collapsed.ringing, flash: this.coverFlash, music: this.coverMusic, ...(st.kind === 'busy' ? { busy: st.text } : {}) });
    this.backInput = { ...clock, unread, pending, ringing: this.collapsed.ringing, ...(st.kind === 'busy' ? { busy: st.text } : {}) };
    this.refreshBack();
    this.badge.textContent = face.badge;
    this.badge.classList.toggle('sp-hidden', !face.badge);
    this.pendEl.textContent = face.pend;
    this.pendEl.classList.toggle('sp-hidden', !face.pend);
    // 外屏：只在内容变了时才改字（每 20 秒刷新时间，别的时候不动）
    const cv = this.cover;
    if (cv.big.textContent !== face.big) cv.big.textContent = face.big;
    if (cv.small.textContent !== face.small) cv.small.textContent = face.small;
    if (cv.glyph.textContent !== face.glyph) cv.glyph.textContent = face.glyph;
    if (this.launcher.dataset.mode !== face.mode) {
      this.launcher.dataset.mode = face.mode;
      // 换成“刚来的消息”时外屏亮一下
      if (face.mode === 'flash') (cv.screen.classList.remove('sp-fold-lit'), void cv.screen.offsetWidth, cv.screen.classList.add('sp-fold-lit'));
    }
    this.launcher.dataset.playing = face.playing ? '1' : '0';
    this.launcher.dataset.tone = face.mode === 'ring' ? 'ring' : face.mode === 'busy' ? 'busy' : 'idle';
    const title = coverTitle(face);
    this.launcher.title = title;
    this.launcher.setAttribute('aria-label', title.includes('\n') ? `打开 SillyPhone Duo：${title.split('\n')[0]}` : '打开 SillyPhone Duo');
  }

  /** 收起时来了消息：外屏亮一下，显示是谁、一行预览（6 秒后回到平常） */
  flashCover(who: string, text: string, app?: string): void {
    this.coverFlash = { who, text, ...(app ? { app } : {}), until: Date.now() + 6000 };
    clearTimeout(this.coverFlashTimer);
    this.coverFlashTimer = setTimeout(() => this.refreshLauncher(), 6050);
    this.refreshLauncher();
  }

  /** 正在放的歌变了（index.ts 听播放器）：外屏显示歌名、音浪 */
  setCoverMusic(m: CoverInput['music']): void {
    const same = JSON.stringify(m ?? null) === JSON.stringify(this.coverMusic ?? null);
    this.coverMusic = m ?? null;
    if (!same) (this.refreshLauncher(), this.refreshIsland(), this.scheduleNote());
  }

  // ---------- 放歌时飘音符（4b.2） ----------
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  private noteCount = 0;
  private noteLast = 0;

  /** 特效全开还是静止（设置里的减少动效、系统的减少动态效果） */
  fxMode(): 'full' | 'still' {
    return fxMode({ lessMotion: this.settings.lessMotion === true, systemReduce: !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches });
  }

  /** 在放歌就排下一个音符；不放了就停 */
  private scheduleNote(): void {
    const playing = !!this.coverMusic?.playing;
    if (!playing || this.fxMode() === 'still') {
      clearTimeout(this.noteTimer);
      this.noteTimer = undefined;
      return;
    }
    if (this.noteTimer) return;
    const seed = this.coverMusic?.title ?? '';
    const gap = noteGap(this.noteCount, seed);
    // 第一次开始放歌：等 2 秒就飘一个，让人知道有这个效果
    const wait = this.noteLast ? gap : 2000;
    this.noteTimer = setTimeout(() => {
      this.noteTimer = undefined;
      this.floatNote(this.noteLast ? gap : 0);
      this.scheduleNote();
    }, wait);
  }

  /** 飘一个音符：手机开着、或者是摆件，从手机右边飘；收起成小折叠屏时从小折叠屏上面飘 */
  private floatNote(gap: number): void {
    const host = this.visible || this.decor ? this.root : this.launcher.classList.contains('sp-hidden') ? null : this.launcher;
    const now = Date.now();
    if (!noteDue({ playing: !!this.coverMusic?.playing, mode: this.fxMode(), shown: !!host && !document.hidden, last: this.noteLast, now, gap })) return;
    this.noteLast = now;
    const look = noteLook(this.noteCount++, this.coverMusic?.title ?? '');
    const n = h('span', { class: 'sp-fx-note', 'aria-hidden': 'true', style: { top: `${Math.round(look.at * 100)}%`, fontSize: `${look.size}px`, '--sp-drift': String(look.drift) } as any }, look.glyph);
    if (host === this.launcher) n.classList.add('sp-fx-note-out');
    host!.append(n);
    const done = () => n.remove();
    n.addEventListener('animationend', done, { once: true });
    setTimeout(done, 4000);
  }

  /** 收起时的横幅正在显示（别的横幅别盖掉它） */
  get outerBannerOn(): boolean {
    return !this.outerBanner.classList.contains('sp-hidden');
  }

  /** 来电在响 / 不响了（小图标跟着响） */
  setRinging(r: Ringing | null): void {
    this.collapsed.ringing = r;
    this.refreshLauncher();
  }

  /**
   * 收起时的来电卡片：显示是谁、接听 / 拒绝。手机打开着时不用（手机里有来电界面）。
   * 返回关掉卡片的函数（接了、挂了、响完了都要关）。
   */
  outerCall(o: { name: string; video: boolean; avatar: Node; onAccept: () => void; onDecline: () => void }): () => void {
    this.closeCallCard();
    if (this.visible) return () => {};
    const card = h(
      'div',
      { id: 'stphone-call', class: 'stphone', role: 'alertdialog', 'aria-label': `${o.name}${o.video ? '邀请你视频通话' : '来电'}` },
      h('span', { class: 'sp-oc-av' }, o.avatar),
      h('span', { class: 'sp-oc-main' }, h('span', { class: 'sp-banner-app' }, o.video ? '视频通话' : '来电'), h('b', null, o.name), h('span', { class: 'sp-banner-text' }, o.video ? '邀请你视频通话…' : '来电…')),
      h('button', { class: 'sp-oc-btn sp-oc-no', title: '拒绝', 'aria-label': '拒绝', onclick: () => (this.closeCallCard(), o.onDecline()) }, icon('phone', 18)),
      h('button', { class: 'sp-oc-btn sp-oc-yes', title: '接听', 'aria-label': '接听', onclick: () => {
        this.closeCallCard();
        this.show();
        if (this.locked) this.unlock();
        o.onAccept();
      } }, icon(o.video ? 'video' : 'phone', 18)),
    );
    this.callCard = card;
    this.outerBanner.classList.add('sp-hidden');
    card.style.top = `${outerTop()}px`;
    document.body.append(card);
    return () => {
      if (this.callCard === card) this.closeCallCard();
    };
  }

  private closeCallCard(): void {
    this.callCard?.remove();
    this.callCard = null;
  }

  // ---------- 通知横幅 ----------
  /** 新消息横幅：手机打开时显示在屏幕顶部，收起时显示在窗口右上角。点击打开对应会话。 */
  notify(title: string, text: string, onOpen: () => void, appName = '消息'): void {
    this.onChime?.(appName);
    const fill = (el: HTMLElement) =>
      el.replaceChildren(h('span', { class: 'sp-banner-app' }, appName), h('b', null, title), h('span', { class: 'sp-banner-text' }, text));
    if (this.visible && !this.locked) {
      fill(this.bannerEl);
      this.bannerEl.onclick = () => {
        this.bannerEl.classList.remove('sp-show');
        onOpen();
      };
      this.bannerEl.classList.add('sp-show');
      clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => this.bannerEl.classList.remove('sp-show'), 4000);
    } else if (!this.visible && !this.callCard) {
      // 来电卡片在的时候不弹别的横幅（同一个位置，来电要紧；未读数仍在小图标上）
      fill(this.outerBanner);
      this.outerBanner.onclick = () => {
        this.outerBanner.classList.add('sp-hidden');
        this.show();
        this.unlock();
        onOpen();
      };
      this.outerBanner.style.top = `${outerTop()}px`;
      this.outerBanner.classList.remove('sp-hidden');
      clearTimeout(this.outerTimer);
      this.outerTimer = setTimeout(() => this.outerBanner.classList.add('sp-hidden'), 5000);
    } else if (this.locked) {
      this.lock(); // 刷新锁屏上的通知
    }
    // 合上的小折叠屏（3.7）：外屏亮一下。待确认不用亮（黄色数字一直挂着，外屏小字也写着）
    if (!this.visible && appName !== '待确认') this.flashCover(title, text, appName);
    // 背面副屏（4b.3）：看着背面（翻过来了、或者摆件显示背面）时亮一下，点了翻回正面打开那条
    if (this.showingBack && appName !== '待确认') this.flashBack(title, text, appName, onOpen);
    if (this.decor) this.lock();
  }

  // ---------- 视图 ----------
  /** 换聊天时整体重建。 */
  /** 换聊天或展开/合上时整体重建：已运行的 App 按原顺序重新打开首页 */
  rebuild(keepPages = true): void {
    // 记下每个 App 打开到哪一页（包括宽屏右栏），重建后按新宽度恢复；换聊天时只保留 App，不保留页面
    const snapshot = [...this.tasks.values()]
      .filter(p => p.appId !== 'home')
      .map(p => ({
        appId: p.appId,
        pages: keepPages ? p.stack.slice(1).map(v => v.factory).filter((f): f is ViewFactory => !!f) : [],
        detail: keepPages ? p.stack[0]?.detailFactory : undefined,
      }));
    const mainId = this.mainPane?.appId;
    const sideId = this.sidePane?.appId;
    for (const p of this.tasks.values()) {
      p.clear();
      p.el.remove();
    }
    this.tasks.clear();
    this.mainPane = undefined as unknown as Pane;
    this.sidePane = null;
    this.ensureHome();
    for (const snap of snapshot) {
      const root = this.appRoot?.(snap.appId);
      if (!root) continue;
      try {
        const pane = this.openApp(snap.appId, root, { side: snap.appId === sideId });
        if (snap.detail) this.openDetail(pane, snap.detail);
        for (const f of snap.pages) this.openDetail(pane, f);
      } catch (e) {
        console.warn('[stphone] 恢复页面失败', e);
      }
    }
    const main = mainId ? this.tasks.get(mainId) : undefined;
    if (main) this.placePane(main, 'main');
    else this.mainPane = this.tasks.get('home')!;
    this.syncSlots();
    this.layout();
    if (this.locked) this.lock();
  }

  private relayoutPane(p: Pane): void {
    const root = this.appRoot?.(p.appId);
    if (!root) return;
    const pages = p.stack.slice(1).map(v => v.factory).filter((f): f is ViewFactory => !!f);
    const detail = p.stack[0]?.detailFactory;
    p.clear();
    p.wide = this.paneWidth(p) >= WIDE;
    p.push(root);
    if (detail) this.openDetail(p, detail);
    for (const f of pages) this.openDetail(p, f);
  }

  /**
   * 设置里的“实际看看”：暂时去主屏 / 锁屏 / 收起状态看效果。
   * 主屏会浮出“返回设置”，锁屏点一下解锁就回来，收起状态 3 秒后自动回来。
   */
  peek(kind: 'home' | 'lock' | 'decor'): void {
    const from = this.mainPane?.appId;
    if (kind === 'lock') return this.lock();
    if (kind === 'decor') {
      this.hide();
      if (!this.decor) this.toast('收起后是一部合上的小折叠屏（可以在“收起后”里改成摆件）');
      setTimeout(() => {
        if (!this.visible) {
          this.show();
          this.unlock();
        }
      }, 3000);
      return;
    }
    this.goHome();
    this.screen.querySelector('.sp-peek-pill')?.remove();
    if (!from || from === 'home') return;
    const pill = h(
      'button',
      {
        class: 'sp-peek-pill',
        onclick: () => {
          pill.remove();
          const root = this.appRoot?.(from);
          if (root) this.openApp(from, root);
        },
      },
      icon('back', 14),
      '返回设置',
    );
    this.screen.append(pill);
    setTimeout(() => pill.remove(), 15000);
  }

  /** 由 apps.ts 提供：App 的首页 */
  appRoot?: (appId: string) => ViewFactory | undefined;

  update(): void {
    for (const p of this.tasks.values()) for (const v of p.stack) v.update?.();
    if (this.mainPane) this.renderRail();
    this.refreshIsland();
  }

  /** 状态栏时间（剧情时间） */
  setTime(text: string): void {
    const el = this.statusBar.querySelector('.sp-time');
    if (el && el.textContent !== text) el.textContent = text;
    this.syncBackTime(text);
  }

  /** 亮度（控制中心）：屏幕最上面盖一层半透明的黑，点得穿 */
  applyBrightness(): void {
    this.root.style.setProperty('--sp-dim', String(dimOpacity(this.settings.brightness)));
  }

  /** 点在状态栏的哪一边（屏幕坐标） */
  statusZoneAt(clientX: number): StatusZone {
    const r = this.statusBar.getBoundingClientRect();
    return statusZone(clientX, r.left, r.width);
  }

  /** 盖在整块屏幕上的一层（来电、通话），在锁屏之上 */
  overlay(el: HTMLElement): void {
    this.screen.append(el);
  }

  private undoOffer: UndoOffer | null = null;
  private undoTimer: ReturnType<typeof setTimeout> | undefined;

  /** 5.3 删完后的提示里带“撤销”（存档里的删除、这台设备上的书和歌都走这里） */
  offerUndo(o: UndoOffer): void {
    this.undoOffer = o;
    clearTimeout(this.undoTimer);
    // 界面自己多半紧接着说一句“已删除”；没说的话这里补一句
    this.undoTimer = setTimeout(() => this.toast(o.label), 80);
  }

  toast(text: string, ms = 2200): void {
    const u = this.undoOffer;
    this.undoOffer = null;
    clearTimeout(this.undoTimer);
    if (u && Date.now() - u.at < 3000 && u.valid()) {
      // 刚删完：提示里加“撤销”，多停一会儿
      const btn = h('button', { class: 'sp-toast-undo', type: 'button' }, '撤销');
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        btn.disabled = true;
        const r = await u.run();
        this.toast(r.ok ? `已撤销：${u.label}` : (r.reason ?? '没撤销成'));
      });
      this.toastEl.replaceChildren(h('span', null, text), btn);
      this.toastEl.classList.add('sp-show', 'sp-toast-act');
      ms = Math.max(ms, 6000);
    } else {
      this.toastEl.textContent = text;
      this.toastEl.classList.remove('sp-toast-act');
      this.toastEl.classList.add('sp-show');
    }
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('sp-show'), ms);
  }

  hideToast(): void {
    clearTimeout(this.toastTimer);
    this.toastEl.classList.remove('sp-show');
  }

  destroy(): void {
    clearTimeout(this.noteTimer);
    for (const c of this.cleanups) c();
    this.root.remove();
    this.closeQuick();
    this.launcher.remove();
    this.outerBanner.remove();
  }
}
