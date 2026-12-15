// 0.46：正文里写到的心动上的事（任务 2.5b）：改约见面的时间地点、见到面（开发用）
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
  await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => document.querySelector('#stphone-root .sp-ask .sp-ask-ok')?.click()).observe(document.body, { subtree: true, childList: true })); });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); await p.click(L('.sp-home-dots button >> nth=0'), { timeout: 500 }).catch(() => {}); await p.waitForTimeout(300); };
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，好胜，话少', speechStyle: '短句', knows: 'yes', online: { typing: '不加标点' } }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const lin = Object.values((await state()).people)[0].id;
  await homeBtn(); await homeBtn();
  // 剧情时间
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="修改地点和天气"]'));
  for (const [i, v] of [[0, '2026-03-09'], [1, '20:00'], [2, '杭州']]) await p.locator(`#stphone-root .sp-sheet input >> nth=${i}`).fill(v);
  await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(400);
  await homeBtn(); await homeBtn();
  // 心动：建资料，打开“剧情里的人也可能在用”
  await p.click(L('[data-app="dating"]')); await p.waitForTimeout(300);
  await p.fill(L('.sp-dt-setup input[placeholder^="网名"]'), '雨天');
  await p.fill(L('.sp-dt-setup input[type="number"]'), '24');
  await p.click(L('.sp-dt-setup .sp-chip >> text=约会'));
  await p.click(L('.sp-dt-setup .sp-btn-primary')); await p.waitForTimeout(400);
  await p.click(L('button:has-text("我")')).catch(() => {}); await p.waitForTimeout(300);
  await p.click(L('.sp-check-row:has-text("剧情里的人也可能在用") input')); await p.waitForTimeout(300);
  R.hint = (await p.locator(L('.sp-dt-more .sp-hint')).innerText().catch(() => '')).split('\n').slice(1).join(' ');
  await shot('a1-known');
  await p.click(L('button:has-text("发现")')).catch(() => {}); await p.waitForTimeout(300);
  // 让程序这次挑中林澈；模型判断合适
  await p.evaluate(() => { window.__rnd = Math.random; Math.random = () => 0.05; });
  await queue(JSON.stringify({ profiles: [
    { nick: '晚风', gender: 'male', age: 24, dist: 1, wants: '约会', bio: '不爱说话', tags: ['篮球'], photos: ['球场边的背影'], look: '球场边的背影', voice: '不加标点 短句', interest: 0.9, likedMe: true, person: lin },
  ], candidate: { fits: true, why: '好胜但最近和朋友打赌注册了' } }));
  await p.click(L('.sp-dt-empty .sp-btn-primary')); await p.waitForTimeout(1500);
  await p.evaluate(() => { Math.random = window.__rnd; });
  let st = await state();
  R.profile = st.dating.profiles.map(x => [x.nick, x.person === lin]);
  R.lastCandidate = st.dating.lastCandidate;
  await p.click(L('.sp-dt-btn.sp-like')); await p.waitForTimeout(900);
  await queue(JSON.stringify({ msgs: ['明晚七点 东门球场见'], meet: { when: '明晚七点', where: '东门球场', date: '2026-03-10', time: '19:00' }, unmatch: false }));
  await p.click('#stphone-root .sp-dt-match .sp-btn-primary'); await p.waitForTimeout(300);
  await p.fill(L('.sp-dt-input'), '出来打球？'); await p.press(L('.sp-dt-input'), 'Enter');
  await p.waitForTimeout(9000);
  st = await state();
  R.meet = st.dating.matches[0].meet;
  R.calendar = st.events.filter(e => e.type === 'calendar.add').map(e => [e.payload.title, e.payload.date, e.payload.time]);
  R.chatPrompt = (await p.evaluate(() => window.prompts.at(-1))).includes('不要提只有你们俩才知道的事');

  const storyTurn = async (props, userText, text) => {
    await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: props }) + '</stphone_update>');
    await p.evaluate(async ([u, t]) => {
      const es = window.SillyTavern.getContext().eventSource;
      await es.emit('generation_started', 'normal', {}, false);
      window.mock.chat.push({ name: '我', is_user: true, mes: u });
      window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: t });
      window.renderChat();
      void es.emit('message_received', window.mock.chat.length - 1, 'normal');
    }, [userText, text]);
    await p.waitForTimeout(4000);
  };
  const story1 = '下课后你才看到两个未接来电，都是林澈打来的，还有一条语音留言：“看到回我。”教务处也发来邮件《期末考试安排》：期末考试下周一开始。你给林澈写了张便条寄过去：“周末一起复习吧，我带笔记。”';

  // 正文里改了时间地点（App 里约的是明晚七点东门球场）
  const mid = st.dating.matches[0].id;
  await homeBtn(); await homeBtn();
  await storyTurn([{ ref: 'dt1', type: 'dating.story', origin: 'extracted', match: mid, what: 'meet', when: '明晚九点', date: '2026-03-10', time: '21:00', where: '江边酒吧' }], '回晚风：改九点吧', '你在心动上回了晚风，把见面改到明晚九点，地点换成江边酒吧。');
  st = await state();
  R.storyEvents = st.events.filter(e => e.type === 'dating.story').map(e => [e.payload.what, e.status]);
  R.calendar2 = st.events.filter(e => e.type === 'calendar.add').map(e => [e.payload.title, e.payload.date, e.payload.time, e.origin]);
  R.updatePrompt = await p.evaluate(() => window.prompts.some(x => x.includes('【心动（约会软件上的配对')));
  await p.click(L('[data-app="dating"]')); await p.waitForTimeout(300);
  await p.click(L('button:has-text("配对")')).catch(() => {}); await p.waitForTimeout(300);
  await shot('c0-dating');
  await p.click(L('.sp-dt-row'), { timeout: 3000 }).catch(() => {}); await p.waitForTimeout(400);
  R.banner = await p.locator(L('.sp-dt-meet')).allInnerTexts();
  await shot('c1-story-meet');
  // 第二天晚上（这一楼提到了手机，时间往前走到约定前十分钟）
  await homeBtn(); await homeBtn();
  await storyTurn([{ ref: 'k1', type: 'clock.set', origin: 'extracted', date: '2026-03-10', time: '20:50', place: '江边' }], '出门', '第二天晚上，你看了眼手机，出门往江边走。');
  // 再下一楼：见到面了（正文没提手机，但约定就在眼前，照样更新）
  await storyTurn([{ ref: 'dt2', type: 'dating.story', origin: 'extracted', match: mid, what: 'met' }], '走进酒吧', '你走进江边酒吧，看见晚风——原来是林澈。');
  await p.click(L('[data-app="dating"]')); await p.waitForTimeout(300);
  await p.click(L('button:has-text("配对")')).catch(() => {}); await p.waitForTimeout(300);
  await p.click(L('.sp-dt-row'), { timeout: 3000 }).catch(() => {}); await p.waitForTimeout(400);
  R.storyEvents2 = (await state()).events.filter(e => e.type === 'dating.story').map(e => [e.payload.what, e.status]);
  R.banner2 = await p.locator(L('.sp-dt-meet')).allInnerTexts();
  await shot('c2-story-met');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
