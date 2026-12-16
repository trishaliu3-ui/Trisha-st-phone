// 0.47：正文里写到的歌、书、小游戏（任务 2.6）（开发用）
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
  const home1 = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(250); await p.click(L('.sp-home-dots button >> nth=0'), { timeout: 500 }).catch(() => {}); await p.waitForTimeout(300); };
  const home = async () => { await home1(); await home1(); };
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
  const story = '林澈在微信上甩来一首歌《海边的风》，说副歌像下雨。晚上你们在手机上下了一盘五子棋，你最后一步堵住了他的活四，赢了。';
  await storyTurn([
    { ref: 's1', type: 'dm.send', origin: 'extracted', actor: lin, to: 'user', content: { share: { source: 'music', title: '海边的风', author: '晚潮乐队', desc: '副歌像下雨' } } },
    { ref: 'g1', type: 'game.result', origin: 'extracted', with: lin, game: '五子棋', result: '{{user}}赢了', highlight: '最后一步堵住了他的活四' },
  ], '下一盘', story);
  // 下一楼又提了一遍那盘棋
  await storyTurn([{ ref: 'g1', type: 'game.result', origin: 'extracted', with: lin, game: '五子棋', result: '你赢了他' }], '再说一遍', '你想起刚才那盘五子棋，忍不住笑了。');
  const st = await state();
  R.events = st.events.filter(e => ['game.result', 'dm.send'].includes(e.type) && e.origin === 'extracted').map(e => `${e.type}:${e.status}:${e.payload.share ? e.payload.share.source + e.payload.share.title : e.payload.kind}`);
  R.mediaRule = await p.evaluate(() => (window.systems ?? []).some(x => x.includes('source 写 music 或 book')));
  await home();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-tab:nth-child(1)')).catch(() => {}); await p.waitForTimeout(300);
  await p.locator(M + ' >> text=林澈').first().click().catch(e => errs.push('没找到会话 ' + e.message.slice(0, 60))); await p.waitForTimeout(500);
  R.share = await p.locator(L('.sp-share')).allInnerTexts();
  await shot('a1-music-share');
  await p.locator(L('.sp-share')).last().click().catch(() => {}); await p.waitForTimeout(400);
  R.detail = await p.locator(L('.sp-share-h')).allInnerTexts();
  await shot('a2-share-detail');
  await home();
  await p.click(L('[data-app="games"]')).catch(() => {}); await p.waitForTimeout(400);
  if (await p.locator('#stphone-root .sp-folder-ov').count()) await p.click('#stphone-root .sp-folder-ov [data-app="games"]').catch(e => errs.push('没找到游园会 ' + e.message.slice(0, 60)));
  await p.waitForTimeout(500);
  R.gameRows = await p.locator(L('.sp-gm-done')).allInnerTexts();
  R.gameTag = await p.locator(L('.sp-gm-done .sp-story-tag')).count();
  await p.locator(L('.sp-gm-done')).first().scrollIntoViewIfNeeded().catch(() => {});
  await shot('b1-games');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
