/** 手机壳挂饰：原创的简单矢量图，挂点在顶部中间 (40, 0)。 */
const NS = 'http://www.w3.org/2000/svg';

type Attrs = Record<string, string | number>;
function el(tag: string, attrs: Attrs, ...children: SVGElement[]): SVGElement {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  n.append(...children);
  return n;
}

function cord(color: string, len: number): SVGElement {
  return el('path', { d: `M40 0 C30 ${len * 0.3} 50 ${len * 0.6} 40 ${len}`, stroke: color, 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' });
}

const DRAW: Record<string, (c: string) => SVGElement[]> = {
  strap: c => [
    el('path', { d: 'M40 0 C22 30 22 70 40 92 C58 70 58 30 40 0', stroke: c, 'stroke-width': 4, fill: 'none' }),
    el('circle', { cx: 40, cy: 98, r: 8, fill: '#fff', stroke: c, 'stroke-width': 2 }),
    el('path', { d: 'M34 106 L30 140 M40 106 L40 144 M46 106 L50 140', stroke: c, 'stroke-width': 3, 'stroke-linecap': 'round' }),
  ],
  chain: c => {
    const links: SVGElement[] = [];
    for (let i = 0; i < 6; i++) {
      links.push(
        el('ellipse', {
          cx: 40,
          cy: 8 + i * 15,
          rx: i % 2 ? 3 : 6,
          ry: 9,
          fill: 'none',
          stroke: '#c9ccd3',
          'stroke-width': 2.5,
        }),
      );
    }
    links.push(el('path', { d: 'M40 140 C14 118 22 96 40 108 C58 96 66 118 40 140 Z', fill: c, stroke: '#fff', 'stroke-width': 2 }));
    return links;
  },
  pearl: c => {
    const beads: SVGElement[] = [];
    for (let i = 0; i < 9; i++) {
      const y = 6 + i * 12;
      const x = 40 + Math.sin(i * 0.7) * 6;
      beads.push(el('circle', { cx: x, cy: y, r: 5.5, fill: '#fbf8f3', stroke: '#e3dccf', 'stroke-width': 1 }));
      beads.push(el('circle', { cx: x - 1.8, cy: y - 1.8, r: 1.5, fill: '#fff' }));
    }
    beads.push(el('path', { d: 'M40 122 L26 112 L26 132 Z M40 122 L54 112 L54 132 Z', fill: c }));
    beads.push(el('circle', { cx: 40, cy: 122, r: 4, fill: c }));
    return beads;
  },
  star: c => [
    cord('#d6c7b2', 84),
    el('path', { d: 'M40 84 L48 104 L69 105 L52 118 L58 139 L40 127 L22 139 L28 118 L11 105 L32 104 Z', fill: c, stroke: '#fff', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
  ],
  bear: c => [
    cord('#d6c7b2', 80),
    el('circle', { cx: 25, cy: 92, r: 9, fill: c }),
    el('circle', { cx: 55, cy: 92, r: 9, fill: c }),
    el('circle', { cx: 40, cy: 110, r: 24, fill: c }),
    el('ellipse', { cx: 40, cy: 117, rx: 10, ry: 8, fill: '#fff', opacity: 0.85 }),
    el('circle', { cx: 32, cy: 106, r: 2.5, fill: '#3a2a20' }),
    el('circle', { cx: 48, cy: 106, r: 2.5, fill: '#3a2a20' }),
    el('ellipse', { cx: 40, cy: 114, rx: 3, ry: 2, fill: '#3a2a20' }),
  ],
};

export function charmSvg(kind: string, color: string): SVGElement {
  const draw = DRAW[kind] ?? DRAW.strap!;
  return el('svg', { viewBox: '0 0 80 160', width: 80, height: 160 }, ...draw(color));
}

export const CHARMS: { label: string; value: 'none' | 'strap' | 'chain' | 'pearl' | 'star' | 'bear' }[] = [
  { label: '无', value: 'none' },
  { label: '挂绳流苏', value: 'strap' },
  { label: '链子爱心', value: 'chain' },
  { label: '珍珠串', value: 'pearl' },
  { label: '星星', value: 'star' },
  { label: '小熊', value: 'bear' },
];
