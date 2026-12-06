// 各种手机壳材质、耳朵、挂饰的截图（开发用）
const { chromium } = require('playwright');
const out = process.argv[2] || './shots/';
const combos = [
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
  const p = await b.newPage({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: 2 });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  for (const [style, ears, charm, color, family] of combos) {
    await p.goto('http://127.0.0.1:8765/test/harness/index.html');
    await p.evaluate(([style, ears, charm, color, family]) => {
      const t = { family, caseStyle: style, caseEars: ears, charm, caseColor: color, caseThickness: style === 'plush' || style === 'jelly' ? 20 : 10, caseTransparency: style === 'clear' ? 70 : 0 };
      localStorage.setItem('harness', JSON.stringify({ chat: window.mock.chat, chatMetadata: { integrity: 'i' }, extensionSettings: { stphone: { themeRev: 2, visible: true, lockScreen: false, theme: t } } }));
    }, [style, ears, charm, color, family]);
    await p.reload();
    await p.waitForTimeout(400);
    await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
    await p.waitForTimeout(200);
    const tf = await p.evaluate(() => document.getElementById('stphone-root').style.transform);
    console.log(style, ears, charm, tf);
    const bb = await p.locator('#stphone-root .sp-case').boundingBox();
    await p.screenshot({ path: `${out}c-${style}-${ears}.png`, clip: { x: bb.x - 10, y: bb.y - 50, width: 200, height: 170 } });
    await p.screenshot({ path: `${out}d-${style}-${ears}.png`, clip: { x: bb.x - 10, y: bb.y + bb.height - 120, width: 200, height: 200 } });
  }
  console.log(errs);
  await b.close();
})();
