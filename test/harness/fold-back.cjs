// 背面折叠动画逐帧截图（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.hover('#stphone-root .sp-case');
  await p.click('#stphone-root .sp-controls button[aria-label="翻面"]'); await p.waitForTimeout(600);
  const frames = async (tag) => {
    let last = 0;
    for (const t of [80, 220, 330, 440, 560, 800]) {
      await p.waitForTimeout(t - last); last = t;
      await p.screenshot({ path: `${out}${tag}-${t}.png`, clip: { x: 500, y: 0, width: 900, height: 900 } });
    }
  };
  const rect = () => p.evaluate(() => { const r = document.querySelector('#stphone-root .sp-case').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
  const r0 = await rect();
  await p.hover('#stphone-root .sp-case');
  await p.click('#stphone-root .sp-controls button[aria-label="展开"]');
  await frames('bunfold');
  const r1 = await rect();
  await p.hover('#stphone-root .sp-case');
  await p.click('#stphone-root .sp-controls button[aria-label="合上"]');
  await frames('bfold');
  const r2 = await rect();
  console.log(JSON.stringify({ r0, r1, r2, errs }));
  await b.close();
})();
