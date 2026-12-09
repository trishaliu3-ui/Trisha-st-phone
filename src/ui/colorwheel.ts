import { clamp, h } from './dom.ts';

/** 颜色转盘：色相 = 角度，饱和度 = 离圆心距离，下方滑条调明暗；可输入 HEX / RGB，保留最近使用的颜色。 */

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1]!, 16) : 0;
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let hh = 0;
  if (d) {
    if (max === r) hh = ((g - b) / d) % 6;
    else if (max === g) hh = (b - r) / d + 2;
    else hh = (r - g) / d + 4;
    hh *= 60;
    if (hh < 0) hh += 360;
  }
  return { h: hh, s: max ? d / max : 0, v: max };
}

export function hsvToHex(hh: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + hh / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`;
}

function parseColor(text: string): string | null {
  const t = text.trim();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t);
  if (hex) {
    const v = hex[1]!;
    return `#${v.length === 3 ? [...v].map(c => c + c).join('') : v}`.toLowerCase();
  }
  const rgb = /^(?:rgb\()?\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)?$/i.exec(t);
  if (rgb) {
    const [r, g, b] = [rgb[1], rgb[2], rgb[3]].map(x => clamp(Number(x), 0, 255));
    return `#${[r, g, b].map(x => x!.toString(16).padStart(2, '0')).join('')}`;
  }
  return null;
}

const SIZE = 180;

export interface WheelOptions {
  value: string;
  recent: string[];
  onInput: (hex: string) => void;
  /** 选定（松手、输入确认）时记入最近使用 */
  onCommit: (hex: string) => void;
}

export function colorWheel(opts: WheelOptions): HTMLElement {
  let { h: hue, s: sat, v: val } = hexToHsv(opts.value);
  const canvas = h('canvas', { class: 'sp-wheel', width: SIZE * 2, height: SIZE * 2, 'aria-label': '颜色转盘' }) as HTMLCanvasElement;
  const marker = h('span', { class: 'sp-wheel-marker' });
  const bright = h('input', { type: 'range', min: 0, max: 100, value: String(Math.round(val * 100)), class: 'sp-wheel-bright', 'aria-label': '明暗' }) as HTMLInputElement;
  const hexIn = h('input', { class: 'sp-wheel-hex', value: opts.value, maxlength: 20, 'aria-label': 'HEX 或 RGB', placeholder: '#rrggbb 或 r,g,b' }) as HTMLInputElement;
  const chip = h('span', { class: 'sp-wheel-chip' });
  const recentRow = h('div', { class: 'sp-swatches sp-wheel-recent' });

  const draw = () => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const n = SIZE * 2;
    const img = ctx.createImageData(n, n);
    const r0 = n / 2;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = x - r0;
        const dy = y - r0;
        const d = Math.hypot(dx, dy);
        const i = (y * n + x) * 4;
        if (d > r0) continue;
        const hx = hsvToHex(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, d / r0, val);
        const c = parseInt(hx.slice(1), 16);
        img.data[i] = (c >> 16) & 255;
        img.data[i + 1] = (c >> 8) & 255;
        img.data[i + 2] = c & 255;
        img.data[i + 3] = d > r0 - 1 ? Math.round((r0 - d) * 255) : 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  const sync = (fromText = false) => {
    const hex = hsvToHex(hue, sat, val);
    const a = (hue * Math.PI) / 180;
    marker.style.left = `${50 + Math.cos(a) * sat * 50}%`;
    marker.style.top = `${50 + Math.sin(a) * sat * 50}%`;
    marker.style.background = hex;
    chip.style.background = hex;
    bright.style.background = `linear-gradient(90deg, #000, ${hsvToHex(hue, sat, 1)})`;
    if (!fromText) hexIn.value = hex;
    opts.onInput(hex);
    return hex;
  };

  const pick = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const dx = (e.clientX - r.left) / r.width - 0.5;
    const dy = (e.clientY - r.top) / r.height - 0.5;
    hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    sat = clamp(Math.hypot(dx, dy) * 2, 0, 1);
    sync();
  };
  let dragging = false;
  canvas.addEventListener('pointerdown', e => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    pick(e);
    e.preventDefault();
    e.stopPropagation();
  });
  canvas.addEventListener('pointermove', e => dragging && pick(e));
  canvas.addEventListener('pointerup', () => {
    dragging = false;
    opts.onCommit(hsvToHex(hue, sat, val));
  });
  bright.addEventListener('input', () => {
    val = Number(bright.value) / 100;
    draw();
    sync();
  });
  bright.addEventListener('change', () => opts.onCommit(hsvToHex(hue, sat, val)));
  hexIn.addEventListener('change', () => {
    const c = parseColor(hexIn.value);
    if (!c) {
      hexIn.classList.add('sp-bad');
      return;
    }
    hexIn.classList.remove('sp-bad');
    ({ h: hue, s: sat, v: val } = hexToHsv(c));
    bright.value = String(Math.round(val * 100));
    draw();
    sync(true);
    opts.onCommit(c);
  });

  const renderRecent = (list: string[]) =>
    recentRow.replaceChildren(
      ...list.map(c =>
        h('button', {
          class: 'sp-swatch',
          style: { background: c },
          'aria-label': `最近使用 ${c}`,
          onclick: (e: Event) => {
            e.preventDefault();
            ({ h: hue, s: sat, v: val } = hexToHsv(c));
            bright.value = String(Math.round(val * 100));
            draw();
            sync();
            opts.onCommit(c);
          },
        }),
      ),
    );
  renderRecent(opts.recent);

  draw();
  sync();
  return h(
    'div',
    { class: 'sp-wheel-box', onclick: (e: Event) => e.stopPropagation() },
    h('div', { class: 'sp-wheel-wrap' }, canvas, marker),
    h('div', { class: 'sp-wheel-side' }, h('label', { class: 'sp-wheel-label' }, '明暗', bright), h('div', { class: 'sp-wheel-hexrow' }, chip, hexIn), opts.recent.length ? h('div', { class: 'sp-wheel-label' }, '最近使用') : null, recentRow),
  );
}
