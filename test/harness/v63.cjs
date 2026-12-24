// 0.63：消息补充功能（任务 4.8）——发朋友圈选“谁可以看”（部分可见 / 不给谁看）和“提醒谁看”；
// 动态下面那行小字；给模型的提示词里写清谁看得到、提醒了谁；看不到的人点赞被拒；
// 我的资料里“朋友查看范围”；聊天“＋”里共享实时位置（卡片、结束共享、给模型的描述）；窄屏不溢出
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v63.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const upd = ps => '<stphone_update>' + JSON.stringify({ v: 1, proposals: ps }) + '</stphone_update>';
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([
    { name: '林澈', summary: '同班同学，篮球队', speechStyle: '短句' },
    { name: '苏晚', summary: '隔壁班的，爱八卦', speechStyle: '话多' },
    { name: '周屿', summary: '学长', speechStyle: '冷淡' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const id = n => Object.values(st0.people).find(x => x.name === n).id;
  const lin = id('林澈'), su = id('苏晚'), zhou = id('周屿');

  // 1. 朋友圈：发一条“部分可见”（林澈、苏晚），提醒林澈
  await p.click(L('.sp-tab:nth-child(3)')); await p.waitForTimeout(300);
  await p.click(L('.sp-cell >> text=朋友圈')); await p.waitForTimeout(500);
  await p.click(L('button[aria-label="发朋友圈"]')); await p.waitForTimeout(300);
  const S = '#stphone-root .sp-mscope-sheet';
  R.segs = await p.locator(`${S} .sp-seg-btn`).allInnerTexts();
  R.listHiddenAtFirst = await p.locator(`${S} .sp-mscope-list >> nth=0`).isHidden();
  await p.fill(`${S} textarea`, '今天的晚霞');
  await p.click(`${S} .sp-seg-btn >> text=部分可见`); await p.waitForTimeout(150);
  await p.click(`${S} .sp-mscope-list >> nth=0 >> .sp-mscope-row >> text=林澈`);
  await p.click(`${S} .sp-mscope-list >> nth=0 >> .sp-mscope-row >> text=苏晚`);
  await p.click(`${S} .sp-mscope-toggle`); await p.waitForTimeout(150);
  R.remindChoices = (await p.locator(`${S} .sp-mscope-list >> nth=1 >> .sp-mscope-row`).allInnerTexts()).map(t => t.split('\n').pop());
  await p.click(`${S} .sp-mscope-list >> nth=1 >> .sp-mscope-row >> text=林澈`);
  R.remindVal = await p.locator(`${S} .sp-mscope-toggle .sp-cell-val`).innerText();
  await shot('a1-compose');
  await p.click(`${S} .sp-btn-primary`); await p.waitForTimeout(300);
  const st1 = await state();
  const post = st1.events.find(e => e.type === 'moment.post' && e.actor === 'user');
  R.payload = post && [post.payload.visibility, (post.payload.scope || []).length, post.payload.remind];
  R.scopeText = await p.locator(L('.sp-moment-scope')).first().innerText();
  await shot('a2-moment');
  // 等自动回应（模型那边会收到提示词）
  await p.waitForTimeout(3500);
  const users = await p.evaluate(() => (window.prompts || []).join('\n'));
  R.promptScope = users.includes('只有 林澈、苏晚 看得到');
  R.promptRemind = /提醒了 林澈 来看/.test(users);
  const sysAll = await p.evaluate(() => (window.systems || []).join('\n'));
  R.rule = sysAll.includes('朋友圈的“谁可以看”');

  // 2. 我的资料：朋友查看范围
  const home = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(400); };
  await home();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(300);
  for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
  await p.click(L('.sp-tab:nth-child(4)')); await p.waitForTimeout(300);
  await p.click(L('.sp-me-card, .sp-me-text')).catch(() => {}); await p.waitForTimeout(400);
  R.rangeCell = await p.locator('#stphone-root .sp-me-range').count();
  if (R.rangeCell) {
    await p.click('#stphone-root .sp-me-range'); await p.waitForTimeout(300);
    await p.click('#stphone-root .sp-choose-opt >> text=最近三天'); await p.waitForTimeout(300);
    R.rangeVal = await p.locator('#stphone-root .sp-me-range .sp-cell-val').innerText();
    R.rangeSaved = (await state()).me?.momentRange;
    await shot('b1-range');
  }

  // 3. 聊天“＋”→ 位置 → 勾上“共享实时位置”：卡片“共享中”、给模型的提示词里写着；点“结束共享”
  await queue(upd([{ ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-09', time: '18:00', basis: '' }]));
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '放学' });
    window.mock.chat.push({ name: '旁白', is_user: false, swipe_id: 0, mes: '傍晚六点，放学了。' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1500);
  await home();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(300);
  for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
  await p.click(L('.sp-tab:nth-child(2)')); await p.waitForTimeout(300);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(400);
  await p.click(L('.sp-prof-act >> text=发消息')); await p.waitForTimeout(400);
  await p.click(L('.sp-plus')); await p.waitForTimeout(200);
  await p.click(L('.sp-tool >> text=位置')); await p.waitForTimeout(300);
  R.liveCheck = await p.locator('#stphone-root .sp-sheet .sp-check-row').innerText();
  await p.fill('#stphone-root .sp-sheet input.sp-field', '学校东门');
  await p.click('#stphone-root .sp-sheet .sp-check');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary'); await p.waitForTimeout(600);
  R.liveCard = await p.locator(L('.sp-loc-live.sp-on .sp-loc-sub')).innerText().catch(() => '');
  await shot('c1-live');
  await p.waitForTimeout(3000);
  const users2 = await p.evaluate(() => (window.prompts || []).join('\n'));
  R.livePrompt = /正在和 林澈 共享实时位置.*学校东门/.test(users2);
  await p.click(L('.sp-loc-stop')); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-ask-ok'); await p.waitForTimeout(500);
  R.liveEnded = await p.locator(L('.sp-loc-live .sp-loc-sub')).innerText().catch(() => '');
  R.stopLine = (await p.locator(M).innerText()).includes('你结束了实时位置共享');
  await shot('c2-live-ended');

  // 4. 窄屏
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(400);
  R.narrowOverflow = await p.evaluate(() => { const r = document.querySelector('#stphone-root .sp-phone, #stphone-root'); const b = r.getBoundingClientRect(); return b.right > window.innerWidth + 1; });

  console.log(JSON.stringify(R, null, 1));
  const ok = R.segs.join() === '公开,私密,部分可见,不给谁看' && R.listHiddenAtFirst && R.remindChoices.join() === '林澈,苏晚' && R.remindVal === '林澈'
    && R.payload && R.payload[0] === 'only' && R.payload[1] === 2 && R.payload[2] && R.payload[2][0] === lin
    && /部分可见：林澈、苏晚/.test(R.scopeText) && /提醒了 林澈/.test(R.scopeText)
    && R.promptScope && R.promptRemind && R.rule
    && R.rangeCell && R.rangeVal === '最近三天' && R.rangeSaved === '3d'
    && /共享实时位置/.test(R.liveCheck) && /实时位置共享中/.test(R.liveCard) && R.livePrompt && R.liveEnded === '实时位置共享已结束' && R.stopLine && !R.narrowOverflow;
  console.log(errs.length ? errs.join('\n') : '(no page errors)');
  console.log(ok && !errs.length ? 'V63 OK' : 'V63 FAIL');
  await b.close();
})();
