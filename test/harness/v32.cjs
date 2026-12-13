// 0.32：小手机自己的确认框、长按菜单、设置分类、手势、飞行模式、回收站、查找聊天记录、主屏两页、日程提醒（开发用）
const { chromium, devices } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  let nativeDialogs = 0;
  p.on('dialog', d => (nativeDialogs++, d.accept()));
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const set = () => p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); await p.click(L('.sp-home-dots button >> nth=0'), { timeout: 500 }).catch(() => {}); await p.waitForTimeout(300); };
  const okAsk = async () => { await p.click('#stphone-root .sp-ask .sp-ask-ok'); await p.waitForTimeout(250); };
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  // 主屏两页
  R.dots = await p.locator(L('.sp-home-dots button')).count();
  await p.click(L('.sp-home-dots button >> nth=1')); await p.waitForTimeout(600);
  await shot('a1-home-page2');
  R.page2Widgets = await p.locator(L('.sp-home-page2 .sp-widget')).count();
  await p.click(L('.sp-home-dots button >> nth=0')); await p.waitForTimeout(500);
  // 导入林澈，私聊
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const lin = Object.values((await state()).people)[0].id;
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(200);
  await p.click(L('>> text=发消息')); await p.waitForTimeout(200);
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ ref: 'm', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '明天带伞' } }] }) + '</stphone_update>');
  await p.fill(L('.sp-input'), '今天下雨吗'); await p.keyboard.press('Enter'); await p.waitForTimeout(7500);
  // 长按菜单 → 删除：直接放进回收站（不弹确认，提示可以恢复）
  await p.locator(L('.sp-bubble:text-is("明天带伞")')).click({ button: 'right' }); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-pop >> text=删除'); await p.waitForTimeout(300);
  R.toast = await p.locator('#stphone-root .sp-toast').innerText();
  R.afterOk = (await state()).deletedEvents.length;
  // 删除会话：小手机自己的确认框，先取消
  await p.click(L('.sp-nav-right button >> nth=-1')); await p.waitForTimeout(200);
  await p.click(L('.sp-menu >> text=删除会话')).catch(() => {}); await p.waitForTimeout(250);
  R.askShown = await p.locator('#stphone-root .sp-ask').count();
  await shot('b1-ask');
  await p.click('#stphone-root .sp-ask .sp-ask-no').catch(() => {}); await p.waitForTimeout(250);
  R.askGone = await p.locator('#stphone-root .sp-ask').count();
  // 查找聊天记录
  await p.click(L('.sp-nav-btn[aria-label="更多"], .sp-nav-right button >> nth=-1')).catch(() => {});
  await p.waitForTimeout(200);
  await p.click(L('.sp-menu >> text=查找聊天记录')).catch(() => {});
  await p.waitForTimeout(200);
  await p.fill('#stphone-root .sp-chatsearch input', '下雨').catch(() => {});
  await p.waitForTimeout(200);
  R.searchHits = await p.locator('#stphone-root .sp-chatsearch-hit').count();
  await shot('b2-search');
  await p.click('#stphone-root .sp-chatsearch-hit >> nth=0').catch(() => {});
  await p.waitForTimeout(300);
  // 左边缘划回去
  const pr = await p.locator('#stphone-root .sp-pane[data-slot="main"]').boundingBox();
  const depthBefore = await p.evaluate(() => document.querySelectorAll('#stphone-root .sp-pane[data-slot="main"] .sp-view').length);
  await p.mouse.move(pr.x + 4, pr.y + pr.height / 2); await p.mouse.down();
  for (let i = 1; i <= 10; i++) { await p.mouse.move(pr.x + 4 + i * 16, pr.y + pr.height / 2 + 2); await p.waitForTimeout(16); }
  await p.mouse.up(); await p.waitForTimeout(500);
  R.swipeBack = [depthBefore, await p.evaluate(() => document.querySelectorAll('#stphone-root .sp-pane[data-slot="main"] .sp-view').length)];
  await homeBtn(); await homeBtn();
  // 回收站：恢复刚删的消息
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  R.cats = await p.locator(L('.sp-set-cat')).evaluateAll(els => els.map(e => e.dataset.cat));
  await shot('c1-settings');
  await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(250);
  await p.click(L('>> text=回收站')); await p.waitForTimeout(400);
  await shot('c2-trash');
  await p.click(L('.sp-trash .sp-mini-btn >> text=恢复')); await p.waitForTimeout(400);
  R.afterRestore = (await state()).deletedEvents.length;
  await p.click(L('button[aria-label="返回"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="返回"]')); await p.waitForTimeout(200);
  // 飞行模式：正文后不再自动更新
  await p.click(L('.sp-set-cat[data-cat="story"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-row:has-text("暂停所有自动调用") .sp-switch')); await p.waitForTimeout(200);
  R.airplane = (await set()).airplane;
  R.planeIcon = await p.evaluate(() => document.getElementById('stphone-root').classList.contains('sp-airplane'));
  const before = await p.evaluate(() => window.prompts.length);
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看了眼手机消息' });
    window.mock.chat.push({ name: '林澈', is_user: false, mes: '他给你发了消息。', swipe_id: 0 });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1500);
  R.callsInAirplane = (await p.evaluate(() => window.prompts.length)) - before;
  await shot('d1-airplane');
  // 日程提醒：加一条今天 20:00 的日程，把时间拨到 20:05
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.airplane = false; });
  await homeBtn(); await homeBtn();
  console.log('PAGES', await p.evaluate(sel => { const x = document.querySelector(sel + ' .sp-home-pages'); const w = document.querySelector(sel + ' [data-app="weather"]'); return x ? [x.scrollLeft, x.clientWidth, x.scrollWidth, w?.getBoundingClientRect().x, x.getBoundingClientRect().x] : 'none'; }, M));
  await shot('d0-home');
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="修改地点和天气"]'));
  await p.locator('#stphone-root .sp-sheet input >> nth=0').fill('2026-03-09');
  await p.locator('#stphone-root .sp-sheet input >> nth=1').fill('19:30');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(300);
  await p.evaluate(() => {
    const st = window.mock.chatMetadata.stphone;
  });
  await homeBtn(); await homeBtn();
  await p.click(L('[data-app="calendar"]')); await p.waitForTimeout(300);
  await p.click(L('button[aria-label="添加日程"]')); await p.waitForTimeout(300);
  await p.fill('#stphone-root .sp-cal-title-in >> visible=true', '看电影');
  await p.click('#stphone-root :is(div,label):has(> .sp-switch):has-text("全天") .sp-switch >> visible=true').catch(e => console.log('NOSWITCH')); await p.waitForTimeout(200);
  await p.locator('#stphone-root input[type="time"] >> visible=true').first().fill('20:00');
  await p.click('#stphone-root .sp-nav-text >> text=添加 >> visible=true'); await p.waitForTimeout(400);
  R.calItems = ((await state()).events ?? []).filter(e => e.type.startsWith('cal')).map(e => e.type);
  await homeBtn(); await homeBtn();
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="修改地点和天气"]'));
  await p.locator('#stphone-root .sp-sheet input >> nth=1').fill('20:05');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(600);
  R.banner = await p.evaluate(() => [...document.querySelectorAll('[class*="banner"]')].map(e => e.textContent).filter(Boolean).join(' | ').slice(0, 160));
  await shot('e1-reminder');
  R.nativeDialogs = nativeDialogs;
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
