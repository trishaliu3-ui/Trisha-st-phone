const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: process.argv[3] === 'm' ? { width: 390, height: 844 } : { width: 1400, height: 900 } });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/' + (process.argv[2] || 'index.html'));
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  await p.click(M + ' .sp-dock [data-app="settings"]'); await p.waitForTimeout(300);
  const H = await p.evaluate(sel => document.querySelector(sel + ' .sp-app-body').scrollHeight, M);
  let i = 0;
  for (let y = 0; y < H; y += 480) {
    await p.evaluate(([sel, y]) => (document.querySelector(sel + ' .sp-app-body').scrollTop = y), [M, y]);
    await p.waitForTimeout(80);
    await p.locator('#stphone-root').screenshot({ path: `/tmp/claude-0/s/406549402649/scratchpad/set-${String(i++).padStart(2, '0')}.png` });
  }
  console.log(H, i);
  await b.close();
})();
