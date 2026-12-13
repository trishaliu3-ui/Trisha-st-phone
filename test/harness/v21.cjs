// 0.21：主屏幕拖动排序、自定义 App、API 配置、一键样式和装扮方案排版（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(200); };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  // 长按进入编辑
  const wallet = p.locator(L('.sp-grid .sp-app[data-app="wallet"]'));
  const wb = await wallet.boundingBox();
  await p.mouse.move(wb.x + wb.width / 2, wb.y + 20); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up();
  await p.waitForTimeout(200);
  await shot('h1-editing');
  // 拖钱包到搜索后面
  const sb = await p.locator(L('.sp-grid .sp-app[data-app="search"]')).boundingBox();
  await p.mouse.move(wb.x + wb.width / 2, wb.y + 20); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(wb.x + wb.width / 2 + ((sb.x + sb.width - 6) - (wb.x + wb.width / 2)) * i / 12, wb.y + 20 + (sb.y + 20 - wb.y - 20) * i / 12);
  await p.mouse.up(); await p.waitForTimeout(250);
  // 把阅读拖进 Dock
  const rb = await p.locator(L('.sp-grid .sp-app[data-app="reader"]')).boundingBox();
  const db = await p.locator(L('.sp-dock .sp-app[data-app="settings"]')).boundingBox();
  await p.mouse.move(rb.x + rb.width / 2, rb.y + 20); await p.mouse.down();
  for (let i = 1; i <= 14; i++) await p.mouse.move(rb.x + rb.width / 2 + (db.x + db.width - 4 - rb.x - rb.width / 2) * i / 14, rb.y + 20 + (db.y + db.height / 2 - rb.y - 20) * i / 14);
  await p.mouse.up(); await p.waitForTimeout(250);
  await shot('h2-reordered');
  // 点日历改名字、图标、颜色
  await p.click(L('.sp-grid .sp-app[data-app="calendar"]'), { force: true }); await p.waitForTimeout(300);
  await p.fill(L('.sp-appedit input.sp-field'), '约会本');
  await p.press(L('.sp-appedit input.sp-field'), 'Tab');
  await p.click(L('.sp-appedit-glyph[aria-label="heart"]')); await p.waitForTimeout(100);
  await p.evaluate(sel => { const i = document.querySelector(sel + ' .sp-appedit-color input'); i.value = '#ff7aa8'; i.dispatchEvent(new Event('change')); }, M);
  await p.waitForTimeout(150);
  await shot('h3-appedit');
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-home-done')); await p.waitForTimeout(200);
  await shot('h4-home-custom');
  // 设置：装扮方案、API
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="look"]')); await p.waitForTimeout(300);
  await shot('s1-outfits');
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-set-cat[data-cat="model"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-set-add')); await p.waitForTimeout(250);
  await p.fill(L('.sp-api-edit input[placeholder^="例如：DeepSeek"]'), '小模型');
  await p.fill(L('.sp-api-edit input[placeholder^="https://"]'), 'http://127.0.0.1:8765/test/harness/fakeapi');
  await p.click(L('.sp-api-edit .sp-btn-small >> text=获取模型列表')); await p.waitForTimeout(500);
  await shot('s2-api-edit');
  await p.click(L('.sp-nav-text >> text=保存')); await p.waitForTimeout(200);
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(250);
  await shot('s3-api-list');
  // 消息设置：一键样式
  await homeBtn();
  await p.click(L('[data-app="messages"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-tab:nth-child(4)')); await p.waitForTimeout(150);
  await p.click(L('.sp-cell >> text=消息设置')); await p.waitForTimeout(250);
  await p.evaluate(sel => { const b = document.querySelector(sel + ' .sp-app-body'); const t = b.querySelector('.sp-preset-grid'); b.scrollTop = t.offsetTop - 160; }, M);
  await shot('s4-presets');
  const st = await p.evaluate(() => window.mock.extensionSettings.stphone);
  console.log(JSON.stringify({ grid: st.home.grid, dock: st.home.dock, custom: st.home.custom, api: st.api, errs }, null, 1));
  await b.close();
})();
