// 0.15：装扮方案、翻面与公仔壳、摆件背面、折叠动画、素材库（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const path = require('path');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const caseShot = async n => {
    const bb = await p.locator('#stphone-root .sp-case').boundingBox();
    const top = Math.max(0, bb.y - 130);
    await p.screenshot({ path: out + n + '.png', clip: { x: Math.max(0, bb.x - 60), y: top, width: Math.min(1400 - Math.max(0, bb.x - 60), bb.width + 120), height: Math.min(860 - top, bb.height + 170) } });
  };
  const flipBtn = async () => { await p.hover('#stphone-root .sp-case'); await p.click('#stphone-root .sp-controls button[aria-label="翻面"]'); await p.waitForTimeout(450); };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="settings"]'));
  await p.waitForTimeout(200);
  await p.click(L('.sp-set-cat[data-cat="look"]')); await p.waitForTimeout(250);
  await p.locator('#stphone-root').screenshot({ path: out + 'o0-settings.png' });
  const sizeBefore = await p.evaluate(() => document.querySelector('#stphone-root .sp-case').getBoundingClientRect().height);
  const names = ['垂耳小狗', '奶油小熊', '果冻兔', '熊猫', '小青蛙', '小羊', '灰猫'];
  const sizes = [];
  for (const [i, n] of names.entries()) {
    await p.click(L(`.sp-outfit >> text=${n}`));
    await p.waitForTimeout(250);
    sizes.push(Math.round(await p.evaluate(() => document.querySelector('#stphone-root .sp-case').getBoundingClientRect().height)));
    if (i < 3) await caseShot(`o${i + 1}-front-${n}`);
    await flipBtn();
    await caseShot(`o${i + 1}-back-${n}`);
    await flipBtn();
  }
  // 不装壳的机身背面（夜空色）
  await p.click(L('.sp-outfit >> text=黑金皮革'));
  await flipBtn();
  await caseShot('o9-back-leather');
  await flipBtn();
  // 折叠动画中途
  await p.click(L('.sp-outfit >> text=垂耳小狗'));
  await p.hover('#stphone-root .sp-statusbar');
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)');
  await p.waitForTimeout(220);
  await p.screenshot({ path: out + 'o10-unfolding.png' });
  await p.waitForTimeout(500);
  await flipBtn();
  await p.screenshot({ path: out + 'o11-unfolded-back.png' });
  await flipBtn();
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)');
  await p.waitForTimeout(600);
  // 保存方案 + 素材库上传
  await p.click(L('.sp-outfit-add'));
  await p.locator('#stphone-root .sp-sheet input').fill('我的小狗');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary');
  await p.waitForTimeout(200);
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-cell >> text=素材库'));
  await p.waitForTimeout(200);
  await p.click(L('.sp-chip >> text=手机背面'));
  await p.waitForTimeout(100);
  p.once('filechooser', fc => fc.setFiles([path.join(__dirname, 'bg.png'), path.join(__dirname, 'bubble.png')]));
  await p.click(L('.sp-lib-add'));
  await p.waitForTimeout(800);
  await p.locator('#stphone-root').screenshot({ path: out + 'o12-library.png' });
  // 收起成摆件（显示背面）
  await p.keyboard.press('Alt+P');
  await p.waitForTimeout(400);
  await p.screenshot({ path: out + 'o13-decor.png' });
  const outfits = await p.evaluate(() => window.mock.extensionSettings.stphone.outfits.map(o => o.name));
  console.log(JSON.stringify({ sizeBefore: Math.round(sizeBefore), sizes, outfits, errs }));
  await b.close();
})();
