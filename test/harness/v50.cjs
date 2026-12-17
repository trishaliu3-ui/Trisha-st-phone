// 0.50：美化主题用 !important 改输入框颜色（任务 3.2）。几种常见的“强改”写法下，小手机里的输入框都要看得清（开发用）
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v50.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';

const CASES = [
  { id: 'none', dark: true, css: '', expectGuard: false },
  { id: 'none-light', dark: false, css: '', expectGuard: false },
  // 写死白底、不管字色（深色手机就成了白底浅字）
  { id: 'white-bg', dark: true, css: 'input, textarea, select { background-color: #fff !important; }', expectGuard: true },
  // 写死浅字、不管底色（浅色手机就成了白底浅字）
  { id: 'light-text', dark: false, css: 'input, textarea, select { color: #eeeeee !important; }', expectGuard: true },
  // 用酒馆主题变量（酒馆是浅色、手机是深色）：小手机里变量换成手机配色，不用开保护
  { id: 'st-vars', dark: true, css: ':root { --SmartThemeBlurTintColor: rgba(250,250,250,0.95); --SmartThemeBodyColor: #222; } input, textarea, select { background-color: var(--SmartThemeBlurTintColor) !important; color: var(--SmartThemeBodyColor) !important; }', expectGuard: false },
  // 用 background 简写 + 写死两种颜色（成对的，本来就看得清）
  { id: 'pair', dark: true, css: 'body input, body textarea { background: #fdf6e3 !important; color: #333 !important; }', expectGuard: false },
];

async function measure(p) {
  return p.evaluate(() => {
    const parse = v => {
      const m = v.match(/rgba?\(([^)]*)\)/);
      if (!m) return null;
      const [r, g, b, a = '1'] = m[1].split(/[\s,/]+/).filter(Boolean);
      return { r: +r, g: +g, b: +b, a: +a };
    };
    const over = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
    const ch = v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const L = c => 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
    const res = [];
    for (const el of document.querySelectorAll('#stphone-root input, #stphone-root textarea, #stphone-root select')) {
      if (/checkbox|radio|range|color|file|hidden/.test(el.type) || !el.offsetParent) continue;
      const stack = [];
      let img = false;
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const cs = getComputedStyle(n);
        const c = parse(cs.backgroundColor);
        if (cs.backgroundImage !== 'none' && !(n === el && c && c.a === 1)) { img = true; break; }
        if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; }
      }
      if (img) continue;
      let bg = stack.length && stack[stack.length - 1].a === 1 ? stack.pop() : { r: 255, g: 255, b: 255, a: 1 };
      while (stack.length) bg = over(stack.pop(), bg);
      let fg = parse(getComputedStyle(el).color);
      if (fg.a < 1) fg = over(fg, bg);
      const [x, y] = [L(fg), L(bg)].sort((a, b) => b - a);
      res.push({ cls: el.className || el.tagName, k: Math.round(((x + 0.05) / (y + 0.05)) * 10) / 10 });
    }
    return { guard: document.querySelector('#stphone-root').classList.contains('sp-form-guard'), n: res.length, min: res.reduce((m, r) => Math.min(m, r.k), 99), worst: res.sort((a, b) => a.k - b.k).slice(0, 3) };
  });
}

(async () => {
  const b = await chromium.launch();
  const R = {};
  const errs = [];
  for (const c of CASES) {
    const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
    p.on('pageerror', e => errs.push(c.id + ' PAGEERR ' + e.message));
    await serve(p);
    await p.goto('http://127.0.0.1:8765/test/harness/index.html');
    await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
    await p.evaluate(dark => {
      const s = window.SillyTavern.getContext().extensionSettings.stphone;
      s.theme.dark = dark; s.guideDone = true;
      window.SillyTavern.getContext().saveSettingsDebounced();
    }, c.dark);
    await p.reload(); await p.waitForTimeout(300);
    if (c.css) await p.addStyleTag({ content: c.css });
    await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
    await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
    const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
    await p.click(M + ' .sp-dock [data-app="settings"]'); await p.waitForTimeout(300);
    await p.click(M + ' .sp-cell >> text=外观与主题'); await p.waitForTimeout(700);
    const r = { settings: await measure(p) };
    await p.locator('#stphone-root').screenshot({ path: `${out}c-${c.id}-settings.png` });
    // 心动的资料页（网名、年龄、简介、标签四个输入框）
    await p.click(M + ' .sp-nav-btn').catch(() => {}); await p.waitForTimeout(200);
    await p.click(M + ' .sp-nav-btn').catch(() => {}); await p.waitForTimeout(300);
    const dating = await p.locator(M + ' [data-app="dating"]').count();
    if (dating) {
      await p.click(M + ' [data-app="dating"]'); await p.waitForTimeout(700);
      r.dating = await measure(p);
      // 对照：拿掉保护时是什么样
      await p.evaluate(() => document.querySelector('#stphone-root').classList.remove('sp-form-guard'));
      r.datingNoGuard = (await measure(p)).min;
      await p.locator('#stphone-root').screenshot({ path: `${out}c-${c.id}-dating-noguard.png` });
      await p.evaluate(g => g && document.querySelector('#stphone-root').classList.add('sp-form-guard'), r.dating.guard);
      await p.locator('#stphone-root').screenshot({ path: `${out}c-${c.id}-dating.png` });
    }
    r.ok = (r.dating ? r.dating.guard : r.settings.guard) === c.expectGuard && [r.settings, r.dating].filter(Boolean).every(m => m.min >= 3);
    R[c.id] = r;
    await p.close();
  }
  await b.close();
  for (const [k, r] of Object.entries(R)) console.log(k, r.ok ? 'OK' : 'FAIL', '设置页最低对比度', r.settings.min, '保护', r.settings.guard, '| 心动', r.dating && r.dating.min, '保护', r.dating && r.dating.guard, '拿掉保护时', r.datingNoGuard);
  console.log(Object.values(R).every(r => r.ok) ? 'ALL OK' : 'SOME FAILED');
  console.log(errs.length ? errs.join('\n') : 'no page errors');
})();
