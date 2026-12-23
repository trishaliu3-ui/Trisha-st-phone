// 0.61：人物会手滑（任务 4.6）——打错字：先显示打错的、几秒后撤回再发改好的；
// 打了字没发：“对方正在输入…”一会儿后消失、聊天里不多东西；深夜发的朋友圈第二天睡醒删掉；设置里有开关（开发用）
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v61.cjs <截图目录>/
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
  const story = (mes) => p.evaluate(async (mes) => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '旁白', is_user: false, swipe_id: 0, mes });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, mes);
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.humanSlips = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([
    { name: '林澈', summary: '同班同学，打字快', speechStyle: '短句' },
    { name: '周屿', summary: '林澈的发小，有话不直说', speechStyle: '吞吞吐吐' },
    { name: '苏晚', summary: '隔壁班的，夜猫子', speechStyle: '文艺' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const id = n => Object.values(st0.people).find(x => x.name === n).id;
  const lin = id('林澈'), zy = id('周屿'), su = id('苏晚');
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  // 正文：晚上 22:40，林澈、周屿都发来“在吗”
  await queue(upd([
    { ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-09', time: '22:40', basis: '' },
    { ref: 'm0', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: '在吗' } },
    { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: zy, to: 'user', content: { text: '在吗' } },
  ]));
  await story('晚上十点四十，林澈发来“在吗”，周屿也发来“在吗”。');
  await p.waitForTimeout(1500);

  // 1. 打错字：你回林澈，林澈先发打错的、几秒后撤回再发改好的
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(400);
  await queue(upd([{ ref: 'a', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '明天早上七点在校门口等你你' }, slip: 'typo', fix: '明天早上七点在校门口等你' }]));
  await p.fill(L('.sp-input'), '怎么了');
  await p.click(L('.sp-send'));
  await p.waitForTimeout(2600);
  const sys = await p.evaluate(() => window.systems.at(-1) || '');
  R.ruleInPrompt = sys.includes('人物会手滑');
  R.typoShown = (await p.locator(M).innerText()).includes('等你你');
  const typoEv = (await state()).events.find(e => e.type === 'dm.send' && e.payload.slip);
  R.typoSlip = typoEv && typoEv.payload.slip.kind;
  await shot('a1-typo');
  const t0 = Date.now();
  while (Date.now() - t0 < 16000) { if ((await state()).events.some(e => e.type === 'msg.recall')) break; await p.waitForTimeout(500); }
  await p.waitForTimeout(600);
  const st1 = await state();
  R.recall = st1.events.filter(e => e.type === 'msg.recall').map(e => [e.origin, e.payload.slip, e.payload.target === typoEv.id]);
  R.fix = st1.events.filter(e => e.payload.fixOf).map(e => e.payload.text);
  const body1 = await p.locator(M).innerText();
  R.ui1 = { recalledLine: body1.includes('“林澈”撤回了一条消息'), typoGone: !body1.includes('等你你'), fixShown: body1.includes('明天早上七点在校门口等你') };
  await shot('a2-typo-fixed');
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);

  // 2. 打了字没发：你问周屿，周屿“正在输入…”一会儿，最后什么都没发
  await p.click(L('.sp-row >> text=周屿')); await p.waitForTimeout(400);
  const zyBefore = (await state()).events.filter(e => e.type === 'dm.send' && e.actor === zy).length;
  await queue(upd([{ ref: 't', type: 'typing.abandon', origin: 'npc_initiative', actor: zy }]));
  await p.fill(L('.sp-input'), '你是不是有话想说');
  await p.click(L('.sp-send'));
  await p.waitForTimeout(2200);
  R.typingOn = await p.locator(L('.sp-typing')).isVisible();
  R.typingText = R.typingOn ? await p.locator(L('.sp-typing')).innerText() : '';
  await shot('b1-typing');
  await p.waitForTimeout(9000);
  R.typingOff = !(await p.locator(L('.sp-typing')).isVisible());
  const st2 = await state();
  R.abandon = st2.events.filter(e => e.type === 'typing.abandon').map(e => e.actor === zy);
  R.zyNoNew = st2.events.filter(e => e.type === 'dm.send' && e.actor === zy).length === zyBefore;
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);

  // 3. 深夜冲动的朋友圈：23:50 苏晚发了一条（slip regret）；第二天 9 点（剧情时间）自动删掉
  await queue(upd([
    { ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-09', time: '23:50', basis: '' },
    { ref: 'p', type: 'moment.post', origin: 'npc_initiative', actor: su, content: { text: '有些话说出口就收不回了' }, slip: 'regret' },
  ]));
  await story('夜深了，快到十二点。');
  await p.waitForTimeout(1500);
  const st3 = await state();
  const post = st3.events.find(e => e.type === 'moment.post' && e.actor === su);
  R.postSlip = post && post.payload.slip && post.payload.slip.kind;
  R.deletedEarly = st3.events.some(e => e.type === 'post.delete');
  await queue(upd([{ ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-10', time: '09:00', basis: '' }]));
  await story('第二天早上九点。');
  await p.waitForTimeout(2000);
  const st4 = await state();
  R.deleted = st4.events.filter(e => e.type === 'post.delete').map(e => [e.actor === su, e.origin, e.payload.slip, e.payload.target === post.id]);

  // 4. 设置 → 消息里有“人物会手滑”
  const home = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(400); };
  await home();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-tab >> nth=-1')); await p.waitForTimeout(300);
  await p.click(L('.sp-cell >> text=消息设置')); await p.waitForTimeout(400);
  await p.locator(L('.sp-set-row >> text=人物会手滑')).scrollIntoViewIfNeeded().catch(() => {});
  R.settingRow = await p.locator(L('.sp-set-row >> text=人物会手滑')).count();
  await shot('c1-setting');

  // 5. 窄屏
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(400);
  R.narrowOverflow = await p.evaluate(() => { const r = document.querySelector('#stphone-root .sp-phone, #stphone-root'); const b = r.getBoundingClientRect(); return b.right > window.innerWidth + 1; });

  console.log(JSON.stringify(R, null, 1));
  const ok = R.ruleInPrompt && R.typoShown && R.typoSlip === 'typo' && R.recall.length === 1 && R.recall[0][0] === 'system' && R.recall[0][2] && R.fix[0] === '明天早上七点在校门口等你'
    && R.ui1.recalledLine && R.ui1.typoGone && R.ui1.fixShown && R.typingOn && R.typingOff && R.abandon.length === 1 && R.zyNoNew
    && R.postSlip === 'regret' && !R.deletedEarly && R.deleted.length === 1 && R.deleted[0].every(Boolean) && R.settingRow >= 1 && !R.narrowOverflow;
  console.log(errs.length ? errs.join('\n') : '(no page errors)');
  console.log(ok && !errs.length ? 'V61 OK' : 'V61 FAIL');
  await b.close();
})();
