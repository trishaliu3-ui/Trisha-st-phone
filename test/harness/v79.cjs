// 0.79：只玩手机（任务 6.5）。
// A. 没设过时控制中心有“只玩手机”开关（关着）、有“从正文更新”、没有“让时间过去”。
// B. 点开：设置存成 phone，“从正文更新”不见了，出现“让时间过去”一排按钮（早上有“到晚上”）。
// C. 点“3 小时”：存档多一条带 skip 的手动时间；先跳到早上再跳 3 小时；常主动找你的林澈被请来发消息，提示词里写着“3 小时过去了”；林澈的消息进了手机。
// D. 回复方式是“跟正文一起”时，只玩手机下你发的私聊照样自动回。
// E. 切回联动正文；390 宽手机控制中心不溢出；没有页面错误。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v79.cjs <截图目录>/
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
  const sett = () => p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone);
  const has = sel => p.locator(sel).count().then(n => n > 0);
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同班同学', speechStyle: '短句', online: { initiative: '常主动找你', sleep: '23:30-07:30' } }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const lin = Object.values((await state()).people).find(x => x.name === '林澈').id;
  const sb = async () => p.locator('#stphone-root .sp-statusbar').boundingBox();
  const openCc = async () => { if (await has('#stphone-root .sp-cc.sp-show')) return; const r = await sb(); await p.mouse.click(r.x + r.width * 0.9, r.y + r.height / 2); await p.waitForTimeout(350); };
  const closeCc = async () => { if (await has('#stphone-root .sp-cc.sp-show')) { await p.keyboard.press('Escape'); await p.waitForTimeout(300); } };

  // A
  await openCc();
  R.tileOff = (await p.getAttribute('#stphone-root .sp-cc-tile[data-cc="mode"]', 'aria-pressed')) === 'false';
  R.extractThere = await has('#stphone-root .sp-cc-tile[data-cc="extract"]');
  R.noSkipRow = !(await has('#stphone-root .sp-cc-skip'));

  // B
  await p.click('#stphone-root .sp-cc-tile[data-cc="mode"]'); await p.waitForTimeout(300);
  R.saved = (await sett()).playMode === 'phone';
  R.tileOn = (await p.getAttribute('#stphone-root .sp-cc-tile[data-cc="mode"]', 'aria-pressed')) === 'true';
  R.extractGone = !(await has('#stphone-root .sp-cc-tile[data-cc="extract"]'));
  R.skipBtns = (await p.$$eval('#stphone-root .sp-cc-skip-btn', xs => xs.map(x => x.dataset.skip))).includes('morning');
  // 先跳到早上 8 点（骰子大，谁都不来，不调用模型）：从此有了剧情时间
  const n00 = await p.evaluate(() => window.prompts.length);
  await p.evaluate(() => { window.__rnd = Math.random; Math.random = () => 0.99; });
  await p.click('#stphone-root .sp-cc-skip-btn[data-skip="morning"]'); await p.waitForTimeout(800);
  await p.evaluate(() => { Math.random = window.__rnd; });
  R.morningQuiet = (await p.evaluate(() => window.prompts.length)) === n00;
  R.skipOk = JSON.stringify(await p.$$eval('#stphone-root .sp-cc-skip-btn', xs => xs.map(x => x.dataset.skip))) === JSON.stringify(['m15', 'h1', 'h3', 'evening', 'morning']);
  R.morningTime = ((await p.locator('#stphone-root .sp-cc-time').textContent()) || '').includes('08:00');
  await shot('b1-cc-phone-only');

  // C
  const n0 = await p.evaluate(() => window.prompts.length);
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '刚下课，食堂今天有糖醋排骨' } }] }) + '</stphone_update>');
  await p.evaluate(() => { window.__rnd = Math.random; Math.random = () => 0.05; });
  await p.click('#stphone-root .sp-cc-skip-btn[data-skip="h3"]'); await p.waitForTimeout(2500);
  await p.evaluate(() => { Math.random = window.__rnd; });
  const st1 = await state();
  const sk = st1.events.filter(e => e.type === 'clock.set' && e.payload.skip !== undefined);
  R.skipEvent = sk.length === 2 && sk[1].payload.minutes - sk[1].payload.skip === 180;
  const pr = (await p.evaluate(n => window.prompts.slice(n), n0)).join('\n');
  R.nudge = pr.includes('3 小时过去了') && pr.includes('林澈这会儿有空');
  R.dmIn = st1.events.some(e => e.type === 'dm.send' && e.actor === lin && (e.payload.text || '').includes('糖醋排骨'));
  R.ccTime = ((await p.locator('#stphone-root .sp-cc-time').textContent()) || '').includes('11:00');

  // D
  await closeCc();
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.replyMode = 'story'; });
  for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(300);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(400);
  const n1 = await p.evaluate(() => window.prompts.length);
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '给你留了一块' } }] }) + '</stphone_update>');
  await p.fill(L('.sp-input textarea, textarea.sp-input, .sp-compose textarea'), '真的假的');
  await p.keyboard.press('Enter'); await p.waitForTimeout(3500);
  R.autoReply = (await p.evaluate(() => window.prompts.length)) > n1 && (await state()).events.some(e => e.type === 'dm.send' && e.actor === lin && (e.payload.text || '').includes('留了一块'));
  await shot('d1-chat');

  // E
  await openCc();
  await p.click('#stphone-root .sp-cc-tile[data-cc="mode"]'); await p.waitForTimeout(300);
  R.backToStory = (await sett()).playMode === 'story' && (await has('#stphone-root .sp-cc-tile[data-cc="extract"]')) && !(await has('#stphone-root .sp-cc-skip'));
  await p.click('#stphone-root .sp-cc-tile[data-cc="mode"]'); await p.waitForTimeout(300);
  await closeCc();
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(500);
  await openCc();
  await shot('e1-mobile-cc');
  R.noOverflowMobile = await p.evaluate(() => { const row = document.querySelector('#stphone-root .sp-cc-skip'); if (!row) return false; const pr = document.querySelector('#stphone-root .sp-cc-panel').getBoundingClientRect(); return [...row.querySelectorAll('*')].every(el => { const e = el.getBoundingClientRect(); return !e.width || (e.right <= pr.right + 2 && e.left >= pr.left - 2); }); });
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  console.log(Object.values(R).every(Boolean) && !errs.length ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
