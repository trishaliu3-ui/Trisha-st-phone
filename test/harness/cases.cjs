// 各种手机壳材质、耳朵、挂饰的截图（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
const combos = [
  ['plush', 'bear', 'none', '#e9d8c4', 'porcelain', { plushHead: true, plushPaws: true, plushTail: true }],
  ['plush', 'bunny', 'none', '#f4f0ea', 'porcelain', { plushHead: true, plushPaws: true }],
  ['jelly', 'cat', 'none', '#cfd8e6', 'porcelain', { plushHead: true }],
  ['plush', 'bear', 'bear', '#c9a98a', 'porcelain', { earScale: 1.4 }],
  ['solid', 'bunny', 'none', '#e8d5d0', 'porcelain', { earScale: 0.8, plushTail: true }],
  ['plush', 'bear', 'strap', '#e9d8c4', 'porcelain', { plushHead: true, plushPaws: true, decor: true }],
  ['solid', 'none', 'none', '#ece7df', 'porcelain'],
  ['frosted', 'none', 'none', '#b9c1b5', 'porcelain'],
  ['clear', 'none', 'strap', '#ffffff', 'porcelain'],
  ['leather', 'none', 'chain', '#1d1b1a', 'noir'],
  ['fabric', 'none', 'none', '#c8b9ad', 'morandi'],
  ['plush', 'bear', 'bear', '#e9d8c4', 'porcelain'],
  ['jelly', 'bunny', 'star', '#f2b8c6', 'porcelain'],
  ['solid', 'cat', 'pearl', '#aab3bd', 'morandi'],
];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  let n = 0;
  for (const [style, ears, charm, color, family, extra = {}] of combos) {
    n++;
    await serve(p);
    await p.goto('http://127.0.0.1:8765/test/harness/index.html');
    await p.evaluate(([style, ears, charm, color, family, extra]) => {
      const { decor, ...rest } = extra;
      const t = { family, caseStyle: style, caseEars: ears, charm, caseColor: color, caseThickness: style === 'plush' || style === 'jelly' ? 20 : 10, caseTransparency: style === 'clear' ? 70 : 0, ...rest };
      localStorage.setItem('harness', JSON.stringify({ chat: window.mock.chat, chatMetadata: { integrity: 'i' }, extensionSettings: { stphone: { themeRev: 2, visible: !decor, idle: 'decor', lockScreen: false, theme: t } } }));
    }, [style, ears, charm, color, family, extra]);
    await p.reload();
    await p.waitForTimeout(400);
    await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
    await p.waitForTimeout(200);
    const tf = await p.evaluate(() => document.getElementById('stphone-root').style.transform);
    console.log(style, ears, charm, tf);
    const bb = await p.locator('#stphone-root .sp-case').boundingBox();
    const top = Math.max(0, bb.y - bb.width * 0.75);
    await p.screenshot({ path: `${out}k${n}-${style}-${ears}.png`, clip: { x: Math.max(0, bb.x - 40), y: top, width: Math.min(1400 - Math.max(0, bb.x - 40), bb.width + 80), height: Math.min(860 - top, bb.y + bb.height + 40 - top) } });
    if (n > 6) break;
  }
  console.log(errs);
  await b.close();
})();
