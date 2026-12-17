// 0.49：花纹、条纹壁纸切换（任务 3.1）：量切换时重绘、保存的次数和耗时；连续点只算最后一次（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  // 正文很长时（电脑上常见），改页面根上的变量会让整页重算样式
  await p.evaluate(() => {
    for (let i = 0; i < 400; i++) window.mock.chat.push({ name: i % 2 ? '我' : '旁白', is_user: !!(i % 2), mes: '这是一段很长的正文。'.repeat(30) });
    window.renderChat && window.renderChat();
  });
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  await p.click(M + ' .sp-dock [data-app="settings"]'); await p.waitForTimeout(300);
  await p.click(M + ' .sp-cell >> text=外观与主题'); await p.waitForTimeout(300);
  await p.locator(M + ' .sp-pattern-grid').scrollIntoViewIfNeeded();
  // 计数：保存、页面根上写变量
  await p.evaluate(() => {
    window.__cnt = { save: 0, rootVar: 0, phoneStyle: 0 };
    const si = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === 'harness') window.__cnt.save++; return si.call(this, k, v); };
    new MutationObserver(ms => (window.__cnt.phoneStyle += ms.length)).observe(document.querySelector('#stphone-root'), { attributes: true, attributeFilter: ['style'] });
    const de = document.documentElement.style;
    const sp = de.setProperty.bind(de);
    de.setProperty = (k, v, pr) => { window.__cnt.rootVar++; sp(k, v, pr); };
  });
  const R = {};
  const ids = await p.locator(M + ' .sp-pattern').evaluateAll(els => els.map(e => e.dataset.pattern));
  R.ids = ids;
  // 一个个点，每次量从点下去到下一帧画完的时间
  R.each = {};
  for (const id of ids) {
    const ms = await p.evaluate(sel => new Promise(res => {
      const el = document.querySelector(sel);
      const t0 = performance.now();
      el.click();
      requestAnimationFrame(() => requestAnimationFrame(() => res(Math.round(performance.now() - t0))));
    }), `${M} .sp-pattern[data-pattern="${id}"]`);
    await p.waitForTimeout(250);
    R.each[id] = ms;
  }
  await p.waitForTimeout(800);
  R.countsAfterAll = await p.evaluate(() => ({ ...window.__cnt }));
  // 连着快速点 8 下：只算最后一次
  await p.evaluate(() => { window.__cnt.save = 0; window.__cnt.rootVar = 0; window.__cnt.phoneStyle = 0; });
  const seq = ['stripe', 'dots', 'gingham', 'paper', 'grid', 'wave', 'check', 'stripe'];
  for (const id of seq) await p.evaluate(sel => document.querySelector(sel).click(), `${M} .sp-pattern[data-pattern="${id}"]`);
  await p.waitForTimeout(1000);
  R.rapid = await p.evaluate(() => ({ ...window.__cnt }));
  R.saved = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.theme.pattern);
  R.onBtn = await p.locator(M + ' .sp-pattern.sp-on').getAttribute('data-pattern');
  R.wallVar = await p.evaluate(() => document.querySelector('#stphone-root').style.getPropertyValue('--sp-pat-w').slice(0, 60));
  await p.locator('#stphone-root').screenshot({ path: out + 'b1-stripe.png' });
  // 壁纸色块连着点 6 下：只重画一次、只保存一次，设置页不重建
  const sw = M + ' .sp-section-title:text-is("壁纸") + .sp-set-group .sp-swatch';
  R.wallSwatches = await p.locator(sw).count();
  if (R.wallSwatches) {
    await p.evaluate(() => { window.__cnt.save = 0; window.__cnt.phoneStyle = 0; window.__mark = document.querySelector('#stphone-root .sp-pattern-grid'); });
    const handles = await p.locator(sw).elementHandles();
    for (let i = 0; i < 6; i++) await handles[i].evaluate(e => e.click());
    await p.waitForTimeout(1000);
    R.wallRapid = await p.evaluate(() => ({ ...window.__cnt, samePage: document.querySelector('#stphone-root .sp-pattern-grid') === window.__mark }));
    R.wallSaved = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.theme.wallpaper.slice(0, 40));
  }
  // 回主屏幕看斜条纹铺满的样子（看有没有接缝）
  await p.click(M + ' .sp-nav-btn').catch(() => {}); await p.waitForTimeout(200);
  await p.click(M + ' .sp-nav-btn').catch(() => {}); await p.waitForTimeout(300);
  await p.locator('#stphone-root').screenshot({ path: out + 'b2-home-stripe.png' });
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  await b.close();
})();
