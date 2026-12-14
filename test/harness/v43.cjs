// 0.43：正文里写到的朋友圈收进手机（任务 2.1）：标“正文里”、对不上原话的待确认（开发用）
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

  // 第一段正文：林澈发了条朋友圈
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 'p1', type: 'moment.post', origin: 'extracted', actor: lin, content: { text: '球场的灯又坏了。' } },
  ] }) + '</stphone_update>');
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '刷朋友圈' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '林澈刚发了条朋友圈：“球场的灯又坏了。”' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1200);
  const post = Object.values((await state()).events).find(e => e.type === 'moment.post' && e.actor === lin);
  R.npcPost = post && post.status;

  // 第二段正文：你评论了（原话在正文里）、你发了一条（模型改写过，原话对不上）、林澈又发了一遍同一句（标点不同）
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 'c1', type: 'moment.comment', origin: 'extracted', actor: 'user', post: post.id, content: { text: '明天找保安' } },
    { ref: 'u1', type: 'moment.post', origin: 'extracted', actor: 'user', content: { text: '今天的晚霞超好看' } },
    { ref: 'p2', type: 'moment.post', origin: 'extracted', actor: lin, content: { text: '球场的灯又坏了' } },
  ] }) + '</stphone_update>');
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '在下面评论“明天找保安”，然后拍了张晚霞发圈' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '你评论完，又拍了张天边的晚霞发了出去。林澈那条“球场的灯又坏了”下面已经有人在点赞。' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1200);
  const st = await state();
  R.posts = Object.values(st.events).filter(e => e.type === 'moment.post').map(e => `${e.actor === 'user' ? '我' : '林'}:${e.payload.text}:${e.status}`);
  R.comments = Object.values(st.events).filter(e => e.type === 'moment.comment').map(e => `${e.payload.text}:${e.status}`);

  // 打开朋友圈
  await p.click(L('.sp-tab:nth-child(3)')); await p.waitForTimeout(200);
  await p.click(L('.sp-cell >> text=朋友圈')); await p.waitForTimeout(400);
  R.pendingBox = await p.locator(L('.sp-moment-pending-title')).allInnerTexts();
  R.tags = await p.locator(L('.sp-story-tag')).count();
  await shot('a1-moments-pending');
  await p.fill(L('.sp-moment-pending textarea'), '晚霞好看');
  await p.click(L('.sp-moment-pending button >> text=记上')); await p.waitForTimeout(400);
  R.toast = await p.locator('#stphone-root .sp-toast.sp-show').innerText().catch(() => '');
  R.pendingAfter = await p.locator(L('.sp-moment-pending')).count();
  R.feedNames = await p.locator(L('.sp-moment-text')).allInnerTexts();
  await shot('a2-moments-confirmed');

  // 第三段正文：刷到热搜（任务 2.2）
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 't1', type: 'sq.trend', origin: 'extracted', topics: [{ tag: '青川高中停电', desc: '晚自习全校停电' }] },
  ] }) + '</stphone_update>');
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '刷广场' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '热搜第一挂着 #青川高中停电#，底下全是同校的人在刷“晚自习全校停电”。' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1200);
  R.trendEvents = Object.values((await state()).events).filter(e => e.type === 'sq.trend').map(e => `${e.origin}:${e.payload.topics.map(t => t.tag).join(',')}`);
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(400);
  await p.click(L('[data-app="square"]')); await p.waitForTimeout(400);
  await p.click(L('.sp-btn-primary >> text=创建我的网名账号')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder="网名"]'), '凌晨三点的猫');
  await p.fill(L('input[placeholder^="字母"]'), 'cat_3am');
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [] }) + '</stphone_update>');
  await p.click(L('.sp-btn-primary >> text=保存')); await p.waitForTimeout(900);
  await shot('b0-square');
  await p.click(L('button >> text=热搜')).catch(e => errs.push('没找到热搜按钮 ' + e.message.slice(0, 80))); await p.waitForTimeout(400);
  R.trendRows = await p.locator(L('.sp-sq-trend-tag')).allInnerTexts();
  await shot('b1-square-trends');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
