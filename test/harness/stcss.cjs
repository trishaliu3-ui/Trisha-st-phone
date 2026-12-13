// 加载酒馆自己的全局样式，检查手机里的控件不被染色（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/st.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  await p.click(M + ' .sp-dock [data-app="settings"]'); await p.waitForTimeout(200);
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 900), M);
  await p.locator('#stphone-root').screenshot({ path: (process.argv[2] || 'shots/') + 's1-st-settings.png' });
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 2600), M);
  await p.locator('#stphone-root').screenshot({ path: (process.argv[2] || 'shots/') + 's2-st-settings.png' });
  await b.close();
})();
