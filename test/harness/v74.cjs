// 0.74：数据安全（任务 5.3）。
// A. 彻底删除联系人：提示里有“撤销”，点了人物、联系人都回来。
// B. 删完以后有别的变化（来了新人物），撤销照样能用；回收站页最上面也能撤销。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v74.cjs <截图目录>/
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
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌', speechStyle: '短句' }, { name: '托比·莫兰', summary: '邻居', speechStyle: '慢' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const idOf = async n => Object.values((await state()).people).find(x => x.name === n)?.id;
  const linId = await idOf('林澈');
  R.imported = !!linId;

  // A. 彻底删除，再撤销
  const del = async name => {
    await p.click(L(`.sp-row >> text=${name}`), { button: 'right' });
    await p.click('#stphone-root .sp-pop button:has-text("彻底删除")');
    await p.click('#stphone-root .sp-ask-ok'); await p.waitForTimeout(250);
  };
  await del('林澈');
  R.deleted = !(await state()).people[linId];
  R.toastHasUndo = await p.locator('#stphone-root .sp-toast.sp-show .sp-toast-undo').count() === 1;
  await shot('a1-toast');
  await p.click('#stphone-root .sp-toast-undo'); await p.waitForTimeout(300);
  const s1 = await state();
  R.undoBack = !!s1.people[linId] && !!s1.contacts[linId];
  R.undoToast = (await p.locator('#stphone-root .sp-toast').textContent()).includes('已撤销');
  R.rowBack = await p.locator(L('.sp-row >> text=林澈')).count() > 0;

  // B. 连删两个，只留最后一次；回收站页最上面也能撤销
  const tobId = await idOf('托比·莫兰');
  await del('林澈');
  await del('托比·莫兰');
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); await p.click(L('.sp-home-dots button >> nth=0'), { timeout: 500 }).catch(() => {}); await p.waitForTimeout(300); };
  await homeBtn(); await homeBtn();
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(250);
  await p.click(L('>> text=回收站')); await p.waitForTimeout(400);
  R.trashRow = (await p.locator(L('.sp-trash-undo')).textContent() || '').includes('托比');
  await shot('b1-trash');
  await p.click(L('.sp-trash-undo .sp-mini-btn')); await p.waitForTimeout(400);
  const s3 = await state();
  R.onlyLast = !!s3.people[tobId] && !s3.people[linId];
  R.rowGone = await p.locator(L('.sp-trash-undo')).count() === 0;
  await shot('b1-after');
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'NO ERRORS');
  const bad = Object.entries(R).filter(([, v]) => v !== true);
  console.log(bad.length ? 'FAIL ' + bad.map(x => x[0]).join(',') : 'ALL OK');
  await b.close();
})();
