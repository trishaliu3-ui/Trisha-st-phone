// 0.42：陌生人“这是……”合并到已有联系人（开发用）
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
  await p.click(L('.sp-stranger-bar button >> text=这是……')); await p.waitForTimeout(300);
  R.options = await p.locator('#stphone-root .sp-choose-opt').allInnerTexts();
  await shot('b1-choose');
  await p.click('#stphone-root .sp-choose-opt >> text=林澈'); await p.waitForTimeout(500);
  R.toast = await p.locator('#stphone-root .sp-toast.sp-show').innerText().catch(() => '');
  const st = await state();
  R.people = Object.values(st.people).map(x => x.name);
  R.linAliases = Object.values(st.people).find(x => x.name === '林澈').aliases;
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(300);
  R.linBubbles = await p.locator(L('.sp-bubble')).allInnerTexts();
  await shot('b2-merged');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
