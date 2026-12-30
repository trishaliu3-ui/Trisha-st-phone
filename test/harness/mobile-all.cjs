// 各种手机竖屏 / 横屏：铺满、不溢出、主要 App 能打开（开发用）
// 环境变量 TEXT_SIZE=s / l / xl：用那一档字号再测一遍（5.4）
const { chromium, devices } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
const LIST = [
  ['iPhone SE', devices['iPhone SE']],
  ['iPhone 13', devices['iPhone 13']],
  ['iPhone 15 Pro Max', devices['iPhone 15 Pro Max']],
  ['Pixel 7', devices['Pixel 7']],
  ['Galaxy S9+', devices['Galaxy S9+']],
  ['小屏安卓 320', { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 7'].userAgent }],
  ['折叠屏 Fold 内屏', { viewport: { width: 600, height: 760 }, deviceScaleFactor: 2.5, isMobile: true, hasTouch: true, userAgent: devices['Pixel 7'].userAgent }],
];
(async () => {
  const b = await chromium.launch();
  const report = [];
  for (const [name, dev] of LIST) {
    for (const land of [false, true]) {
      const d = { ...dev };
      if (land) d.viewport = { width: dev.viewport.height, height: dev.viewport.width };
      if (d.screen && land) d.screen = { width: dev.screen.height, height: dev.screen.width };
      const ctx = await b.newContext(d);
      const p = await ctx.newPage();
      const errs = [];
      p.on('pageerror', e => errs.push(e.message));
      await serve(p);
      await p.goto('http://127.0.0.1:8765/test/harness/index.html');
      await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
      await p.evaluate(ts => { const st = window.SillyTavern.getContext().extensionSettings.stphone; st.guideDone = true; if (ts) st.textSize = ts; }, process.env.TEXT_SIZE || '');
      await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
      await p.keyboard.press('Alt+P'); await p.waitForTimeout(250);
      await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(300);
      const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
      const check = () => p.evaluate(() => {
        const r = document.querySelector('#stphone-root');
        const rb = r.getBoundingClientRect();
        const vw = visualViewport.width, vh = visualViewport.height;
        const bad = [];
        const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]');
        const pr = pane.getBoundingClientRect();
        for (const el of pane.querySelectorAll('*')) {
          const e = el.getBoundingClientRect();
          if (!e.width || getComputedStyle(el).visibility === 'hidden') continue;
          if (el.closest('.sp-behind, [hidden], .sp-hidden')) continue;
          // 横向超出（滚动容器里的除外）
          let sc = el.parentElement, inScroll = false;
          while (sc && sc !== pane) { const cs = getComputedStyle(sc); if (/(auto|scroll|hidden)/.test(cs.overflowX)) { inScroll = true; break; } sc = sc.parentElement; }
          if (!inScroll && (e.right > pr.right + 2 || e.left < pr.left - 2)) bad.push((el.className || el.tagName).toString().slice(0, 40));
        }
        return { mobile: r.classList.contains('sp-mobile'), unfolded: r.classList.contains('sp-unfolded'), short: r.classList.contains('sp-short'), fit: Math.abs(rb.width - vw) < 2 && Math.abs(rb.height - vh) < 2, size: `${Math.round(rb.width)}x${Math.round(rb.height)} / ${vw}x${vh}`, overflow: [...new Set(bad)].slice(0, 6) };
      });
      const tag = `${name}${land ? ' 横' : ' 竖'}`;
      const res = { tag, home: await check() };
      const file = `${out}mob-${name.replace(/\W+/g, '_')}-${land ? 'L' : 'P'}`;
      await p.screenshot({ path: `${file}-home.png` });
      for (const app of ['messages', 'shop', 'music', 'dating', 'settings']) {
        const ok = await p.locator(`${M} [data-app="${app}"]`).first().click({ force: true, timeout: 2000 }).then(() => true, () => false);
        if (!ok) { res[app] = 'no icon'; continue; }
        await p.waitForTimeout(400);
        res[app] = (await check()).overflow;
        if (app === 'messages' || app === 'dating') await p.screenshot({ path: `${file}-${app}.png` });
        await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar', { force: true }).catch(() => {});
        await p.waitForTimeout(250);
      }
      res.errs = errs;
      report.push(res);
      await ctx.close();
    }
  }
  console.log(JSON.stringify(report, null, 1));
  await b.close();
})();
