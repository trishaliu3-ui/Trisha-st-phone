// 0.75：上手（任务 5.4）。
// A. 新用户主屏幕上的“开始使用”：0/5、下一步高亮、小技巧；点“导入人物”直接到导入页；导入后“发第一条消息”写着那个人、点了直接进聊天。
// C. 点“不再显示”后，设置 → 使用说明 最下面“重新显示‘开始使用’”能叫回来。
// B. 设置 → 外观与主题 → 字号 选“特大”：手机里的字变大，固定大小的角标不变，收起的小手机不受影响；换回“标准”恢复。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v75.cjs <截图目录>/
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
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  const home = async () => { for (let i = 0; i < 3; i++) { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(250); } };

  // A. 开始使用
  R.guideShown = await p.locator(L('.sp-guide:not(.sp-hidden)')).count() === 1;
  R.count0 = (await p.locator(L('.sp-guide-count')).textContent()) === '0/5';
  R.nextIsStyle = await p.locator(L('.sp-guide-step.sp-next')).getAttribute('data-step') === 'style';
  R.tip = (await p.locator(L('.sp-guide-tip')).textContent()).includes('控制中心'); // 0 步做完时是第一条
  await shot('a1-guide');
  await p.click(L('.sp-guide-step[data-step="people"]')); await p.waitForTimeout(350);
  R.peopleGoesToImport = await p.locator(L('.sp-btn-primary >> text=开始读取')).count() === 1;
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await home();
  R.count1 = (await p.locator(L('.sp-guide-count')).textContent()) === '1/5';
  R.firstHint = (await p.locator(L('.sp-guide-step[data-step="first"] small')).textContent()).includes('林澈');
  await shot('a2-guide-after-import');
  await p.click(L('.sp-guide-step[data-step="first"]')); await p.waitForTimeout(400);
  R.firstOpensChat = await p.locator('#stphone-root .sp-view:not(.sp-behind) textarea, #stphone-root .sp-view:not(.sp-behind) .sp-chat-input').count() > 0;
  await shot('a3-chat');
  await home();

  // B. 字号
  const fs0 = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#stphone-root .sp-guide-step b')).fontSize));
  const badge0 = await p.evaluate(() => { const e = document.querySelector('#stphone-root .sp-app-name'); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; });
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(200);
  R.lookHint = (await p.locator(L('.sp-set-cat[data-cat="look"]')).textContent()).includes('字号');
  await p.click(L('.sp-set-cat[data-cat="look"]')); await p.waitForTimeout(250);
  const sel = p.locator('#stphone-root .sp-view:not(.sp-behind) .sp-set-row:has(.sp-set-label:text-is("字号")) select').first();
  R.selectThere = await sel.count() === 1;
  await sel.selectOption('xl'); await p.waitForTimeout(250);
  R.savedXl = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.textSize === 'xl');
  R.rootVar = await p.evaluate(() => document.querySelector('#stphone-root').style.getPropertyValue('--sp-ts') === '1.25');
  await shot('b1-settings-xl');
  await home();
  const fs1 = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#stphone-root .sp-guide-step b')).fontSize));
  const badge1 = await p.evaluate(() => { const e = document.querySelector('#stphone-root .sp-app-name'); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; });
  R.bigger = Math.abs(fs1 - fs0 * 1.25) < 0.2;
  R.appNameBigger = badge1 > badge0;
  // 固定行高的角标（.sp-unread 写死了 20px 行高）不跟着变
  R.badgeFixed = await p.evaluate(() => { const e = document.createElement('span'); e.className = 'sp-unread'; e.textContent = '3'; document.querySelector('#stphone-root .sp-view:not(.sp-behind)').appendChild(e); const v = parseFloat(getComputedStyle(e).fontSize); e.remove(); return v === 12; });
  // 溢出检查
  R.noOverflow = await p.evaluate(() => { const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]'); const pr = pane.getBoundingClientRect(); return [...pane.querySelectorAll('.sp-guide *')].every(el => { const e = el.getBoundingClientRect(); return !e.width || e.right <= pr.right + 2; }); });
  await shot('b2-home-xl');
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(300);
  await shot('b3-messages-xl');
  await home();
  // 换回标准
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-set-cat[data-cat="look"]')).catch(() => {}); await p.waitForTimeout(250);
  await sel.selectOption('m'); await p.waitForTimeout(250);
  R.backToM = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.textSize === undefined && document.querySelector('#stphone-root').style.getPropertyValue('--sp-ts') === '1');
  await home();
  const fs2 = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#stphone-root .sp-guide-step b')).fontSize));
  R.restored = Math.abs(fs2 - fs0) < 0.1;
  // C. 点“不再显示”以后，使用说明页最下面能重新打开
  await p.click(L('.sp-guide-x >> text=不再显示')); await p.waitForTimeout(200);
  R.hidden = await p.locator(L('.sp-guide:not(.sp-hidden)')).count() === 0;
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(200);
  // 设置会停在上次的“外观与主题”，先退回设置首页
  if (!(await p.locator(L('.sp-set-cat[data-cat="help"]')).count())) { await p.click(L('[aria-label="返回"]')); await p.waitForTimeout(300); }
  await p.click(L('.sp-set-cat[data-cat="help"]')); await p.waitForTimeout(250);
  await shot('c1-help');
  const again = p.locator('#stphone-root .sp-view:not(.sp-behind) button:has-text("重新显示“开始使用”")').first();
  R.againBtn = await again.count() === 1;
  await again.click(); await p.waitForTimeout(200);
  await home();
  R.guideBack = await p.locator(L('.sp-guide:not(.sp-hidden)')).count() === 1;
  console.log(JSON.stringify({ fs0, fs1, fs2, badge0, badge1 }));
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  console.log(Object.values(R).every(Boolean) && !errs.length ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
