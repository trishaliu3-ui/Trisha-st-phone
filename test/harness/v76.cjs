// 0.76：情侣空间（任务 6.2c，默认关）。
// A. 设置里没开：人物资料页没有任何情侣空间的东西。
// B. 打开设置里的“情侣空间”：资料页出现“开启我们的空间”，点了确认后变成“我们的空间”入口。
// C. 空间页：没记在一起的日子时提示；每日一问回答后显示“你：……”和“TA 还没答”；存进存档。
// D. 想一起做的事：加一条、重复的加不进去、打勾、删掉。页面不溢出、没有页面错误。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v76.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const fs = require('fs');
const out = process.argv[2] || './shots/';
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同班同学', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  const openProfile = async () => {
    for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
    await p.click(L('.sp-tab:nth-child(2)')); await p.waitForTimeout(300);
    await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(400);
  };

  // A
  await openProfile();
  R.offNothing = (await p.locator(L('.sp-couple-open, .sp-couple-entry')).count()) === 0;
  await shot('a1-profile-off');

  // B
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.couple = true; });
  await p.click(L('button[aria-label="返回"]')); await p.waitForTimeout(300);
  await openProfile();
  R.openBtn = (await p.locator(L('.sp-couple-open')).count()) === 1;
  await p.click(L('.sp-couple-open')); await p.waitForTimeout(250);
  await p.click('#stphone-root .sp-ask-ok'); await p.waitForTimeout(400);
  R.entry = (await p.locator(L('.sp-couple-entry')).count()) === 1;
  R.manualSaved = (await state()).couple?.spaces?.[lin]?.manual === true;
  await shot('b1-profile-on');

  // C
  await p.click(L('.sp-couple-entry')); await p.waitForTimeout(400);
  R.noDays = (await p.locator(L('.sp-couple-days')).textContent()) === '还没记下在一起的日子';
  R.question = ((await p.locator(L('.sp-couple-q')).textContent()) || '').length > 5;
  await p.fill(L('.sp-couple-qa textarea'), '在想你');
  await p.click(L('.sp-couple-send')); await p.waitForTimeout(400);
  R.mineShown = ((await p.locator(L('.sp-couple-ans')).first().textContent()) || '').includes('在想你');
  R.waiting = (await p.locator(L('.sp-couple-qa .sp-hint >> text=还没答')).count()) === 1;
  const qa = (await state()).couple.spaces[lin].qa;
  R.qaSaved = qa.length === 1 && qa[0].mine === '在想你' && !qa[0].theirs;
  await shot('c1-qa');

  // D
  await p.fill(L('.sp-couple-wish-in'), '一起去看海');
  await p.click(L('.sp-couple-add')); await p.waitForTimeout(300);
  R.wishAdded = (await p.locator(L('.sp-couple-wishes li')).count()) === 1;
  await p.fill(L('.sp-couple-wish-in'), '一起去看海！');
  await p.click(L('.sp-couple-add')); await p.waitForTimeout(300);
  R.noDup = (await p.locator(L('.sp-couple-wishes li')).count()) === 1;
  await p.click(L('.sp-couple-check')); await p.waitForTimeout(300);
  R.checked = (await p.locator(L('.sp-couple-done')).count()) === 1 && !!(await state()).couple.spaces[lin].wishes[0].done;
  await shot('d1-wishes');
  R.noOverflow = await p.evaluate(() => { const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]'); const pr = pane.getBoundingClientRect(); return [...pane.querySelectorAll('.sp-view:not(.sp-behind) .sp-couple *')].every(el => { const e = el.getBoundingClientRect(); return !e.width || e.right <= pr.right + 2; }); });
  await p.click(L('.sp-couple-del')); await p.waitForTimeout(300);
  R.deleted = (await p.locator(L('.sp-couple-wishes li')).count()) === 0 && (await state()).couple.spaces[lin].wishes.length === 0;
  // 手机竖屏也看一眼
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
  await shot('d2-mobile');
  R.noOverflowMobile = await p.evaluate(() => { const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]'); if (!pane) return true; const pr = pane.getBoundingClientRect(); return [...pane.querySelectorAll('.sp-view:not(.sp-behind) .sp-couple *')].every(el => { const e = el.getBoundingClientRect(); return !e.width || e.right <= pr.right + 2; }); });
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  console.log(Object.values(R).every(Boolean) && !errs.length ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
