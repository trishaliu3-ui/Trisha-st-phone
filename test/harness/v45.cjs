// 0.45：正文里写到的电话、信和邮件收进手机（任务 2.4）：未接来电和留言、信标“正文里”、再提一遍不重复（开发用）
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
  const home = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(400); };
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const lin = Object.values((await state()).people).find(x => x.name === '林澈').id;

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
  await storyTurn([
    { ref: 'c1', type: 'call.log', origin: 'extracted', actor: lin, call: 'voice', result: 'missed', summary: '打来两次你都没接', voicemail: '看到回我。' },
    { ref: 'w1', type: 'mail.send', origin: 'extracted', actor: 'ext', from: { name: '教务处', addr: 'office@school.edu' }, cat: 'school', subject: '期末考试安排', content: { text: '期末考试下周一开始。' } },
    { ref: 'w2', type: 'mail.send', origin: 'extracted', actor: 'user', to: lin, style: 'letter', content: { text: '周末一起复习吧，我带笔记。' } },
  ], '下课看手机', story1);
  // 下一楼正文又提了一遍同样的事
  await storyTurn([
    { ref: 'c1', type: 'call.log', origin: 'extracted', actor: lin, call: 'voice', result: 'missed', summary: '刚才他打过电话' },
    { ref: 'w1', type: 'mail.send', origin: 'extracted', actor: 'ext', from: { name: '教务处', addr: '' }, cat: 'school', subject: '期末考试安排', content: { text: '下周一期末考试' } },
  ], '回个电话吧', '你想起刚才林澈打过电话，又想起教务处那封期末考试安排的邮件。');
  const st = await state();
  R.events = Object.values(st.events).filter(e => ['call.log', 'mail.send'].includes(e.type) && e.origin === 'extracted').map(e => `${e.type}:${e.actor === 'ext' ? 'ext' : e.actor === 'user' ? 'user' : 'lin'}:${e.status}`);
  // 电话：最近通话一条未接、标“正文里”，留言页有一条
  await home();
  await p.click(L('[data-app="phone"]')); await p.waitForTimeout(400);
  R.callRows = await p.locator(L('.sp-cl-row')).allInnerTexts();
  R.callTag = await p.locator(L('.sp-cl-row .sp-story-tag')).count();
  await shot('b1-calls');
  await p.click(L('.sp-sq-seg button >> text=留言')); await p.waitForTimeout(300);
  R.vmRows = await p.locator(L('.sp-cl-row')).count();
  await p.click(L('.sp-cl-row')).catch(() => {}); await p.waitForTimeout(400);
  await shot('b2-call-detail');
  // 信笺：收件箱里教务处一封、标“正文里”
  await home();
  await p.click(L('[data-app="mail"]')).catch(e => errs.push('没找到信笺 ' + e.message.slice(0, 60))); await p.waitForTimeout(400);
  R.mailRows = await p.locator(L('.sp-ml-item')).allInnerTexts();
  R.mailTag = await p.locator(L('.sp-ml-item .sp-story-tag')).count();
  await shot('b3-mail-inbox');
  await p.click(L('.sp-ml-item')).catch(() => {}); await p.waitForTimeout(400);
  R.readHint = await p.locator('#stphone-root .sp-hint:has(.sp-story-tag)').count();
  await shot('b4-mail-read');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
