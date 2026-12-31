// 0.78：翻 TA 的手机（任务 6.3）。
// A. 设置关着时资料页没有入口；打开后出现“翻 林澈 的手机”，页面显示“还没翻过”。
// B. 点“翻一翻”→ 选“偷偷翻”：提示词里有 their.phone、“TA 不知道”；模型回一份手机内容，页面显示相册、备忘录、搜索、购物车、屏幕使用时间。
// C. 下一次正文后更新，林澈的资料行里写着“偷偷翻过 TA 的手机”。
// D. 390 宽手机不溢出；没有页面错误。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v78.cjs <截图目录>/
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
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同班同学', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  const back = async () => { for (let i = 0; i < 5 && (await p.locator(L('button[aria-label="返回"]')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(250); } };
  const openProfile = async () => {
    for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
    await p.click(L('.sp-tab:nth-child(2)')); await p.waitForTimeout(300);
    await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(400);
  };
  const reply = async (mes) => p.evaluate(async (mes) => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '嗯' });
    window.mock.chat.push({ name: '旁白', is_user: false, swipe_id: 0, mes });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, mes);

  // A
  await back(); await openProfile();
  R.offNoEntry = (await p.locator(L('.sp-tp-entry')).count()) === 0;
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.theirPhone = true; });
  await back(); await openProfile();
  R.entry = (await p.locator(L('.sp-tp-entry')).count()) === 1;
  await p.click(L('.sp-tp-entry')); await p.waitForTimeout(400);
  R.notYet = ((await p.locator(L('.sp-tp-lock')).textContent()) || '').includes('还没翻过');

  // B
  const n0 = await p.evaluate(() => window.prompts.length);
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ type: 'their.phone', origin: 'npc_initiative', actor: lin, phone: {
    photos: ['傍晚的操场，只拍到一个背影', '一杯没喝完的奶茶'], notes: [{ title: '别忘了', text: '周五把伞还回去' }],
    searches: ['怎么不动声色地关心一个人', '附近的旧书店'], browse: ['期末复习资料合集'], cart: ['黑色折叠伞'],
    screen: [{ app: '音乐', minutes: 95 }, { app: '消息', minutes: '40' }],
  } }] }) + '</stphone_update>');
  await p.click(L('.sp-tp-go')); await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-choose-opt >> text=偷偷翻'); await p.waitForTimeout(1500);
  const pr = (await p.evaluate(n => window.prompts.slice(n), n0)).join('\n');
  const sys = (await p.evaluate(n => (window.systems || []).slice(n), n0)).join('\n');
  R.prompt = sys.includes('their.phone') && pr.includes('TA 不知道') && pr.includes('林澈');
  const ev = (await state()).events.filter(e => e.type === 'their.phone');
  R.event = ev.length === 1 && ev[0].payload.mode === 'secret' && ev[0].payload.person === lin;
  const txt = (await p.locator(L('.sp-tp')).textContent()) || '';
  R.shown = txt.includes('怎么不动声色地关心一个人') && txt.includes('周五把伞还回去') && txt.includes('黑色折叠伞') && txt.includes('1 小时 35 分钟') && txt.includes('偷偷翻的');
  R.bars = (await p.locator(L('.sp-tp-bar i')).count()) === 2;
  await shot('b1-their-phone');

  // C
  const n1 = await p.evaluate(() => window.prompts.length);
  await queue('<stphone_update>{"v":1,"proposals":[]}</stphone_update>');
  await reply('林澈回来时，手机还好好地放在桌上。');
  await p.waitForTimeout(1800);
  const pr2 = (await p.evaluate(n => window.prompts.slice(n), n1)).join('\n');
  R.guardLine = pr2.includes('偷偷翻过 TA 的手机');

  // D
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
  await shot('d1-mobile');
  R.noOverflowMobile = await p.evaluate(() => { const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]'); if (!pane) return true; const pr = pane.getBoundingClientRect(); return [...pane.querySelectorAll('.sp-view:not(.sp-behind) .sp-tp *')].every(el => { const e = el.getBoundingClientRect(); return !e.width || e.right <= pr.right + 2; }); });
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  console.log(Object.values(R).every(Boolean) && !errs.length ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
