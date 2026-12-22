// 0.60：广场像真的社交平台（任务 4.5）——抽奖帖、文字直播、转发链、作者删帖；开关开了才带那段规则；
// 你转发了抽奖帖，剧情时间过一天后程序开奖、通知你中奖；窄屏不溢出（开发用）
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v60.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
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
  const upd = ps => '<stphone_update>' + JSON.stringify({ v: 1, proposals: ps }) + '</stphone_update>';
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('[data-app="square"]')); await p.waitForTimeout(400);
  await p.click(L('.sp-btn-primary >> text=创建我的网名账号')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder="网名"]'), '凌晨三点的猫');
  await p.fill(L('input[placeholder^="字母"]'), 'cat_3am');
  await queue(upd([
    { ref: 'c0', type: 'clock.set', date: '2026-03-09', time: '20:00' },
    { ref: 'a1', type: 'sq.account', account: { handle: 'shop_k', name: '小卖部K', lang: 'zh', followers: 9000, voice: '营销号腔', stance: '什么都带货' } },
    { ref: 'a2', type: 'sq.account', account: { handle: 'kk', name: '困困', lang: 'zh', followers: 30 } },
    { ref: 'a3', type: 'sq.account', account: { handle: 'live_t', name: '球场直播员', lang: 'zh', followers: 300 } },
    { ref: 'p1', type: 'sq.post', actor: '$a1', content: { text: '关注+转发抽 2 个宝子送限定周边！' }, ago: 0 },
    { ref: 'p2', type: 'sq.post', actor: '$a2', content: { text: '我们班主任今天又拖堂了' }, ago: 5 },
    { ref: 'p3', type: 'sq.post', actor: '$a3', content: { text: '【文字直播】三中 vs 七中 开始了' }, ago: 3 },
    { ref: 'p4', type: 'sq.post', actor: '$a3', content: { text: '第一节 12:10，三中领先' }, replyTo: '$p3', ago: 2 },
    { ref: 'p5', type: 'sq.post', actor: '$a2', content: { text: '冲啊' }, replyTo: '$p3', ago: 2 },
    { ref: 'p6', type: 'sq.post', actor: '$a3', content: { text: '第二节七中追平了' }, replyTo: '$p4', ago: 1 },
    { ref: 'p7', type: 'sq.post', actor: '$a2', content: { text: '笑死' }, quote: '$p1', ago: 1 },
    { ref: 'p8', type: 'sq.post', actor: '$a1', content: { text: '真的假的' }, quote: '$p7', ago: 0 },
    { ref: 'r1', type: 'sq.repost', actor: '$a2', post: '$p1' },
  ]));
  await p.click(L('.sp-btn-primary >> text=保存')); await p.waitForTimeout(1200);
  const st1 = await state();
  R.committed = st1.events.filter(e => e.type.startsWith('sq.') && e.status === 'committed').length;
  R.voice = st1.events.find(e => e.type === 'sq.account' && e.payload.handle === 'shop_k')?.payload.voice;
  R.badges = await p.locator(L('.sp-sq-badge')).allInnerTexts();
  R.chain = await p.locator(L('.sp-sq-chain')).allInnerTexts();
  await shot('a0-feed');

  // 直播帖点进去：直播进展按先后
  await p.locator(L('.sp-sq-post >> text=【文字直播】')).first().click(); await p.waitForTimeout(400);
  R.liveSection = await p.locator(L('.sp-sq-section >> text=直播进展')).count();
  R.liveItems = await p.locator(L('.sp-sq-liveitem .sp-sq-text')).allInnerTexts();
  await shot('a1-live');
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);

  // 转发抽奖帖
  const lot = p.locator(L('.sp-sq-post')).filter({ hasText: '关注+转发抽' }).filter({ has: p.locator('.sp-sq-lottery') }).first();
  await lot.locator('.sp-sq-rt').click(); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-menu button >> text=转发').catch(async () => { await p.locator('#stphone-root button >> text=/^转发$/').first().click(); });
  await p.waitForTimeout(500);
  R.badgeAfterRepost = await p.locator(L('.sp-sq-lottery')).first().innerText();

  // 设置里打开“像真的社交平台”，刷新一次：系统提示词里有那段规则；同时剧情时间往后 25 小时、小卖部K 删掉拖堂那条（只能删自己的）
  await p.click(L('.sp-tab[data-tab="me"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-nav-btn[aria-label="设置与隐私"]')); await p.waitForTimeout(300);
  const row = p.locator(L('.sp-set-row')).filter({ hasText: '像真的社交平台' });
  R.liveRow = await row.count();
  await row.locator('input, button, .sp-switch').first().click(); await p.waitForTimeout(200);
  R.liveSetting = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.square.live);
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-tab[data-tab="home"]')); await p.waitForTimeout(300);
  const ids = Object.fromEntries((await state()).events.filter(e => e.type === 'sq.account').map(e => [e.payload.handle, e.payload.account]));
  const p2 = (await state()).events.find(e => e.type === 'sq.post' && e.payload.text.includes('拖堂')).id;
  await queue(upd([
    { ref: 'c1', type: 'clock.set', date: '2026-03-10', time: '21:00' },
    { type: 'sq.delete', origin: 'npc_initiative', actor: ids.shop_k, post: p2 },
    { type: 'sq.delete', origin: 'npc_initiative', actor: ids.kk, post: p2 },
  ]));
  const before = await p.evaluate(() => window.systems.length);
  await p.click(L('.sp-nav-btn[aria-label="刷新首页"]'));
  await p.waitForTimeout(1800);
  const sys = await p.evaluate(() => window.systems.at(-1));
  R.ruleInPrompt = (await p.evaluate(() => window.systems.length)) > before && sys.includes('【像真的社交平台】');
  const st2 = await state();
  R.deletes = st2.events.filter(e => e.type === 'sq.delete').map(e => e.status);
  const draw = st2.events.find(e => e.type === 'sq.draw');
  R.draw = draw ? draw.payload.winners.length : null;
  R.drawHasMe = draw ? draw.payload.winners.includes('user') : null;
  R.deletedFeed = await p.locator(L('.sp-sq-post >> text=我们班主任今天又拖堂了')).count();
  R.lotteryDone = await p.locator(L('.sp-sq-lottery')).first().innerText().catch(() => '');
  await shot('b0-drawn');

  // 窄屏
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(400);
  R.overflow = await p.evaluate(sel => { const v = document.querySelector(sel); return v ? v.scrollWidth - v.clientWidth : -1; }, M + ' .sp-app-body');
  await shot('c0-narrow');

  console.log(JSON.stringify(R, null, 1));
  const ok = R.voice === '营销号腔' && R.badges.some(x => x.includes('转发抽 2 个')) && R.badges.some(x => x.includes('文字直播 · 已更新 2 条')) && R.chain.some(x => x.includes('//@小卖部K：关注+转发抽'))
    && R.liveItems.join('|') === '第一节 12:10，三中领先|第二节七中追平了' && R.badgeAfterRepost.includes('你已参与') && R.liveSetting === true && R.ruleInPrompt
    && R.deletes.join(',') === 'committed' && R.draw === 2 && R.drawHasMe && R.deletedFeed === 0 && R.lotteryDone.includes('恭喜') && R.overflow <= 0 && !errs.length;
  console.log('ERRS', errs);
  console.log(ok ? 'V60 OK' : 'V60 FAIL');
  await b.close();
})();
