// 0.12：导入时区分已故/不认识、系统设置与消息设置、预览、摆件模式（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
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
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(t => window.genQueue.push(t), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([
    { name: '林澈', summary: '同桌', status: 'alive', knows: 'yes', note: '设定写明是同桌' },
    { name: '许宁', summary: '学生会学姐', status: 'alive', knows: 'unclear', note: '没交代是否认识' },
    { name: '林母', summary: '林澈的母亲', status: 'alive', knows: 'no', note: '是林澈的家人，小雨没见过' },
    { name: '沈遥', summary: '三年前失踪的学长', status: 'missing', knows: 'yes', note: '世界书写明失踪' },
    { name: '林父', summary: '已故', status: 'dead', knows: 'no', note: '世界书写明已去世' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取'));
  await p.waitForTimeout(600);
  await p.click(L('.sp-btn-plain >> text=显示已故'));
  for (const c of await p.locator(L('.sp-check')).all()) if (!(await c.isChecked())) await c.check();
  await shot('x1-import');
  await p.click(L('.sp-btn-primary >> text=添加所选'));
  await p.waitForTimeout(300);
  await shot('x2-contacts');
  // 右键彻底删除林母
  await p.click(L('.sp-row >> text=林母'), { button: 'right' });
  await p.click('#stphone-root .sp-pop button:has-text("彻底删除")');
  await p.waitForTimeout(300);
  const s1 = await state();
  // 系统设置
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.click(L('.sp-dock [data-app="settings"]'));
  await p.waitForTimeout(200);
  await shot('x3-system-settings');
  // 上传耳朵图片
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 900), M);
  await p.selectOption(L('.sp-set-row:has-text("耳朵") select'), 'bear');
  await p.waitForTimeout(100);
  await p.click(L('.sp-set-row:has-text("耳朵图片") .sp-mini-btn'));
  await p.waitForTimeout(200);
  p.once('filechooser', fc => fc.setFiles(require('path').join(__dirname, 'bubble.png')));
  await p.click('#stphone-root .sp-lib-sheet .sp-lib-add');
  await p.waitForTimeout(800);
  await p.screenshot({ path: out + 'x3b-ear-image.png' });
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 0), M);
  await p.click(L('.sp-mini-btn >> text=看看主屏'));
  await p.waitForTimeout(300);
  await shot('x4-peek-home');
  await p.click('#stphone-root .sp-peek-pill');
  await p.waitForTimeout(300);
  // 消息设置
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(4)'));
  await p.click(L('.sp-cell >> text=消息设置'));
  await p.waitForTimeout(200);
  await shot('x5-chat-settings');
  // 摆件
  await p.keyboard.press('Alt+P');
  await p.waitForTimeout(300);
  await p.screenshot({ path: out + 'x6-decor-page.png' });
  const bb = await p.locator('#stphone-root .sp-case').boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.waitForTimeout(400);
  const vis = await p.evaluate(() => window.mock.extensionSettings.stphone.visible);
  console.log(JSON.stringify({ people: Object.values(s1.people).map(x => `${x.name}:${x.status ?? ''}:${s1.contacts[x.id] ? 'C' : '-'}`), reopened: vis, errs }));
  await b.close();
})();
