// 0.42：不用浏览器的界面检查——表单控件（输入框、下拉框、数字框、多行框）在深色和浅色主题下都看得清。
// 读 src/ui/style.css 引用的全部样式，按顺序拼起来，检查：
// 1. 根上有 color-scheme（浅色、深色各一条），浏览器自带的下拉选项列表、日期框才会跟着变色；
// 2. option 用主题的底色和字色；
// 3. 设置页的控件（下拉框、数字框、输入框）底色和字色都用主题变量，并且压得过酒馆主题；
// 4. 任何针对表单控件的规则：写死了浅色底，就要同时写死深色字；写死了字色，就要同时写底色（否则深浅色总有一种看不清）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const base = new URL('../src/ui/', import.meta.url);
const index = readFileSync(new URL('style.css', base), 'utf8');
const files = [...index.matchAll(/@import\s+'\.\/(styles\/[^']+)'/g)].map(m => m[1] ?? '');
const css = files.map(f => readFileSync(new URL(f, base), 'utf8')).join('\n');

type Rule = { sel: string; decl: Map<string, string>; file?: string };
/** 很小的 CSS 解析：只要最内层的“选择器 { 声明 }”，@media 等外层略过。 */
function rules(src: string): Rule[] {
  const text = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  const stack: string[] = [];
  let buf = '';
  for (const ch of text) {
    if (ch === '{') { stack.push(buf.trim()); buf = ''; }
    else if (ch === '}') {
      const sel = stack.pop() ?? '';
      if (!sel.startsWith('@') && buf.trim()) {
        const decl = new Map<string, string>();
        for (const part of buf.split(';')) {
          const i = part.indexOf(':');
          if (i > 0) decl.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim());
        }
        out.push({ sel, decl });
      }
      buf = '';
    } else buf += ch;
  }
  return out;
}
const all = rules(css);

const CONTROL = /(^|[\s>+~(,])(input|select|textarea|option)\b|\.sp-(set-select|set-num|set-input|input|tf-input|rp-input|call-input|dt-input|api-select)\b/;
const LITERAL = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(white|black)\b/i;
function lum(v: string): number | null {
  const named: Record<string, string> = { white: '#ffffff', black: '#000000' };
  let s = (v.match(LITERAL)?.[0] ?? '').toLowerCase();
  s = named[s] ?? s;
  let r: number, g: number, b: number;
  if (s.startsWith('#')) {
    const h = s.length <= 5 ? s.slice(1, 4).split('').map(x => x + x).join('') : s.slice(1, 7);
    [r = 0, g = 0, b = 0] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  } else {
    const m = s.match(/[\d.]+/g);
    if (!m) return null;
    const a = m[3] === undefined ? 1 : Number(m[3]);
    if (a < 0.5) return null; // 半透明叠加，透出主题底色，不算写死
    [r = 0, g = 0, b = 0] = m.map(Number);
  }
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
const bgOf = (d: Map<string, string>) => d.get('background-color') ?? d.get('background');

test('根上有深浅两种 color-scheme', () => {
  const root = all.filter(r => r.decl.has('color-scheme'));
  assert.ok(root.some(r => /^#stphone-root$/.test(r.sel) && /light/.test(r.decl.get('color-scheme')!)), '浅色 color-scheme');
  assert.ok(root.some(r => /#stphone-root\.sp-dark$/.test(r.sel) && /dark/.test(r.decl.get('color-scheme')!)), '深色 color-scheme');
});

test('下拉选项用主题底色和字色', () => {
  const r = all.find(x => /#stphone-root option\b/.test(x.sel));
  assert.ok(r, '有 option 规则');
  assert.match(bgOf(r!.decl) ?? '', /var\(--sp-card\)/);
  assert.match(r!.decl.get('color') ?? '', /var\(--sp-text\)/);
});

test('设置页的下拉框、数字框、输入框、MVU 路径框、禁用词框：底色字色都用主题变量并压过酒馆主题', () => {
  for (const cls of ['sp-set-select', 'sp-set-num', 'sp-set-input', 'sp-ban-input', 'sp-path-field']) {
    const strong = all.filter(r => r.sel.split(',').some(s => new RegExp(`\\.${cls}$`).test(s.trim())));
    const bg = strong.find(r => /var\(--sp-/.test(bgOf(r.decl) ?? '') && /!important/.test(bgOf(r.decl)!));
    const fg = strong.find(r => /var\(--sp-/.test(r.decl.get('color') ?? '') && /!important/.test(r.decl.get('color')!));
    assert.ok(bg, `${cls} 的底色`);
    assert.ok(fg, `${cls} 的字色`);
  }
});

test('写死颜色的表单控件规则：底色和字色成对', () => {
  const bad: string[] = [];
  for (const r of all) {
    if (!CONTROL.test(r.sel) || /::?(placeholder|-(webkit|moz)-[\w-]+|before|after)/.test(r.sel)) continue;
    const bg = bgOf(r.decl);
    const fg = r.decl.get('color');
    const bgL = bg && LITERAL.test(bg) && !/var\(/.test(bg) ? lum(bg) : null;
    const fgL = fg && LITERAL.test(fg) && !/var\(/.test(fg) ? lum(fg) : null;
    if (bgL !== null && bgL > 0.6 && (fgL === null || fgL > 0.5)) bad.push(`浅色底没配深色字：${r.sel}`);
    if (fgL !== null && !bg) bad.push(`写死字色没写底色：${r.sel}`);
    if (bgL !== null && fgL !== null && Math.abs(bgL - fgL) < 0.4) bad.push(`底色字色太接近：${r.sel}`);
  }
  assert.deepEqual(bad, []);
});

test('解析器自检：能认出有问题的写法', () => {
  const sample = rules('#stphone-root .sp-set-num { background: #fff; color: #eee }\n@media (x) { #stphone-root select { color: #fff } }');
  assert.equal(sample.length, 2);
  assert.equal(lum('#fff')! > 0.9, true);
  assert.ok(CONTROL.test(sample[1]?.sel ?? ''));
});

test('小手机里把酒馆主题变量换成手机配色；看不清时的输入框保护用主题变量并带 !important', () => {
  const root = all.filter(r => r.sel === '#stphone-root' && r.decl.has('--smartthemebodycolor'));
  assert.ok(root.length, '换了 --SmartThemeBodyColor');
  assert.match(root[0]!.decl.get('--smartthemebodycolor')!, /var\(--sp-text\)/);
  assert.match(root[0]!.decl.get('--smartthemeblurtintcolor')!, /var\(--sp-card\)/);
  const guard = all.find(r => /\.sp-form-guard\b.*textarea/.test(r.sel));
  assert.ok(guard, '有输入框保护规则');
  assert.match(guard!.decl.get('background-color')!, /var\(--sp-card\)\s*!important/);
  assert.match(guard!.decl.get('color')!, /var\(--sp-text\)\s*!important/);
});
