// 0.50：App 改名（任务 3.3）。长按图标 → 菜单（改名 / 叫「世界书里的名字」/ 恢复 / 图标 / 编辑主屏幕）；
// 改完图标、App 标题、通知中心跟着换；长按后不松手接着拖，照样进入编辑拖图标（开发用）
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v50-names.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  // 世界书里写了这个世界的 App 名字（页面加载前就换好读世界书的接口）
  await p.addInitScript(() => {
    let st;
    Object.defineProperty(window, 'SillyTavern', {
      configurable: true,
      get: () => st,
      set: v => {
        const g = v.getContext;
        v.getContext = () => {
          const c = g();
          const orig = c.loadWorldInfo.bind(c);
          c.loadWorldInfo = async name => {
            const d = await orig(name);
            if (d) d.entries[9] = { comment: '手机', key: ['手机'], content: '城里的年轻人都用社交平台「回音」发动态，聊天软件叫鸽信。' };
            return d;
          };
          return c;
        };
        st = v;
      },
    });
  });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(500);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const R = {};
  const longPress = async sel => {
    const r = await p.locator(sel).boundingBox();
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 3); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up(); await p.waitForTimeout(300);
  };
  const menu = () => p.locator('#stphone-root .sp-pop button').allTextContents();
  // 1. 长按 Dock 里的广场：有“改名”“叫「回音」”“图标”“编辑主屏幕”，没进编辑状态
  await longPress(M + ' .sp-dock .sp-app[data-app="square"]');
  R.menu1 = await menu();
  R.editing1 = await p.locator(M + '.sp-editing, ' + M + ' .sp-editing').count();
  await p.locator('#stphone-root').screenshot({ path: out + 'n1-menu.png' });
  // 2. 点“叫「回音」”
  await p.locator('#stphone-root .sp-pop button', { hasText: '回音' }).click(); await p.waitForTimeout(300);
  R.saved1 = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.home.custom.square);
  // 3. 长按格子里的好物 → 改名 → 填“小铺”
  await longPress(M + ' .sp-grid .sp-app[data-app="shop"]');
  R.menu2 = await menu();
  await p.locator('#stphone-root .sp-pop button', { hasText: '改名' }).click(); await p.waitForTimeout(300);
  await p.locator('#stphone-root .sp-ask-input').fill('小铺');
  await p.locator('#stphone-root .sp-ask-box').screenshot({ path: out + 'n2-rename.png' });
  await p.click('#stphone-root .sp-ask-ok'); await p.waitForTimeout(400);
  R.shopLabel = await p.locator(M + ' .sp-grid .sp-app[data-app="shop"] .sp-app-name').textContent();
  await p.locator('#stphone-root').screenshot({ path: out + 'n3-home.png' });
  // 4. 打开好物：标题是“小铺”
  await p.click(M + ' .sp-grid .sp-app[data-app="shop"]'); await p.waitForTimeout(500);
  R.shopTitle = await p.locator(M + ' .sp-nav-title').first().textContent();
  await p.click(M + ' .sp-nav-btn').catch(() => {}); await p.waitForTimeout(300);
  // 5. 再长按好物：有“恢复「好物」”，点了恢复
  await longPress(M + ' .sp-grid .sp-app[data-app="shop"]');
  R.menu3 = await menu();
  await p.locator('#stphone-root .sp-pop button', { hasText: '恢复' }).click(); await p.waitForTimeout(300);
  R.shopLabelBack = await p.locator(M + ' .sp-grid .sp-app[data-app="shop"] .sp-app-name').textContent();
  // 6. 交给正文的内容里有 App 的叫法
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('generation_started', 'normal', {}, false));
  await p.waitForTimeout(200);
  R.injection = await p.evaluate(() => JSON.stringify(window.injections || []).match(/App 的叫法[^"]{0,80}/)?.[0] || null);
  // 7. 长按后不松手接着拖：进入编辑、图标换了位置
  const order = () => p.evaluate(sel => [...document.querySelectorAll(sel + ' .sp-grid .sp-app')].map(x => x.dataset.app), M);
  const o0 = await order();
  const a = await p.locator(`${M} .sp-grid .sp-app[data-app="${o0[0]}"]`).boundingBox();
  const z = await p.locator(`${M} .sp-grid .sp-app[data-app="${o0[o0.length - 1]}"]`).boundingBox();
  const from = [a.x + a.width / 2, a.y + a.height / 3];
  const to = [z.x + z.width / 2 + 30, z.y + z.height / 3];
  await p.mouse.move(...from); await p.mouse.down(); await p.waitForTimeout(600);
  for (let i = 1; i <= 24; i++) { await p.mouse.move(from[0] + (to[0] - from[0]) * i / 24, from[1] + (to[1] - from[1]) * i / 24); await p.waitForTimeout(16); }
  await p.mouse.up(); await p.waitForTimeout(300);
  const o1 = await order();
  R.dragMoved = o1[o1.length - 1] === o0[0];
  R.editingAfterDrag = await p.locator(M + ' .sp-editing, ' + M + '.sp-editing').count() > 0 || await p.evaluate(() => !!document.querySelector('#stphone-root .sp-editing'));
  R.menuGone = (await p.locator('#stphone-root .sp-pop').count()) === 0;
  await b.close();
  const ok =
    R.menu1.some(t => t.includes('改名')) && R.menu1.some(t => t.includes('回音')) && !R.editing1 &&
    R.saved1?.name === '回音' && R.shopLabel === '小铺' && R.shopTitle === '小铺' &&
    R.menu3.some(t => t.includes('恢复')) && R.shopLabelBack === '好物' && R.dragMoved && R.editingAfterDrag && R.menuGone;
  console.log(JSON.stringify(R, null, 1));
  console.log(ok ? 'ALL OK' : 'SOME FAILED');
  console.log(errs.length ? errs.join('\n') : 'no page errors');
})();
