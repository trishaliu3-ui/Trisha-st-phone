// 0.41：正文里的陌生人消息、正在从正文更新、三种删除、瞄到一眼（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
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
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const back = async () => { await p.click(L('button[aria-label="返回"]')); await p.waitForTimeout(300); };
  const R = {};
  // 模型慢一点，才看得到“正在从正文更新手机…”
  await p.evaluate(() => {
    const orig = window.SillyTavern.getContext;
    window.SillyTavern.getContext = () => { const c = orig(); const g = c.generateRaw; c.generateRaw = async x => { await new Promise(r => setTimeout(r, window.extraDelay || 0)); return g(x); }; return c; };
  });
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }, { name: '周屿', summary: '林澈的发小，话痨', speechStyle: '爱开玩笑' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const people = Object.values((await state()).people);
  const lin = people.find(x => x.name === '林澈').id;
  const zhou = people.find(x => x.name === '周屿').id;
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  // 1. 正文里一个不在通讯录里的号码发来短信 → 正在从正文更新 → 新增 X 条 → 陌生人
  await p.evaluate(() => { window.extraDelay = 2500; });
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 'n1', type: 'person.create', kind: 'new', origin: 'extracted', person: { name: '房东王姐', summary: '出租屋的房东' } },
    { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: '$n1', to: 'user', via: 'sms', number: '139 0571 2234', content: { text: '小雨，下个月房租记得月初交哈，水电单我放门口了' } },
    { ref: 'm2', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: '到了没' } },
  ] }) + '</stphone_update>');
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '回到出租屋' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '手机震了两下。一条陌生号码的短信：“小雨，下个月房租记得月初交哈，水电单我放门口了。”紧接着林澈发来消息：“到了没”。' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(900);
  R.busyToast = await p.locator('#stphone-root .sp-toast.sp-show').innerText().catch(() => '');
  await shot('a1-busy');
  await p.waitForTimeout(2600);
  R.doneToast = await p.locator('#stphone-root .sp-toast.sp-show').innerText().catch(() => '');
  await p.evaluate(() => { window.extraDelay = 0; });
  await shot('a2-list-stranger');
  R.rows = await p.locator(L('.sp-row .sp-row-top')).allInnerTexts();
  await p.click(L('.sp-row >> text=139 0571 2234')); await p.waitForTimeout(300);
  R.strangerBar = await p.locator(L('.sp-stranger-bar')).innerText().catch(() => '');
  R.smsLabel = await p.locator(L('.sp-sms-label')).count();
  await shot('a3-stranger-chat');
  // 回一条（陌生人可以回）
  await p.fill(L('.sp-input'), '好的王姐，收到'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  R.replyVia = Object.values((await state()).events).filter(e => e.type === 'dm.send' && e.actor === 'user').map(e => e.payload.via);
  await back();
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=新的朋友')); await p.waitForTimeout(300);
  await shot('a4-new-friends');
  R.newFriends = await p.locator(L('.sp-row-name')).allInnerTexts();
  await back();
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  // 2. 三种删除：聊天消息
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(300);
  await p.locator(L('.sp-bubble:has-text("到了没")')).click({ button: 'right' }); await p.waitForTimeout(250);
  R.msgMenu = await p.locator('#stphone-root .sp-pop button').allInnerTexts();
  await shot('b1-msg-menu');
  // 3. 瞄到一眼：被人看到
  await p.click('#stphone-root .sp-pop >> text=被人看到'); await p.waitForTimeout(300);
  await p.fill('#stphone-root .sp-sheet input >> nth=0', '周屿');
  await p.fill('#stphone-root .sp-sheet textarea', '到了没');
  await shot('c1-peek-sheet');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary'); await p.waitForTimeout(400);
  R.peekToast = await p.locator('#stphone-root .sp-toast').innerText().catch(() => '');
  R.peek = Object.values((await state()).events).filter(e => e.type === 'peek').map(e => e.payload);
  // 自己发一条再看删除选项（有“撤回”）
  await p.fill(L('.sp-input'), '刚到，累死'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  await p.locator(L('.sp-bubble:has-text("刚到，累死")')).click({ button: 'right' }); await p.waitForTimeout(250);
  await p.click('#stphone-root .sp-pop >> text=删除'); await p.waitForTimeout(300);
  R.msgChoices = await p.locator('#stphone-root .sp-choose-opt span').allInnerTexts();
  await shot('b2-msg-choose');
  await p.click('#stphone-root .sp-choose-opt >> text=只从我手机里删'); await p.waitForTimeout(300);
  R.localToast = await p.locator('#stphone-root .sp-toast').innerText().catch(() => '');
  await back();

  // 朋友圈：发一条，林澈点赞，然后删帖
  await p.click(L('.sp-tab:nth-child(3)'));
  await p.click(L('>> text=朋友圈'));
  await p.click(L('button[aria-label="发朋友圈"]'));
  await p.fill('#stphone-root .sp-sheet textarea', '终于搬完家了');
  await queue({ v: 1, proposals: [] });
  await p.click('#stphone-root .sp-sheet .sp-btn-primary'); await p.waitForTimeout(300);
  const post = Object.values((await state()).events).find(e => e.type === 'moment.post').id;
  await p.evaluate(() => { window.genQueue = []; });
  await queue({ v: 1, proposals: [{ ref: 'l', type: 'moment.like', actor: lin, post }] });
  for (let i = 0; i < 6 && !Object.values((await state()).events).some(e => e.type === 'moment.like'); i++) await p.waitForTimeout(500);
  R.likes = Object.values((await state()).events).filter(e => e.type === 'moment.like').length;
  await p.click(L('.sp-moment-more >> nth=0')); await p.waitForTimeout(200);
  await p.click(L('.sp-moment button >> text=删除')); await p.waitForTimeout(300);
  R.momentChoices = await p.locator('#stphone-root .sp-choose-opt span').allInnerTexts();
  await shot('b3-moment-choose');
  await p.click('#stphone-root .sp-choose-opt >> text=删帖'); await p.waitForTimeout(400);
  const st = await state();
  R.postDelete = Object.values(st.events).filter(e => e.type === 'post.delete').map(e => ({ kind: e.payload.kind, seen: e.payload.seen.map(x => st.people[x]?.name) }));
  R.momentsLeft = await p.locator(L('.sp-moment')).count();
  await shot('b4-moment-gone');
  // 下一段正文生成前：正文会知道删帖、知道谁瞄到过什么
  await p.evaluate(async () => { await window.SillyTavern.getContext().eventSource.emit('generation_started', 'normal', {}, false); });
  const inj = await p.evaluate(() => window.injections.at(-1));
  R.injDelete = /删掉了自己的一条朋友圈/.test(inj);
  R.injPeek = /周屿（瞄到屏幕）看到了/.test(inj);
  R.injRule = /只知道看到、听到的那几个字/.test(inj);
  // 下一次给人物的提示词：林澈记得删掉的那条，周屿只知道瞄到的那几个字
  await p.evaluate(() => { window.prompts = []; window.systems = []; });
  await back();
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(300);
  await p.fill(L('.sp-input'), '你看到我那条了？'); await p.keyboard.press('Enter'); await p.waitForTimeout(7000);
  const pr = await p.evaluate(() => (window.prompts || []).join('\n'));
  R.promptLinSaw = /后来被小雨删掉的：朋友圈「终于搬完家了」|后来被\{\{user\}\}删掉的：朋友圈「终于搬完家了」/.test(pr);
  R.promptZhouPeek = /瞄到过.*到了没/.test(pr);

  // 手机竖屏：删除的选项框
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(500);
  await p.locator(L('.sp-bubble:has-text("你看到我那条了？")')).click({ button: 'right' }).catch(() => {}); await p.waitForTimeout(250);
  await p.click('#stphone-root .sp-pop >> text=删除').catch(() => {}); await p.waitForTimeout(300);
  await p.screenshot({ path: out + 'd1-mobile-choose.png' });
  R.mobileChooseVisible = await p.locator('#stphone-root .sp-choose .sp-ask-box').isVisible().catch(() => false);
  const box = await p.locator('#stphone-root .sp-choose .sp-ask-box').boundingBox().catch(() => null);
  R.mobileBox = box && { x: Math.round(box.x), w: Math.round(box.width), bottom: Math.round(box.y + box.height) };
  // 横屏矮屏：选项框能滚动，不出屏
  await p.setViewportSize({ width: 667, height: 375 }); await p.waitForTimeout(500);
  await p.screenshot({ path: out + 'd2-landscape-choose.png' });
  const lb = await p.locator('#stphone-root .sp-choose .sp-ask-box').boundingBox().catch(() => null);
  R.landBox = lb && { top: Math.round(lb.y), bottom: Math.round(lb.y + lb.height), vh: 375 };
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
