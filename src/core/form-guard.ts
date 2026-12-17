// 0.50：输入框看不看得清（任务 3.2）。
// 美化主题常用 !important 改所有 input / textarea / select 的底色或字色，小手机自己的样式压不过；
// 只改了其中一个（比如只把底色改成白色），小手机深色主题下就成了白底浅字。
// 这里只做纯计算：解析浏览器算出来的颜色、叠出实际底色、算对比度、判断要不要开“输入框保护”。

export type RGBA = { r: number; g: number; b: number; a: number };

/** 解析 getComputedStyle 给出的颜色（rgb() / rgba() / #hex / transparent）。认不出返回 null。 */
export function parseColor(v: string): RGBA | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (!/^[0-9a-f]+$/.test(hex) || ![3, 4, 6, 8].includes(hex.length)) return null;
    const full = hex.length <= 4 ? hex.split('').map(x => x + x).join('') : hex;
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? n(6) / 255 : 1 };
  }
  const m = s.match(/^rgba?\(([^)]*)\)$/);
  if (!m) return null;
  const parts = (m[1] ?? '').split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (x: string, scale: number) => (x.endsWith('%') ? (parseFloat(x) / 100) * scale : parseFloat(x));
  const [r, g, b] = parts.slice(0, 3).map(x => num(x, 255));
  const a = parts[3] === undefined ? 1 : num(parts[3], 1);
  if ([r, g, b, a].some(x => x === undefined || Number.isNaN(x))) return null;
  return { r: r!, g: g!, b: b!, a: Math.max(0, Math.min(1, a)) };
}

/** 把一层颜色叠在下面的颜色上（下面的当作不透明）。 */
export function over(top: RGBA, below: RGBA): RGBA {
  const a = top.a;
  return { r: top.r * a + below.r * (1 - a), g: top.g * a + below.g * (1 - a), b: top.b * a + below.b * (1 - a), a: 1 };
}

/**
 * 从控件自己往外一层层的底色（第一个是控件自己的），叠出实际看到的底色。
 * 碰到一层是图片（壁纸、花纹）就不知道底下是什么：返回 null，这个控件不参与判断。
 * layers 里 'image' 表示这一层有背景图且没有不透明底色。
 */
export function effectiveBg(layers: (string | 'image')[], fallback: RGBA = { r: 255, g: 255, b: 255, a: 1 }): RGBA | null {
  const stack: RGBA[] = [];
  for (const l of layers) {
    if (l === 'image') return null;
    const c = parseColor(l);
    if (!c) return null;
    if (c.a === 0) continue;
    stack.push(c);
    if (c.a >= 0.999) break;
  }
  let acc = stack.length && stack[stack.length - 1]!.a >= 0.999 ? stack.pop()! : fallback;
  while (stack.length) acc = over(stack.pop()!, acc);
  return acc;
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
/** WCAG 相对亮度 */
export function luminance(c: RGBA): number {
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
}
/** WCAG 对比度（1–21） */
export function contrast(a: RGBA, b: RGBA): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/** 一个控件的取样：字色、从自己往外的底色层。 */
export type FormSample = { color: string; layers: (string | 'image')[] };

/** 低于这个对比度就算看不清。正常的浅灰提示字在 3 左右，白底浅灰字（出问题的样子）在 1.1–1.6。 */
export const MIN_CONTRAST = 2;

/** 算一个控件的对比度；底下有图片、颜色认不出时返回 null（不判断）。 */
export function sampleContrast(s: FormSample): number | null {
  const bg = effectiveBg(s.layers);
  const fgRaw = parseColor(s.color);
  if (!bg || !fgRaw) return null;
  const fg = fgRaw.a < 1 ? over(fgRaw, bg) : fgRaw;
  return contrast(fg, bg);
}

/** 有任何一个控件看不清，就该开输入框保护。返回看不清的个数。 */
export function unreadableCount(samples: FormSample[], min = MIN_CONTRAST): number {
  let n = 0;
  for (const s of samples) {
    const c = sampleContrast(s);
    if (c !== null && c < min) n++;
  }
  return n;
}
