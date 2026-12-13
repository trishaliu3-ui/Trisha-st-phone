// 0.35：天气给人物、人物分享实物、分享天气 / 位置 / 战绩 / 邀请、多行聊天气泡（开发用）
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
  await p.evaluate(() => { window.stRender = true; window.renderChat(); });
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const back = async () => { await p.click(L('button[aria-label="返回"]')); await p.waitForTimeout(300); };
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); await p.click(L('.sp-home-dots button >> nth=0'), { timeout: 500 }).catch(() => {}); await p.waitForTimeout(300); };
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句', online: { city: '哈尔滨' } }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const lin = Object.values((await state()).people)[0].id;
  R.linCity = Object.values((await state()).people)[0].online;
  await homeBtn(); await homeBtn();
  // 剧情时间：广州，下午三点
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="修改地点和天气"]'));
  for (const [i, v] of [[0, '2026-07-10'], [1, '15:00'], [2, '广州'], [3, '公司楼下']]) await p.locator(`#stphone-root .sp-sheet input >> nth=${i}`).fill(v);
  await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(400);
  // 分享天气给林澈
  await p.click(L('button[aria-label="分享"]')); await p.waitForTimeout(200);
  R.shareMenu = await p.locator('#stphone-root .sp-pop button').allInnerTexts();
  await p.click('#stphone-root .sp-pop >> text=分享天气'); await p.waitForTimeout(300);
  await p.click(`${M} >> text=林澈 >> nth=0`); await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true').catch(() => {}); await p.waitForTimeout(300);
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ ref: 'a', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '这边零下了' } }, { ref: 'b', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin, to: 'user', content: { share: { source: 'shop', ref: 'base_17' } } }] }) + '</stphone_update>');
  await p.waitForTimeout(8000);
  R.shares = (await state()).events.filter(e => e.payload?.share).map(e => [e.actor === 'user' ? 'me' : 'lin', e.payload.share.source, e.payload.share.title, e.payload.share.ref ?? '']);
  R.promptWeather = (await p.evaluate(() => window.prompts.at(-1))).match(/天气（[^\n]*/)?.[0];
  R.promptAway = (await p.evaluate(() => window.prompts.at(-1))).match(/TA 在哈尔滨[^｜]*/)?.[0]?.slice(0, 60);
  // 打开林澈的聊天，点他分享的商品
  await homeBtn(); await homeBtn();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(200);
  for (let i = 0; i < 3 && !(await p.locator(L('.sp-tab')).count()); i++) await back();
  await p.click(L('.sp-tab:nth-child(1)'));
  await p.click(`${M} >> text=林澈 >> nth=0`); await p.waitForTimeout(400);
  await shot('a1-shares');
  await p.locator(L('.sp-share')).last().click(); await p.waitForTimeout(500);
  R.opened = await p.locator(L('.sp-nav-title, h1, h2')).first().innerText().catch(() => '');
  R.openedItem = await p.locator(M).innerText().then(t => t.includes('羊毛围巾')).catch(() => false);
  await shot('a2-opened');
  // 游戏邀请
  await homeBtn(); await homeBtn();
  await p.click(L('[data-app="f_fun"]')); await p.waitForTimeout(300); await p.click('#stphone-root .sp-folder-ov [data-app="games"], #stphone-root .sp-folder-ov .sp-app >> nth=0'); await p.waitForTimeout(300);
  await p.click(L('.sp-gm-card:has-text("五子棋")')); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-action-item >> text=林澈').catch(() => {}); await p.waitForTimeout(300);
  R.howOptions = await p.locator('#stphone-root .sp-action-item').allInnerTexts();
  await p.click('#stphone-root .sp-action-item >> text=先发消息问问').catch(() => {}); await p.waitForTimeout(600);
  R.invite = (await state()).events.filter(e => e.payload?.share?.source === 'game').map(e => [e.payload.share.title, e.payload.share.ref]);
  // 正文：一条消息里有换行
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    window.SillyTavern.getContext().extensionSettings.stphone.airplane = true;
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '手机亮了。\n\n[文字|林澈|小雨|第一行\n第二行]\n[语音|林澈|小雨|听到了吗]\n\n她笑了。' });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
    await es.emit('character_message_rendered', window.mock.chat.length - 1);
  });
  await p.waitForTimeout(1500);
  R.multiline = await p.evaluate(() => {
    const t = document.querySelector('#chat .mes:last-child .mes_text');
    const w = t.querySelector('.stphone-inline');
    return { bubbles: w ? w.querySelectorAll('.spr-msg').length : 0, first: w?.querySelector('.spr-bubble')?.textContent };
  });
  await p.locator('#chat .mes:last-child').screenshot({ path: out + 'b1-multiline.png' });
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
