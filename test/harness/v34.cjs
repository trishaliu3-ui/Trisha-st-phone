// 0.34：城市和气候、聊天时间、剧情过了一天的提醒、正文聊天气泡兼容（开发用）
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
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); await p.click(L('.sp-home-dots button >> nth=0'), { timeout: 500 }).catch(() => {}); await p.waitForTimeout(300); };
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  // 导入林澈
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn(); await homeBtn();
  // 天气：城市和具体位置分开
  const setClock = async vals => {
    await p.click(L('button[aria-label="修改地点和天气"]'));
    for (const [i, v] of vals) await p.locator(`#stphone-root .sp-sheet input >> nth=${i}`).fill(v);
    await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(400);
  };
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await setClock([[0, '2026-01-10'], [1, '09:00'], [2, '哈尔滨'], [3, '学校宿舍']]);
  const wx = async () => ({ place: await p.locator(L('.sp-wx-place')).innerText(), spot: await p.locator(L('.sp-wx-spot')).innerText().catch(() => ''), temp: await p.locator(L('.sp-wx-range')).innerText(), climate: await p.locator(L('.sp-wx-climate')).innerText().catch(() => '') });
  R.wx1 = await wx();
  await shot('a1-weather');
  await setClock([[1, '12:00'], [2, ''], [3, '食堂']]);
  R.wx2 = await wx();
  // 不认识的城市：推测为温带，可以改
  await setClock([[2, '临安城'], [3, '']]);
  R.wx3 = await wx();
  await p.click(L('.sp-wx-climate')); await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-action-item >> text=亚热带'); await p.waitForTimeout(400);
  R.wx4 = await wx();
  R.climate = (await state()).climate;
  await shot('a2-climate');
  await homeBtn(); await homeBtn();
  R.lockLine = await p.locator(L('.sp-w-weather')).innerText().catch(() => '');
  // 正文里的聊天行：原位画成气泡，末尾不重复贴卡片
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '手机震了两下。\n\n[文字|林澈|小雨|到楼下了|12:05]\n[文字|小雨|林澈|马上下来|12:06]\n[语音|林澈|小雨|外面下雪了，多穿点]\n\n她抓起外套出门。' });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
    await es.emit('character_message_rendered', window.mock.chat.length - 1);
  });
  await p.waitForTimeout(1500);
  const last = '#chat .mes:last-child';
  R.inline = await p.evaluate(sel => {
    const t = document.querySelector(sel + ' .mes_text');
    const w = t.querySelector('.stphone-inline');
    const kids = [...t.querySelectorAll('p')].map(x => (x.querySelector('.stphone-inline') ? '[气泡]' : x.textContent.trim().slice(0, 8)));
    return { bubbles: w ? w.querySelectorAll('.spr-msg').length : 0, order: kids, cards: document.querySelectorAll(sel + ' .stphone-receipt-host .stphone-receipt').length, srcHidden: !!t.querySelector('.stphone-inline-src[hidden]') };
  }, last);
  R.recorded = (await state()).events.filter(e => e.type === 'dm.send').map(e => e.payload.text ?? e.payload.voice);
  await p.locator('#chat').screenshot({ path: out + 'b1-inline.png' });
  // 检测到别的气泡脚本（正则）：自动模式交给它，不再画
  await p.evaluate(async () => {
    window.SillyTavern.getContext().extensionSettings.regex = [{ scriptName: '线上聊天气泡美化', disabled: false }];
    await window.SillyTavern.getContext().eventSource.emit('message_updated', window.mock.chat.length - 1);
  });
  await p.waitForTimeout(1200);
  R.withOther = await p.evaluate(sel => ({ inline: document.querySelectorAll(sel + ' .stphone-inline').length, raw: document.querySelector(sel + ' .mes_text').textContent.includes('[文字|林澈|小雨|到楼下了|12:05]') }), last);
  // 剧情过了一天、时间没变：提醒
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    window.SillyTavern.getContext().extensionSettings.regex = [];
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '睡觉' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '一夜无梦。第二天醒来，窗外还是白的。' });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1500);
  R.dayBanner = await p.evaluate(() => [...document.querySelectorAll('#stphone-root .sp-banner, #stphone-banner, [class*="banner"]')].map(e => e.textContent).filter(t => t && t.includes('过了一天')).join(' | ').slice(0, 80));
  await shot('c1-dayhint');
  // 设置：正文里的线上聊天，加一个自己的格式并检测
  await homeBtn(); await homeBtn();
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="story"]')); await p.waitForTimeout(250);
  if (await p.locator(L('.sp-adv-toggle:has-text("显示高级设置")')).count()) { await p.click(L('.sp-adv-toggle')); await p.waitForTimeout(250); }
  await p.click(L('.sp-set-row >> text=加一个格式'));
  await p.locator('#stphone-root .sp-sheet input >> nth=0').fill('{发送方}：{内容}');
  await p.locator('#stphone-root .sp-sheet input >> nth=1').fill('手机');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(300);
  await p.click(L('.sp-set-row >> text=检测最近的正文')); await p.waitForTimeout(200);
  R.detect = await p.locator(L('.sp-set-section:has-text("正文里的线上聊天") .sp-set-note')).last().innerText();
  R.formats = (await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.chatFormats));
  await p.locator(L('.sp-set-section:has-text("正文里的线上聊天")')).scrollIntoViewIfNeeded();
  await shot('d1-formats');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
