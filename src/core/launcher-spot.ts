/**
 * 收起后小图标的位置（3.6c）：不挡酒馆的输入框和发送按钮，不和别的浮动按钮（酒馆助手、其他小手机插件）叠在一起，
 * 窗口缩放、手机转横屏、键盘弹起时都留在看得见的地方。
 * 只算“这次画在哪”，不改你拖好的位置：挡着的东西没了，小图标回到你放的地方。
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface View {
  /** 看得见的区域（手机键盘弹起时，浏览器的 visualViewport 会变矮） */
  w: number;
  h: number;
  /** 看得见的区域顶边离页面顶边多远（键盘弹起、页面被推上去时不为 0） */
  top?: number;
  left?: number;
}

const GAP = 6;

function hit(a: Box, b: Box, gap = GAP): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

/** 小图标的大小：正方形写一个数，合上的小折叠屏（3.7）是竖长条，写宽高 */
export type Size = number | { w: number; h: number };
const dims = (s: Size) => (typeof s === 'number' ? { w: s, h: s } : s);

function clampTo(v: View, size: Size, margin: number, p: { x: number; y: number }) {
  const left = v.left ?? 0;
  const top = v.top ?? 0;
  const { w, h } = dims(size);
  const maxX = Math.max(left + margin, left + v.w - w - margin);
  const maxY = Math.max(top + margin, top + v.h - h - margin);
  return { x: Math.min(maxX, Math.max(left + margin, p.x)), y: Math.min(maxY, Math.max(top + margin, p.y)) };
}

/**
 * 小图标画在哪：先放回看得见的区域；碰到要躲的东西就挪开，挪得越少越好（先试往上、往下，再试往左、往右）。
 * 实在没地方（屏幕太小、到处是按钮）就留在放回后的位置。
 */
export function launcherSpot(want: { x: number; y: number }, size: Size, view: View, avoid: Box[], margin = 8): { x: number; y: number; moved: boolean } {
  const base = clampTo(view, size, margin, want);
  const { w: sw, h: sh } = dims(size);
  const free = (p: { x: number; y: number }) => !avoid.some(b => hit({ x: p.x, y: p.y, w: sw, h: sh }, b));
  if (free(base)) return { ...base, moved: base.x !== want.x || base.y !== want.y };
  const tries: { x: number; y: number }[] = [];
  for (const b of avoid) {
    tries.push({ x: base.x, y: b.y - sh - GAP - 1 }, { x: base.x, y: b.y + b.h + GAP + 1 }, { x: b.x - sw - GAP - 1, y: base.y }, { x: b.x + b.w + GAP + 1, y: base.y });
  }
  const cands = tries
    .map(p => clampTo(view, size, margin, p))
    .filter(free)
    .map(p => ({ p, d: Math.hypot(p.x - base.x, p.y - base.y) }))
    .sort((a, b) => a.d - b.d);
  // 一次挪不开（比如往上又碰到另一个按钮）：从最近的几个候选再挪一步
  if (!cands.length) {
    for (const t of tries.map(p => clampTo(view, size, margin, p))) {
      for (const b of avoid) {
        for (const p of [{ x: t.x, y: b.y - sh - GAP - 1 }, { x: b.x - sw - GAP - 1, y: t.y }]) {
          const c = clampTo(view, size, margin, p);
          if (free(c)) cands.push({ p: c, d: Math.hypot(c.x - base.x, c.y - base.y) });
        }
      }
    }
    cands.sort((a, b) => a.d - b.d);
  }
  const best = cands[0]?.p ?? base;
  return { ...best, moved: true };
}

/**
 * 哪些页面元素算“别的浮动按钮”：固定在屏幕上、小小一块（不超过 120×120）、看得见。
 * 输入框那一栏单独传进来，不靠这个判断。
 */
export function looksLikeFloatingButton(r: Box, style: { position: string; display: string; visibility: string; opacity: string }): boolean {
  if (style.position !== 'fixed' || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  return r.w >= 16 && r.h >= 16 && r.w <= 120 && r.h <= 120;
}
