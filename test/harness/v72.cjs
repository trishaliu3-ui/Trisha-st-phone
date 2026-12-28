// 0.72：酒馆手机端主题 / 美化主题把全局样式改得很重时，小手机不变形（开发用）
// 主题样式是自己编的“最坏情况”：全局字号行高字距、div 盒模型、输入框按钮整体改样子、图片限宽、段落大边距。
const { chromium, devices } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
const THEME = `
  body { font-size: 19px; font-family: serif; line-height: 2.1; letter-spacing: 1.5px; }
  div { box-sizing: content-box; }
  input, textarea, select, button { padding: 14px; width: 100%; border: 3px solid #c33; background: #333; color: #ff0; font-size: 22px; border-radius: 0; }
  img { max-width: 50%; filter: grayscale(1); }
  p { margin: 2em 0; }
  h1, h2, h3, h4 { font-size: 3em; }
  a { color: #c33; text-decoration: underline wavy; }
  ul, ol { padding-left: 60px; }
  label { display: block; font-size: 24px; }
`;
const LIST = [
  ['iPhone 13 竖', devices['iPhone 13']],
  ['小屏安卓 320', { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Pixel 7'].userAgent }],
  ['电脑 1280', { viewport: { width: 1280, height: 800 } }],
];
(async () => {
  const b = await chromium.launch();
  const report = [];
  let bad = 0;
  for (const [name, dev] of LIST) {
    const ctx = await b.newContext(dev);
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await serve(p);
    await p.goto('http://127.0.0.1:8765/test/harness/index.html');
    await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
    await p.addStyleTag({ content: THEME });
    await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
    await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(250);
    await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(300);
    const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
    const check = () => p.evaluate(() => {
      const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]');
      const pr = pane.getBoundingClientRect();
      const over = [];
      for (const el of pane.querySelectorAll('*')) {
        const e = el.getBoundingClientRect();
        if (!e.width || getComputedStyle(el).visibility === 'hidden') continue;
        if (el.closest('.sp-behind, [hidden], .sp-hidden')) continue;
        let sc = el.parentElement, inScroll = false;
        while (sc && sc !== pane) { const cs = getComputedStyle(sc); if (/(auto|scroll|hidden)/.test(cs.overflowX)) { inScroll = true; break; } sc = sc.parentElement; }
        if (!inScroll && (e.right > pr.right + 2 || e.left < pr.left - 2)) over.push((el.className || el.tagName).toString().slice(0, 40));
      }
      // 主题的黄色字、红框有没有染到小手机的输入框和按钮
      const leak = [...pane.querySelectorAll('input, textarea, button')].filter(x => {
        const cs = getComputedStyle(x);
        return cs.color === 'rgb(255, 255, 0)' || cs.borderTopColor === 'rgb(204, 51, 51)' && cs.borderTopWidth === '3px';
      }).map(x => (x.className || x.tagName).toString().slice(0, 30));
      return { overflow: [...new Set(over)].slice(0, 6), leak: [...new Set(leak)].slice(0, 6) };
    });
    const res = { tag: name, home: await check() };
    const file = `${out}v72-${name.replace(/\W+/g, '_')}`;
    await p.screenshot({ path: `${file}-home.png` });
    for (const app of ['messages', 'settings', 'calendar', 'wallet']) {
      const ok = await p.locator(`${M} [data-app="${app}"]`).first().click({ force: true, timeout: 2000 }).then(() => true, () => false);
      if (!ok) { res[app] = 'no icon'; continue; }
      await p.waitForTimeout(400);
      res[app] = await check();
      await p.screenshot({ path: `${file}-${app}.png` });
      await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar', { force: true }).catch(() => {});
      await p.waitForTimeout(250);
    }
    res.errs = errs;
    for (const v of Object.values(res)) if (v && typeof v === 'object' && !Array.isArray(v) && (v.overflow?.length || v.leak?.length)) bad++;
    if (errs.length) bad++;
    report.push(res);
    await ctx.close();
  }
  console.log(JSON.stringify(report, null, 1));
  console.log(bad ? `PROBLEMS ${bad}` : 'ALL OK');
  await b.close();
})();
