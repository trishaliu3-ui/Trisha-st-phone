// 花纹壁纸：每种花纹画成一小块 SVG 图片，平铺出来（0.49，任务 3.1）。
// 以前用 CSS 渐变（repeating-linear-gradient 等）直接铺满整块屏幕，电脑上大屏、高分屏时每次重绘都要把整片渐变重新算一遍，
// 换花纹、滚动时会卡。小块图片只画一次，浏览器平铺时直接复用。

/** 一层平铺：宽、高、里面的图形（用 F 代表花纹颜色所在的分组） */
interface Layer {
  w: number;
  h: number;
  body: string;
}

/** 每种花纹的图形，坐标都在小块之内；越出边界的部分会被裁掉，花纹设计成首尾相接 */
const TILES: Record<string, Layer[]> = {
  // 波点：每 16px 一个小圆点
  dots: [{ w: 16, h: 16, body: '<circle cx="8" cy="8" r="1.8"/>' }],
  // 方格：每 18px 一横一竖细线
  grid: [{ w: 18, h: 18, body: '<rect width="18" height="1"/><rect width="1" height="18"/>' }],
  // 格纹布：横竖两条宽带，交叉处颜色叠深
  gingham: [{ w: 14, h: 14, body: '<rect width="14" height="7"/><rect width="7" height="14"/>' }],
  // 斜条纹：沿对角线的一条带（横着量宽 7px，每 20px 一条），右上、左下两个小角是同一条带从隔壁小块伸过来的部分
  stripe: [{ w: 20, h: 20, body: '<path d="M0 0H3.5L20 16.5V20H16.5L0 3.5Z"/><path d="M16.5 0H20V3.5Z"/><path d="M0 16.5L3.5 20H0Z"/>' }],
  // 棋盘格
  check: [{ w: 22, h: 22, body: '<rect width="11" height="11"/><rect x="11" y="11" width="11" height="11"/>' }],
  // 碎花：两朵三瓣的小花，错开摆
  floral: [
    {
      w: 42,
      h: 42,
      body: '<circle cx="8.4" cy="10.5" r="2.6"/><circle cx="10.9" cy="13" r="1.8"/><circle cx="5.9" cy="13" r="1.8"/><circle cx="29.4" cy="29.4" r="2.6"/><circle cx="31.9" cy="31.9" r="1.8"/><circle cx="26.9" cy="31.9" r="1.8"/>',
    },
  ],
  // 波浪：每块一段弧线
  wave: [{ w: 20, h: 12, body: '<circle cx="10" cy="0" r="8" fill="none" stroke="F" stroke-width="1"/>' }],
  // 星点：大小两种点，间距不同，叠起来不显得整齐
  stars: [
    { w: 37, h: 37, body: '<circle cx="18.5" cy="18.5" r="1.2"/>' },
    { w: 23, h: 23, body: '<circle cx="11.5" cy="11.5" r="0.9"/>' },
  ],
  // 回纹：粗线大格 + 细线小格
  lattice: [
    {
      w: 32,
      h: 32,
      body: '<rect width="32" height="2"/><rect width="2" height="32"/><rect y="8" width="32" height="1"/><rect y="16" width="32" height="1"/><rect y="24" width="32" height="1"/><rect x="8" width="1" height="32"/><rect x="16" width="1" height="32"/><rect x="24" width="1" height="32"/>',
    },
  ],
  // 纸纹：细密的横纹和稀疏的竖纹
  paper: [{ w: 7, h: 3, body: '<rect width="7" height="1"/><rect x="2" width="1" height="3"/>' }],
};

/** 有画好的小块的花纹 */
export const TILE_IDS = Object.keys(TILES);

export interface PatternTile {
  /** CSS background-image 的值；没有花纹时是 none */
  image: string;
  /** CSS background-size 的值 */
  size: string;
}

const NONE: PatternTile = { image: 'none', size: 'auto' };

/** 颜色只留安全的字符（颜色值来自主题变量，按理只有 #、字母、数字、括号、逗号、点、空格、百分号） */
function safeColor(color: string): string {
  const c = color.trim();
  return /^[#a-zA-Z0-9(),.\s%-]+$/.test(c) && c.length < 64 ? c : '#888888';
}

/**
 * 花纹的平铺图片。
 * @param id 花纹（PATTERNS 里的 id）
 * @param color 花纹颜色（一般是主题文字色）
 * @param strength 浓淡，百分比 0–100
 */
export function patternTile(id: string | undefined, color: string, strength: number): PatternTile {
  const layers = id ? TILES[id] : undefined;
  if (!layers) return NONE;
  const c = safeColor(color);
  const a = Math.round(Math.min(100, Math.max(0, Number.isFinite(strength) ? strength : 18))) / 100;
  const urls = layers.map(l => {
    const body = l.body.replaceAll('"F"', `"${c}"`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${l.w}" height="${l.h}" viewBox="0 0 ${l.w} ${l.h}"><g fill="${c}" fill-opacity="${a}" stroke-opacity="${a}">${body}</g></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  });
  return { image: urls.join(', '), size: layers.map(l => `${l.w}px ${l.h}px`).join(', ') };
}

/**
 * 连续很快地点几下只算最后一次：返回的函数每次调用都会推迟执行，停下 wait 毫秒后才真正跑一次（用最后一次的参数）。
 * flush() 立刻执行还没跑的那次（关掉设置页时用）。
 */
export function lastOnly<A extends unknown[]>(fn: (...args: A) => void, wait: number, timers: { set: (f: () => void, ms: number) => unknown; clear: (h: unknown) => void } = { set: (f, ms) => setTimeout(f, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) }) {
  let handle: unknown = null;
  let pending: A | null = null;
  const run = () => {
    handle = null;
    const args = pending;
    pending = null;
    if (args) fn(...args);
  };
  const call = (...args: A) => {
    pending = args;
    if (handle !== null) timers.clear(handle);
    handle = timers.set(run, wait);
  };
  call.flush = () => {
    if (handle !== null) timers.clear(handle);
    run();
  };
  return call;
}
