// 0.23.2：正文清洗、状态栏时间、正文里的聊天格式、用量、新手引导、书摘（开发用）
const { chromium } = require('playwright');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  const R = {};
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(200); };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await shot('g1-guide');
  await p.click(L('.sp-guide-step >> nth=0')); await p.waitForTimeout(300);
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '芙林', summary: '富二代，派对常客', speechStyle: '懒散、带挑衅' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn();
  // 一段带思考、状态栏、伏笔、选项和聊天格式的正文
  await queue('<stphone_update>{"v":1,"proposals":[]}</stphone_update>');
  await p.evaluate(async () => {
    window.mock.chat.push({ name: '小雨', is_user: true, mes: '我拿起手机回他：在家' });
    window.mock.chat.push({ name: '芙林', is_user: false, swipe_id: 0, mes: `<foundation>\n# 确认任务\n- 秘密：Flynn 第六阶段会消融\n</foundation>\n<content>\n他窝在沙发上看手机。\n\n[text|芙林|小雨|你在哪里？楼下风很大。|已读|21:14]\n\n[text|小雨|芙林|在家|21:15]\n\n[text|Celia|芙林|你到底是谁？|21:16]\n\n[sticker|芙林|小雨|哭哭|21:17]\n</content>\n<flynn_status>\n[Time|2026.03.09 | 09:30 PM]\n[Location|小雨的公寓·客厅]\n[Inner|"别走"]\n</flynn_status>\n<branches><details><summary>剧情选项</summary>A. 下楼</details></branches>` });
    await window.SillyTavern.getContext().eventSource.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1500);
  const st = await state();
  const fid = Object.values(st.people).find(x => x.name === '芙林').id;
  R.dms = st.events.filter(e => e.type === 'dm.send').map(e => `${e.actor === 'user' ? 'U' : 'F'}:${e.status}:${e.payload.text}`);
  R.clock = st.events.filter(e => e.type === 'clock.set').map(e => [e.payload.minutes, e.payload.place, e.payload.source]);
  const pr = await p.evaluate(() => window.prompts.at(-1));
  R.promptLeak = /消融|别走|剧情选项|foundation/.test(pr);
  R.promptNote = pr.includes('程序已经记进手机');
  R.promptStory = pr.includes('他窝在沙发上看手机');
  // 用量
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-set-cat[data-cat="model"]')); await p.waitForTimeout(300);
  R.usage = await p.evaluate(() => JSON.stringify(window.SillyTavern.getContext().extensionSettings.stphone.usage));
  await p.evaluate(sel => { const b = document.querySelector(sel + ' .sp-settings') || document.querySelector(sel + ' .sp-app-body'); b.scrollTop = 99999; }, M);
  await p.waitForTimeout(150);
  await shot('u1-usage');
  await homeBtn(); await homeBtn();
  await shot('g2-guide-after');
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})();
