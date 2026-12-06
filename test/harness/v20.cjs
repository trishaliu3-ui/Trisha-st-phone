// 0.20：折叠方向、背面、设置分类、主题和花纹、主屏小组件（开发用）
const { chromium } = require('playwright');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await p.goto('http://127.0.0.1:8765/test/harness/' + (process.argv[3] || 'index.html'));
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const page = n => p.screenshot({ path: out + n + '.png' });
  const home = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => p.click('#stphone-root .sp-rail-home')); await p.waitForTimeout(200); };
  const ctl = async label => { await p.hover('#stphone-root .sp-case'); await p.click(`#stphone-root .sp-controls button[aria-label="${label}"]`); };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await shot('a1-home-folded');
  const box1 = await p.locator('#stphone-root .sp-case').boundingBox();
  // 设置首页
  await p.click(L('[data-app="settings"]')); await p.waitForTimeout(300);
  await shot('a2-settings-root');
  await p.click(L('.sp-set-cat[data-cat="look"]')); await p.waitForTimeout(300);
  await shot('a3-look');
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 700), M); await p.waitForTimeout(100);
  await shot('a4-look-themes');
  await p.click(L('.sp-theme-card >> text=樱花')); await p.waitForTimeout(250);
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 1300), M); await p.waitForTimeout(100);
  await shot('a5-look-patterns');
  await home();
  await shot('a6-home-sakura');
  await p.click(L('[data-app="settings"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-nav button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(200);
  await p.click(L('.sp-set-cat[data-cat="model"]')); await p.waitForTimeout(300);
  await shot('a7-model');
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(300);
  await shot('a8-data');
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-set-cat[data-cat="deco"]')); await p.waitForTimeout(300);
  await shot('a9-deco');
  // 背面（合上）
  await home();
  await ctl('翻面'); await p.waitForTimeout(500);
  await page('b1-back-folded');
  await ctl('翻面'); await p.waitForTimeout(500);
  // 折叠动画中间帧 + 展开
  await ctl('展开'); await p.waitForTimeout(250);
  await page('b2-unfolding');
  await p.waitForTimeout(700);
  const box2 = await p.locator('#stphone-root .sp-case').boundingBox();
  await page('b3-unfolded');
  await ctl('翻面'); await p.waitForTimeout(500);
  await page('b4-back-unfolded');
  await ctl('翻面'); await p.waitForTimeout(500);
  // 展开后的设置、各 App
  await p.click('#stphone-root .sp-rail-home'); await p.waitForTimeout(200);
  await p.click(L('[data-app="settings"]')); await p.waitForTimeout(400);
  await shot('c1-settings-wide');
  await p.click(L('.sp-set-cat[data-cat="case"]')); await p.waitForTimeout(300);
  await shot('c2-settings-wide-case');
  // 赛博主题
  await p.click(L('.sp-set-cat[data-cat="look"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-theme-card >> text=赛博霓虹')); await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-rail-home'); await p.waitForTimeout(300);
  await shot('c3-home-wide-cyber');
  await p.click(L('[data-app="shop"]')).catch(() => {}); await p.waitForTimeout(400);
  await shot('c4-shop-cyber');
  await p.click('#stphone-root .sp-rail-home'); await p.waitForTimeout(200);
  await ctl('合上'); await p.waitForTimeout(900);
  const box3 = await p.locator('#stphone-root .sp-case').boundingBox();
  await shot('c5-home-folded-cyber');
  console.log(JSON.stringify({ right1: Math.round(box1.x + box1.width), right2: Math.round(box2.x + box2.width), right3: Math.round(box3.x + box3.width), errs }, null, 1));
  await b.close();
})();
