// 0.23：外部来信（学校 / 公司 / 外文）、给任意地址写邮件、电话（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  const R = {};
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const upd = proposals => '<stphone_update>' + JSON.stringify({ v: 1, proposals }) + '</stphone_update>';
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(200); };
  const sheetOk = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(200); };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，好胜，篮球队，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn();
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="修改地点和天气"]'));
  const f = '#stphone-root .sp-pane[data-slot="main"] .sp-sheet input:visible';
  await p.locator(f).nth(0).fill('2026-03-09'); await p.locator(f).nth(1).fill('12:10');
  await sheetOk(); await homeBtn();
  const lin = Object.values((await state()).people).find(x => x.name === '林澈').id;
  R.dock = await p.evaluate(sel => [...document.querySelectorAll(sel + ' .sp-dock .sp-app')].map(x => x.dataset.app), M);

  // ---------- 信件：收外部来信 ----------
  await p.click(L('[data-app="mail"]')); await p.waitForTimeout(250);
  await queue(upd([
    { type: 'mail.send', origin: 'npc_initiative', actor: 'ext', from: { name: '教务处', addr: 'jwc@school.edu.cn' }, cat: 'school', subject: '关于第3周补课安排的通知', content: { text: '各位同学：\n因3月12日（周四）校运动会，当天第5-6节课调整至3月14日（周六）上午第1-2节，教室不变。\n附件：第3周调课表.pdf\n教务处\n2026年3月9日' } },
    { type: 'mail.send', origin: 'npc_initiative', actor: 'ext', from: { name: 'Emma Clarke', addr: 'emma.clarke@mail.co.uk' }, cat: 'personal', lang: 'en', subject: 'Pen pal letter #3', content: { text: 'Hi! Thanks for the photos of the cherry trees. Spring here is still grey and rainy. Our exams start next week, wish me luck!\nEmma' }, translation: '嗨！谢谢你发来的樱花照片。我们这里的春天还是灰蒙蒙的，一直下雨。下周我们就要考试了，祝我好运吧！\nEmma' },
    { type: 'mail.send', origin: 'npc_initiative', actor: 'ext', from: { name: '林澈', addr: 'lc@x.com' }, cat: 'personal', subject: '冒充', content: { text: '这封应该被拒绝，因为林澈是人物列表里的人。' } },
  ]));
  await p.click(L('button[aria-label="收取邮件"]')); await p.waitForTimeout(1500);
  R.mailPromptHasPersona = await p.evaluate(() => window.prompts.at(-1).includes('收件箱里已有的'));
  let st = await state();
  R.extMails = st.events.filter(e => e.type === 'mail.send' && e.actor === 'ext').map(e => e.payload.ext.name);
  await shot('m1-inbox');
  await p.click(L('.sp-ml-item >> text=Emma Clarke')); await p.waitForTimeout(300);
  await shot('m2-english');
  await p.click(L('.sp-ml-trans')); await p.waitForTimeout(150);
  R.translated = await p.locator(L('.sp-ml-text')).innerText();
  await shot('m3-translated');
  // 给任意地址写邮件
  await p.click(L('.sp-btn-primary >> text=回复')); await p.waitForTimeout(250);
  R.replyPrefill = await p.inputValue(L('.sp-ml-write input[placeholder^="收件人名字"]'));
  await p.fill(L('.sp-ml-compose'), 'Good luck with your exams! The cherry blossoms are almost gone now.');
  await queue(upd([{ type: 'mail.send', origin: 'npc_initiative', actor: 'ext', from: { name: 'Emma Clarke', addr: 'emma.clarke@mail.co.uk' }, cat: 'personal', lang: 'en', subject: 'Re: Pen pal letter #3', content: { text: 'Thank you!! The maths exam was awful but the rest went fine. Send more photos!' }, translation: '谢谢！！数学考得很糟，其他还行。再多发点照片！' }]));
  await p.click(L('.sp-nav-text >> text=寄出')); await p.waitForTimeout(8500);
  R.extReplyPrompt = await p.evaluate(() => window.prompts.at(-1).includes('刚刚送到了'));
  st = await state();
  R.mailsAfterReply = st.events.filter(e => e.type === 'mail.send').map(e => `${e.actor}->${e.payload.to}:${e.payload.subject}`);
  await shot('m4-thread');
  // 地址格式不对
  await p.click(L('.sp-nav > button:first-child')); await p.waitForTimeout(300);
  await p.click(L('button[aria-label="写信"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-ml-opts .sp-chip >> text=其他地址'));
  await p.fill(L('input[placeholder^="收件人名字"]'), '某公司');
  await p.fill(L('input[placeholder^="邮箱地址"]'), 'not-an-address');
  await p.fill(L('.sp-ml-compose'), '你好，想咨询一下实习的事。');
  await p.click(L('.sp-nav-text >> text=寄出')); await p.waitForTimeout(200);
  R.badAddrToast = await p.locator('#stphone-root .sp-toast').innerText();
  await homeBtn(); await homeBtn();

  // ---------- 电话：打给林澈，接通聊两句，对方挂断 ----------
  await p.click(L('.sp-dock [data-app="phone"]')); await p.waitForTimeout(250);
  await shot('p0-empty');
  await p.click(L('.sp-cal-seg button >> text=通讯录')); await p.waitForTimeout(150);
  await queue(JSON.stringify({ answer: 'yes', lines: ['喂？', '怎么了'], sound: '那边有点吵，像是在食堂' }));
  await p.click(L('button[aria-label="语音通话"]')); await p.waitForTimeout(400);
  await shot('p1-dialing');
  await p.waitForSelector('#stphone-root .sp-call[data-phase="connected"]', { timeout: 9000 });
  await p.waitForTimeout(2500);
  await shot('p2-connected');
  R.pickupPrompt = await p.evaluate(() => window.prompts.at(-1).includes('手机在响'));
  await queue(JSON.stringify({ lines: ['*看了眼表* 还在吃饭', '下午第一节体育'], end: false }));
  await p.fill('#stphone-root .sp-call .sp-call-say textarea', '吃饭了吗');
  await p.press('#stphone-root .sp-call .sp-call-say textarea', 'Enter');
  await p.waitForTimeout(4000);
  R.cleaned = await p.evaluate(() => [...document.querySelectorAll('#stphone-root .sp-call .sp-call-them')].map(x => x.textContent));
  await shot('p3-talk');
  await queue(JSON.stringify({ lines: ['先挂了，他们叫我'], end: true }));
  await p.click('#stphone-root .sp-call .sp-call-quick .sp-chip >> text=嗯');
  await p.waitForTimeout(5000);
  st = await state();
  const log1 = st.events.filter(e => e.type === 'call.log').at(-1);
  R.call1 = log1 && { result: log1.payload.result, lines: log1.payload.lines.length, secs: log1.payload.secs };
  R.overlayGone = await p.locator('#stphone-root .sp-call').count() === 0;
  await shot('p4-log');

  // ---------- 拒接：对方按掉，发一条消息 ----------
  await queue(JSON.stringify({ answer: 'decline', after: '在开会，晚点说' }));
  await p.click(L('.sp-cl-row button[aria-label="语音通话"]')); await p.waitForTimeout(7000);
  st = await state();
  R.declined = st.events.filter(e => e.type === 'call.log').at(-1).payload.result;
  R.afterMsg = st.events.filter(e => e.type === 'dm.send').map(e => e.payload.text).at(-1);

  // ---------- 没接：留言 → 对方回电 → 接听 ----------
  await queue(JSON.stringify({ answer: 'no' }));
  await p.click(L('.sp-cl-row button[aria-label="视频通话"]'));
  await p.waitForSelector('#stphone-root .sp-call[data-phase="noanswer"]', { timeout: 15000 });
  await p.fill('#stphone-root .sp-call .sp-call-bar textarea', '下课给我回个电话');
  await shot('p5-noanswer');
  await queue(upd([{ type: 'call.ring', origin: 'npc_initiative', actor: lin, call: 'voice', content: { text: '刚在上课，怎么了？' }, voicemail: '回你电话没人接，有事发消息。', basis: '回电' }]));
  await p.click('#stphone-root .sp-call .sp-call-btn >> text=留言并挂断');
  await p.waitForSelector('#stphone-root .sp-call[data-phase="incoming"]', { timeout: 15000 });
  R.missedPrompt = await p.evaluate(() => window.prompts.at(-1).includes('没接到'));
  await shot('p6-incoming');
  await p.click('#stphone-root .sp-call .sp-call-accept');
  await p.waitForTimeout(2500);
  R.incomingFirst = await p.evaluate(() => document.querySelector('#stphone-root .sp-call .sp-call-them')?.textContent);
  await p.click('#stphone-root .sp-call .sp-call-hang'); await p.waitForTimeout(2000);
  st = await state();
  R.logs = st.events.filter(e => e.type === 'call.log').map(e => `${e.payload.caller === 'user' ? 'out' : 'in'}:${e.payload.kind}:${e.payload.result}${e.payload.voicemail ? ':vm' : ''}`);
  await shot('p7-recent');
  await p.click(L('.sp-cl-row >> nth=0')); await p.waitForTimeout(300);
  await shot('p8-detail');
  await homeBtn(); await homeBtn();

  // ---------- 展开后的通话界面 ----------
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)'); await p.waitForTimeout(900);
  await p.click(L('[data-app="phone"]')); await p.waitForTimeout(300);
  await shot('p9-wide-list');
  await queue(JSON.stringify({ answer: 'yes', lines: ['喂'], view: '他坐在教室最后一排，身后是黑板，戴着一只耳机' }));
  await p.click(L('.sp-cl-row button[aria-label="视频通话"] >> nth=0'));
  await p.waitForSelector('#stphone-root .sp-call[data-phase="connected"]', { timeout: 9000 });
  await p.waitForTimeout(1500);
  await shot('p10-wide-video');
  await p.click('#stphone-root .sp-call .sp-call-hang'); await p.waitForTimeout(2000);
  // 注入给正文的内容里有通话
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('generation_started', 'normal', {}, false)); await p.waitForTimeout(300);
  R.injection = await p.evaluate(() => (window.injections.at(-1) || '').split('\n').filter(l => /电话|邮件|信/.test(l)));
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})();
