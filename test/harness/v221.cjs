// 0.22.1：主屏幕任意位置拖动、长按不松手直接拖、壳的提示不再冒到屏幕里
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  const order = () => p.evaluate(sel => ({ g: [...document.querySelectorAll(sel + ' .sp-grid .sp-app')].map(x => x.dataset.app), d: [...document.querySelectorAll(sel + ' .sp-dock .sp-app')].map(x => x.dataset.app) }), M);
  const center = async s => { const r = await p.locator(L(s)).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 3]; };
  const glide = async (from, to, steps = 16) => { for (let i = 1; i <= steps; i++) { await p.mouse.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps); await p.waitForTimeout(16); } };
  console.log('before', JSON.stringify(await order()));
  // 1. 长按不松手，直接把第一行的图标拖到最后一行
  const o0 = await order();
  const first = o0.g[0], last = o0.g[o0.g.length - 1];
  const a = await center(`.sp-grid .sp-app[data-app="${first}"]`);
  const z = await center(`.sp-grid .sp-app[data-app="${last}"]`);
  await p.mouse.move(...a); await p.mouse.down(); await p.waitForTimeout(600);
  await glide(a, [z[0] + 30, z[1]], 24);
  await p.locator('#stphone-root').screenshot({ path: out + 'd1-midDrag.png' });
  await p.mouse.up(); await p.waitForTimeout(250);
  const o1 = await order();
  console.log('after long-press drag', JSON.stringify(o1));
  console.log('ghost gone', await p.locator('.sp-app-ghost').count() === 0, 'moved to end', o1.g[o1.g.length - 1] === first);
  // 2. 编辑状态下 Dock → 格子中间
  const d0 = o1.d[0];
  const mid = o1.g[4];
  const dpos = await center(`.sp-dock .sp-app[data-app="${d0}"]`);
  const mpos = await center(`.sp-grid .sp-app[data-app="${mid}"]`);
  await p.mouse.move(...dpos); await p.mouse.down(); await glide(dpos, [mpos[0] - 25, mpos[1]]); await p.mouse.up(); await p.waitForTimeout(250);
  const o2 = await order();
  console.log('dock->grid', JSON.stringify(o2), o2.g.includes(d0));
  // 3. 格子 → Dock
  const gpos = await center(`.sp-grid .sp-app[data-app="${o2.g[1]}"]`);
  const dk = await p.locator(L('.sp-dock')).boundingBox();
  await p.mouse.move(...gpos); await p.mouse.down(); await glide(gpos, [dk.x + dk.width - 20, dk.y + dk.height / 2]); await p.mouse.up(); await p.waitForTimeout(250);
  const o3 = await order();
  console.log('grid->dock', JSON.stringify(o3), o3.d.includes(o2.g[1]));
  // 刷新后顺序保留
  const saved = await p.evaluate(() => JSON.stringify(JSON.parse(JSON.stringify(window.SillyTavern.getContext().extensionSettings)).stphone?.home ?? null));
  console.log('saved', saved);
  await p.click(L('.sp-home-done'));
  // 4. 提示：屏幕里没有、壳边上有
  await p.click(L('.sp-app[data-app="shop"]'), { force: true }); await p.waitForTimeout(600);
  const inner = await p.locator(L('.sp-app-body')).first().boundingBox();
  await p.mouse.move(inner.x + 60, inner.y + 80); await p.waitForTimeout(100);
  const t1 = await p.evaluate(() => document.querySelector('#stphone-root .sp-case').title);
  const c = await p.locator('#stphone-root .sp-case').boundingBox();
  await p.mouse.move(c.x + 3, c.y + c.height / 2); await p.waitForTimeout(100);
  const t2 = await p.evaluate(() => document.querySelector('#stphone-root .sp-case').title);
  console.log('title in screen:', JSON.stringify(t1), '| on case edge:', JSON.stringify(t2));
  const inherited = await p.evaluate(() => [...document.querySelectorAll('#stphone-root .sp-device *')].filter(e => !e.closest('[title]:not([title=""])') ? false : e.closest('[title]').classList.contains('sp-case')).length);
  console.log('elements inheriting case title:', inherited);
  console.log('errors', errs);
  await b.close();
})();
