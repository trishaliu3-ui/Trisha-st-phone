const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(300);
  const bb = await p.locator('#stphone-root .sp-lock').boundingBox();
  const x = bb.x + bb.width / 2;
  await p.mouse.move(x, bb.y + bb.height * 0.8); await p.mouse.down();
  await p.mouse.move(x, bb.y - 120, { steps: 20 }); await p.waitForTimeout(400); await p.mouse.up();
  await p.waitForTimeout(500);
  await p.locator('#stphone-root').screenshot({ path: 'shots/sw.png' });
  console.log(await p.evaluate(() => [...document.querySelectorAll('#stphone-root .sp-pane')].map(e => e.dataset.slot + ':' + e.children.length + ':' + getComputedStyle(e).display)));
  console.log(await p.evaluate(() => document.querySelector('#stphone-root .sp-lock').className), await p.evaluate(() => [...document.querySelectorAll('#stphone-root *')].filter(e => e.scrollTop > 0).map(e => e.className + ':' + e.scrollTop)));
  await b.close();
})();
