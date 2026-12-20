type Attrs = Record<string, unknown> & { class?: string; style?: Partial<CSSStyleDeclaration> | string; dataset?: Record<string, string> };
type Child = Node | string | number | null | undefined | false;

/** 极简 DOM 构造。文字一律作为文本节点插入，不解析 HTML，防止模型或玩家内容注入脚本。 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v);
        else for (const [sk, sv] of Object.entries(v as Record<string, string>)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : ((el.style as unknown as Record<string, string>)[sk] = sv);
      } else if (k === 'dataset') Object.assign(el.dataset, v as Record<string, string>);
      else if (k === 'value') (el as unknown as { value: string }).value = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k in el && typeof v !== 'string') (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 由内置路径数据生成图标（内容是常量，不来自用户输入）。 */
export function icon(name: keyof typeof ICONS, size = 22): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of ICONS[name]) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

export const ICONS = {
  chat: ['M4 5h16v11H9l-5 4z'],
  person: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6'],
  gear: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19 12l2-1-1-3-2 .2-1.4-1.4.2-2-3-1-1 2h-2l-1-2-3 1 .2 2L5.6 7.2 3.6 7l-1 3 2 1v2l-2 1 1 3 2-.2 1.4 1.4-.2 2 3 1 1-2h2l1 2 3-1-.2-2 1.4-1.4 2 .2 1-3-2-1z'],
  back: ['M15 5l-7 7 7 7'],
  plus: ['M12 5v14', 'M5 12h14'],
  refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 5v6h-6'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  send: ['M5 12l14-7-6 14-2-6z'],
  me: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M5 20h14'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  reset: ['M4 4v6h6', 'M4 10a8 8 0 1 1 2 6'],
  minus: ['M5 12h14'],
  grid: ['M5 5h5v5H5z', 'M14 5h5v5h-5z', 'M5 14h5v5H5z', 'M14 14h5v5h-5z'],
  swap: ['M7 7h12l-3-3', 'M17 17H5l3 3'],
  exchange: ['M6 9h12l-3.5-3.5', 'M18 15H6l3.5 3.5'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  undo: ['M9 7L5 11l4 4', 'M5 11h9a5 5 0 0 1 0 10h-2'],
  heart2: ['M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'],
  comment: ['M4 5h16v11H9l-5 4z'],
  palette: ['M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.6 0-.9.8-1.5 1.7-1.5H17a4 4 0 0 0 4-4c0-4.5-4-8.2-9-8.2z', 'M7.5 11h.01', 'M10 7h.01', 'M15 7.5h.01'],
  split: ['M4 5h16v14H4z', 'M12 5v14'],
  moments: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 3l3 9', 'M21 12l-9 3', 'M12 21l-3-9', 'M3 12l9-3'],
  square: ['M9 4L7 20', 'M17 4l-2 16', 'M4 9h16', 'M3 15h16'],
  wallet: ['M4 7h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4z', 'M4 7l11-3v3', 'M16 13h2'],
  bag: ['M5 8h14l-1 12H6z', 'M9 8V6a3 3 0 0 1 6 0v2'],
  calendar: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  weather: ['M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11 2 3 3 0 0 0 1 6z', 'M16 4v2', 'M20 7l-1.5 1'],
  photo: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M15.5 9h.01'],
  star: ['M12 4l2.5 5.2 5.5.8-4 3.9 1 5.6L12 17l-5 2.5 1-5.6-4-3.9 5.5-.8z'],
  note: ['M6 3h9l3 3v15H6z', 'M9 10h6', 'M9 14h6', 'M9 18h4'],
  book: ['M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z', 'M5 17a3 3 0 0 1 3-3h11'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4'],
  heart: ['M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'],
  unfold: ['M4 5h7v14H4z', 'M13 5h7v14h-7z'],
  fold: ['M7 5h10v14H7z', 'M12 5v14'],
  smile: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8.5 14.5c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8', 'M9 9.5h.01', 'M15 9.5h.01'],
  quote: ['M9 7H5v6h4l-2 4', 'M19 7h-4v6h4l-2 4'],
  redpacket: ['M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M5 8.5c4 3 10 3 14 0', 'M12 10.5v.01'],
  mic: ['M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z', 'M5.5 11a6.5 6.5 0 0 0 13 0', 'M12 17.5V21'],
  location: ['M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z', 'M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z'],
  shake: ['M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M3.5 8.5c-1 2-1 5 0 7', 'M20.5 8.5c1 2 1 5 0 7', 'M11 18h2'],
  copy: ['M9 9h10v11H9z', 'M5 15V4h10'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6.5 7l1 13h9l1-13'],
  hand: ['M8 13V6a1.5 1.5 0 0 1 3 0v5', 'M11 11V4.5a1.5 1.5 0 0 1 3 0V11', 'M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-2.5 0-4-1.2-5.5-3.5L3.8 14a1.5 1.5 0 0 1 2.4-1.8L8 14'],
  sparkle: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z'],
  import: ['M5 4h9l5 5v11H5z', 'M14 4v5h5', 'M12 11v6', 'M9.5 14.5L12 17l2.5-2.5'],
  camera: ['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'],
  keyboard: ['M3 6h18v12H3z', 'M7 10h.01', 'M11 10h.01', 'M15 10h.01', 'M8 14h8'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'],
  wave: ['M6 10v4', 'M10 7v10', 'M14 9v6', 'M18 11v2'],
  userplus: ['M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M3 20c1.3-3.6 4-5.5 7-5.5 1.6 0 3 .5 4.2 1.4', 'M18 14v6', 'M15 17h6'],
  chevron: ['M9 6l6 6-6 6'],
  resize: ['M20 10v10H10', 'M20 20L13 13'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  forward: ['M14 5l6 6-6 6', 'M20 11H10a6 6 0 0 0-6 6v2'],
  share: ['M12 4v11', 'M8 8l4-4 4 4', 'M5 13v6h14v-6'],
  sun: ['M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z', 'M12 2.5v2', 'M12 19.5v2', 'M2.5 12h2', 'M19.5 12h2', 'M5.3 5.3l1.4 1.4', 'M17.3 17.3l1.4 1.4', 'M5.3 18.7l1.4-1.4', 'M17.3 6.7l1.4-1.4'],
  cloud: ['M7 18h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.2 3.2 0 0 0 7 18z'],
  rain: ['M7 15h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.2 3.2 0 0 0 7 15z', 'M9 18l-1 2.5', 'M13 18l-1 2.5', 'M17 18l-1 2.5'],
  snow: ['M7 14h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.2 3.2 0 0 0 7 14z', 'M9 18h.01', 'M12 20h.01', 'M15 18h.01', 'M12 17h.01'],
  storm: ['M7 15h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.2 3.2 0 0 0 7 15z', 'M12.5 15l-2 4h3l-2 3.5'],
  fog: ['M4 9h16', 'M6 13h12', 'M4 17h16'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7.5V12l3 2'],
  cake: ['M5 11h14v9H5z', 'M5 15c2.3 1.3 4.7 1.3 7 0s4.7-1.3 7 0', 'M12 11V7.5', 'M12 7.5c-1 0-1.5-.8-1.2-1.7L12 3.5l1.2 2.3c.3.9-.2 1.7-1.2 1.7z'],
  history: ['M3 12a9 9 0 1 0 3-6.7', 'M3 4v4h4', 'M12 8v4l3 2'],
  repost: ['M7 7h10l-3-3', 'M17 7v5', 'M17 17H7l3 3', 'M7 17v-5'],
  bell: ['M6 16V11a6 6 0 1 1 12 0v5l2 2H4z', 'M10 20a2 2 0 0 0 4 0'],
  belloff: ['M6 16V11a6 6 0 0 1 9.5-4.9', 'M18 11v5l2 2H8', 'M10 20a2 2 0 0 0 4 0', 'M4 4l16 16'],
  moon: ['M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'],
  plane: ['M12 2.5a1.5 1.5 0 0 1 1.5 1.5v6l7.5 4.5v2l-7.5-2.5v4.5l2 1.5v1.5L12 20l-3.5 1.5V20l2-1.5V14L3 16.5v-2l7.5-4.5V4A1.5 1.5 0 0 1 12 2.5z'],
  mail: ['M4 6h16v12H4z', 'M4 7l8 6 8-6'],
  music: ['M9 18V6l11-2v12', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M17 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  play: ['M7 5l12 7-12 7z'],
  pause: ['M8 5v14', 'M16 5v14'],
  next: ['M6 5l10 7-10 7z', 'M18 5v14'],
  prev: ['M18 5L8 12l10 7z', 'M6 5v14'],
  shuffle: ['M4 7h3c4 0 6 10 10 10h3', 'M4 17h3c1.6 0 2.8-1.6 3.9-3.4', 'M13.1 9.4C14.2 7.6 15.4 7 17 7h3', 'M18 4l3 3-3 3', 'M18 14l3 3-3 3'],
  repeat: ['M4 11V9a3 3 0 0 1 3-3h12', 'M16 3l3 3-3 3', 'M20 13v2a3 3 0 0 1-3 3H5', 'M8 21l-3-3 3-3'],
  headphones: ['M4 15v-3a8 8 0 0 1 16 0v3', 'M4 15h3v6H5a1 1 0 0 1-1-1z', 'M20 15h-3v6h2a1 1 0 0 0 1-1z'],
  flame: ['M12 21c4 0 7-3 7-7 0-5-5-7-5-11-3 2-5 5-5 8-1-1-2-2-2-4-2 2-2 4-2 7 0 4 3 7 7 7z'],
  phone: ['M5 4h3.5l1.8 4.4-2.3 1.5a11 11 0 0 0 6.1 6.1l1.5-2.3L20 15.5V19a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z'],
  video: ['M3 7h12v10H3z', 'M15 10.5l6-3.5v10l-6-3.5'],
  voicemail: ['M6.5 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M17.5 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M6.5 15.5h11'],
  micoff: ['M9 9V6a3 3 0 0 1 6 0v6a3 3 0 0 1-.6 1.8', 'M5.5 11a6.5 6.5 0 0 0 10.4 5.2', 'M12 17.5V21', 'M4 4l16 16'],
  speaker: ['M4 9h4l5-4v14l-5-4H4z', 'M16.5 8.5a5 5 0 0 1 0 7', 'M19 6a8.5 8.5 0 0 1 0 12'],
  callin: ['M19 5l-6 6', 'M13 6v5h5'],
  callout: ['M13 11l6-6', 'M14 5h5v5'],
  hash: ['M9 4L7 20', 'M17 4l-2 16', 'M4 9h16', 'M3 15h16'],
  home: ['M4 11l8-7 8 7', 'M6 10v10h12V10'],
  globe: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M3 12h18', 'M12 3c3 3 3 15 0 18', 'M12 3c-3 3-3 15 0 18'],
  verified: ['M12 3l2.3 1.7 2.8-.3 1 2.7 2.5 1.4-.6 2.8 1 2.6-2.3 1.7-.3 2.8-2.8.4L12 21l-2.3-1.7-2.8.3-1-2.7-2.5-1.4.6-2.8-1-2.6 2.3-1.7.3-2.8 2.8-.4z', 'M8.5 12l2.5 2.5 4.5-5'],
  cart: ['M3 4h2l2.4 11h10.2L20 7H6.2', 'M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z', 'M17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z'],
  truck: ['M3 6h11v10H3z', 'M14 10h4l3 3v3h-7', 'M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  gift: ['M4 10h16v10H4z', 'M3 7h18v3H3z', 'M12 7v13', 'M12 7c-2-4-6-3-5 0', 'M12 7c2-4 6-3 5 0'],
  box: ['M4 8l8-4 8 4v8l-8 4-8-4z', 'M4 8l8 4 8-4', 'M12 12v8'],
  fire: ['M12 21c4 0 7-2.7 7-6.5 0-4-3-6-4-9.5-1.5 2-2 3.5-2 5-1.5-1-2.5-3-2.5-5C7 7 5 10.5 5 14.5 5 18.3 8 21 12 21z'],
} as const;

/** 由名字生成稳定的头像底色。 */
const AVATAR_PALETTE: [string, string][] = [
  ['#dcbcab', '#b98f80'],
  ['#dccba6', '#b9a57c'],
  ['#b9c8b4', '#8fa18b'],
  ['#b3c0cf', '#8597ab'],
  ['#c7b9d0', '#9d8ca9'],
  ['#dab5ba', '#b48a92'],
  ['#adc5c7', '#7f9fa2'],
  ['#cdbfac', '#a69580'],
];

function seedIndex(seed: string): number {
  let n = 0;
  for (const ch of seed) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return n % AVATAR_PALETTE.length;
}

/** 由名字生成稳定的头像底色（纯色，用于小图标） */
export function avatarColor(seed: string): string {
  return AVATAR_PALETTE[seedIndex(seed)]![1];
}

/** 头像图片地址的缓存：同一张图在列表里反复出现时只读一次素材库 */
const urlCache = new Map<string, Promise<string | null>>();
let imageLoader: ((id: string) => Promise<string | null>) | null = null;
export function setImageLoader(fn: (id: string) => Promise<string | null>): void {
  imageLoader = fn;
}

/** 头像：有上传的图片用图片，否则是名字首字 + 柔和渐变；圆角方形（与 iOS 图标同一种圆角） */
export function avatar(name: string, size = 40, img?: string | null): HTMLElement {
  const [a, b] = AVATAR_PALETTE[seedIndex(name)]!;
  const el = h(
    'div',
    {
      class: 'sp-avatar',
      style: { width: `${size}px`, height: `${size}px`, background: `linear-gradient(145deg, ${a}, ${b})`, fontSize: `${Math.round(size * 0.42)}px`, borderRadius: `${Math.round(size * 0.28)}px` },
    },
    Array.from(name)[0] ?? '?',
  );
  if (img && imageLoader) {
    let p = urlCache.get(img);
    if (!p) {
      p = imageLoader(img);
      urlCache.set(img, p);
    }
    void p.then(url => {
      if (!url) return;
      el.textContent = '';
      el.classList.add('sp-avatar-img');
      el.style.background = `center / cover no-repeat url("${url}")`;
    });
  }
  return el;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

/** iOS 风格开关（自绘按钮，不受酒馆主题样式影响） */
export function switchEl(on: boolean, onChange: (v: boolean) => void): HTMLElement {
  const b = h('button', { class: 'sp-switch', role: 'switch', 'aria-checked': String(on) });
  b.addEventListener('click', e => {
    e.preventDefault();
    on = !on;
    b.setAttribute('aria-checked', String(on));
    onChange(on);
  });
  return b;
}

/** 长按（或右键）触发；触发后吞掉随后的那次点击 */
export function onLongPress<T extends HTMLElement>(el: T, fn: (el: T) => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | null = null;
  let fired = false;
  const cancel = () => {
    clearTimeout(timer);
    start = null;
  };
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    fired = false;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      fired = true;
      fn(el);
    }, 450);
  });
  el.addEventListener('pointermove', e => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel();
  });
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('contextmenu', e => {
    e.preventDefault();
    cancel();
    fn(el);
  });
  el.addEventListener(
    'click',
    e => {
      if (fired) {
        e.stopPropagation();
        e.preventDefault();
        fired = false;
      }
    },
    true,
  );
}

/** 给元素加长按（或右键）并返回它，方便写在 h(...) 里 */
export function longPress<T extends HTMLElement>(el: T, fn: (el: T) => void): T {
  onLongPress(el, fn);
  return el;
}
