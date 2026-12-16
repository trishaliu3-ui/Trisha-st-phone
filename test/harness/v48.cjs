// 0.48：正文里的手机内容显示成卡片（任务 2.7）（开发用）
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
  await p.evaluate(() => { window.stRender = true; });
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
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
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);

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
  const story = [
    '晚自习突然停电了，教室里一片哀嚎。',
    '你摸出手机刷广场，热搜榜：\n1. #青川高中停电# 爆\n2. #全省降温#',
    '林澈刚发了一条：\n“停电了，作业写不了（笑）”',
    '你笑出了声。下课前你才看到他两个未接来电，还有一条留言：“看到回我。”',
  ].join('\n\n');
  await storyTurn([
    { ref: 'a1', type: 'sq.account', account: { handle: 'linche', name: 'LC', person: lin } },
    { type: 'sq.trend', origin: 'extracted', topics: [{ tag: '青川高中停电', desc: '晚自习全校停电' }, { tag: '全省降温' }] },
    { type: 'sq.post', origin: 'extracted', actor: '$a1', content: { text: '停电了，作业写不了（笑）' } },
    { type: 'call.log', origin: 'extracted', actor: lin, with: 'user', call: 'voice', result: 'missed', summary: '下课前打来两次', voicemail: '看到回我。' },
  ], '刷手机', story);
  const st = await state();
  R.events = st.events.filter(e => e.origin === 'extracted').map(e => `${e.type}:${e.status}`);
  const last = '#chat .mes:last-child';
  R.inlineCards = await p.locator(`${last} .mes_text .stphone-scard`).evaluateAll(els => els.map(e => e.className.replace(/stphone-receipt|stphone-scard-inline|stphone-scard/g, '').trim() + ' | ' + e.innerText.replace(/\s+/g, ' ')));
  R.endCards = await p.locator(`${last} .stphone-receipt-host .stphone-scard`).evaluateAll(els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  R.hidden = await p.locator(`${last} .stphone-scard-src`).evaluateAll(els => els.map(e => e.textContent));
  R.visibleText = await p.locator(`${last} .mes_text`).innerText();
  await p.locator(last).screenshot({ path: out + 'a1-story-cards.png' });
  // 窄屏（手机竖屏）
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(400);
  R.overflow = await p.evaluate(() => [...document.querySelectorAll('.stphone-scard')].some(e => e.scrollWidth > e.clientWidth + 1));
  await p.locator(last).screenshot({ path: out + 'a2-story-cards-narrow.png' });
  // 正文里找不到原文的（转述的私信）：放在这一楼末尾
  await p.setViewportSize({ width: 1400, height: 900 });
  const acc = (await state()).events.find(e => e.type === 'sq.account').payload.account;
  await storyTurn([{ type: 'sq.dm', origin: 'extracted', actor: acc, content: { text: '明天借我抄一下数学' } }], '看私信', 'LC 在广场上给你发了条私信，问你明天能不能借他数学作业。');
  R.endCards2 = await p.locator('#chat .mes:last-child .stphone-receipt-host .stphone-scard').evaluateAll(els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  R.firstStill = await p.evaluate(() => [...document.querySelectorAll('#chat .mes')].map(m => m.getAttribute('mesid') + ':' + m.querySelectorAll('.stphone-scard').length).join(' '));
  await p.locator('#chat .mes:last-child').screenshot({ path: out + 'a3-end-card.png' });
  // 关掉“正文显示手机卡片”：原文还原
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.receipts = false; });
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_changed')).catch(() => {});
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('message_updated', window.mock.chat.length - 1)).catch(() => {});
  await p.waitForTimeout(1500);
  R.afterOff = { cards: await p.locator('#chat .stphone-scard').count(), hidden: await p.locator('#chat .stphone-scard-src').count() };
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
