// 5.4 字号可调：整部手机的文字一起放大缩小。
// 样式表里的字号大多写死成 px，一个个改太多、以后新写的也容易漏，
// 所以构建时（build.mjs）把 dist/style.css 里的 `font-size: 13px` 换成 `calc(13px * var(--sp-ts, 1))`，
// 手机根元素上设 --sp-ts 就能整体调。没设的地方（收起的小手机、酒馆页面）照旧是 1。
// 这个文件只用 Node 能直接跑的写法（没有 import、enum），build.mjs 直接读它。

export type TextSize = 's' | 'm' | 'l' | 'xl';

export const TEXT_SIZES: { value: TextSize; label: string; scale: number }[] = [
  { value: 's', label: '小', scale: 0.92 },
  { value: 'm', label: '标准', scale: 1 },
  { value: 'l', label: '大', scale: 1.12 },
  { value: 'xl', label: '特大', scale: 1.25 },
];

/** 设置里的字号 → 倍数；没设、写错了都按标准 */
export function textScaleOf(size: unknown): number {
  return TEXT_SIZES.find(x => x.value === size)?.scale ?? 1;
}

/** 设置里的字号 → 显示的名字 */
export function textSizeLabel(size: unknown): string {
  return TEXT_SIZES.find(x => x.value === size)?.label ?? '标准';
}

const FIXED_LINE = /line-height\s*:\s*\d*\.?\d+px/;
const PX_SIZE = /font-size\s*:\s*(\d*\.?\d+)px/g;
const BUBBLE_SIZE = /font-size\s*:\s*var\(--sp-bubble-fs\)/g;

/**
 * 把样式表里写死的字号换成跟着 --sp-ts 走的写法。
 * - 只改 `font-size: 数字px` 和气泡字号 `var(--sp-bubble-fs)`；已经是 calc、em、别的变量（阅读器、广场自己的字号）不动。
 * - 同一条规则里写了 px 行高的不动：那是固定大小的小圆点、角标（高度、行高都写死了），字放大会撑出去。
 * - `font:` 简写只用在角标上，不动。
 */
export function scaleFontSizes(css: string): string {
  return css.replace(/\{([^{}]*)\}/g, (whole, body: string) => {
    if (FIXED_LINE.test(body)) return whole;
    const next = body
      .replace(PX_SIZE, (_m, n: string) => `font-size:calc(${n}px * var(--sp-ts, 1))`)
      .replace(BUBBLE_SIZE, 'font-size:calc(var(--sp-bubble-fs) * var(--sp-ts, 1))');
    return next === body ? whole : `{${next}}`;
  });
}
