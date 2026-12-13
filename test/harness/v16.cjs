// 0.16：广场（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const upd = proposals => '<stphone_update>' + JSON.stringify({ v: 1, proposals }) + '</stphone_update>';
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="square"]')); await p.waitForTimeout(200);
  await shot('q0-welcome');
  await p.click(L('.sp-btn-primary >> text=创建我的网名账号')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder^="例如：今天"]'), '凌晨三点的猫');
  await p.fill(L('input[placeholder^="英文或拼音"]'), 'cat_3am');
  await p.fill(L('textarea'), '高二 | 失眠选手 | 只发废话');
  await shot('q1-setup');
  await queue(upd([
    { ref: 'a1', type: 'sq.account', account: { handle: 'sleepy_k', name: '困困不想上早八', bio: '高三在逃 · 数学已死', lang: 'zh', region: '青川', followers: 231 } },
    { ref: 'a2', type: 'sq.account', account: { handle: 'emmawrites', name: 'emma ✿', bio: 'sophomore · coffee addict · she/her', lang: 'en', region: 'USA', followers: 1840 } },
    { ref: 'a3', type: 'sq.account', account: { handle: 'yuki_0412', name: 'ゆき', bio: '社会人二年目 / 猫と珈琲', lang: 'ja', region: '日本', followers: 520 } },
    { ref: 'a4', type: 'sq.account', account: { handle: 'qingchuan_news', name: '青川日报', bio: '青川市官方新闻账号', lang: 'zh', region: '青川', followers: 1280000, verified: true } },
    { ref: 'a5', type: 'sq.account', account: { handle: 'minji_kr', name: '민지', bio: '대학생 ✨', lang: 'ko', region: '韩国', followers: 88 } },
    { ref: 'p1', type: 'sq.post', actor: '$a4', content: { text: '【提醒】今晚起青川将迎来今冬第一场雪，请市民注意出行安全。#青川初雪#', image: '雪花飘落的街景，路灯下行人撑伞' }, tags: ['青川初雪'], ago: 40, likes: 8231, reposts: 1290 },
    { ref: 'p2', type: 'sq.post', actor: '$a1', content: { text: '下雪了还要月考 这合理吗 这不合理' }, ago: 12, likes: 23 },
    { ref: 'p3', type: 'sq.post', actor: '$a2', content: { text: 'ngl seeing snow for the first time in qingchuan is kinda unreal 😭 my roommate is literally screaming lol', trans: '说真的第一次在青川看到雪有点不真实😭 我室友直接尖叫了哈哈' }, lang: 'en', ago: 25, likes: 56, reposts: 3 },
    { ref: 'p4', type: 'sq.post', actor: '$a3', content: { text: '初雪きた〜！寒いけど、なんか嬉しい（笑）', trans: '初雪来了～！虽然很冷但莫名开心（笑）' }, lang: 'ja', ago: 18, likes: 34 },
    { ref: 'p5', type: 'sq.post', actor: '$a5', content: { text: 'ㅋㅋㅋ 눈 온다 대박', trans: '哈哈哈下雪了 太好了' }, lang: 'ko', replyTo: '$p1', ago: 5 },
    { ref: 'p6', type: 'sq.post', actor: '$a1', content: { text: '官方你倒是说说月考延不延期' }, quote: '$p1', ago: 3, likes: 112 },
    { ref: 't', type: 'sq.trend', topics: [{ tag: '青川初雪', heat: 2310000, desc: '今冬第一场雪', story: true }, { tag: '月考延期了吗', heat: 980000, desc: '学生们的灵魂发问' }, { tag: '雪天穿搭', heat: 450000, desc: '' }] },
  ]));
  await p.click(L('.sp-btn-primary >> text=保存')); await p.waitForTimeout(900);
  await shot('q2-feed');
  await p.click(L('.sp-sq-transbtn')); await p.waitForTimeout(100);
  await shot('q3-translate');
  await p.click(L('.sp-tab[data-tab="trends"]')); await p.waitForTimeout(150);
  await shot('q4-trends');
  await queue(upd([{ ref: 'x', type: 'sq.post', actor: Object.values((await state()).events).find(e => e.type === 'sq.account').payload.account, content: { text: '#雪天穿搭# 羽绒服+围巾就完事了' }, tags: ['雪天穿搭'] }]));
  await p.click(L('.sp-sq-trend >> text=#雪天穿搭#')); await p.waitForTimeout(700);
  await shot('q5-topic');
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(150);
  // 首页发帖 → 自动反应
  await p.click(L('.sp-tab[data-tab="home"]')); await p.waitForTimeout(100);
  await p.click(L('.sp-sq-fab'));
  await p.fill('#stphone-root .sp-sheet textarea', '#青川初雪# 窗外好安静，适合失眠');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary'); await p.waitForTimeout(200);
  const s1 = await state();
  const mine = s1.events.filter(e => e.type === 'sq.post' && e.actor === 'user').at(-1).id;
  const acc = Object.fromEntries(s1.events.filter(e => e.type === 'sq.account').map(e => [e.payload.handle, e.payload.account]));
  await queue(upd([
    { type: 'sq.like', actor: acc.sleepy_k, post: mine },
    { type: 'sq.like', actor: acc.yuki_0412, post: mine },
    { ref: 'r1', type: 'sq.post', actor: acc.sleepy_k, content: { text: '同失眠 明天月考我先睡为敬（并没有）' }, replyTo: mine },
    { type: 'sq.follow', actor: acc.sleepy_k, target: 'user' },
    { type: 'sq.dm', actor: acc.emmawrites, content: { text: 'hey ur post is so vibey lol, r u in qingchuan too?', trans: '嘿你的帖子好有氛围哈哈，你也在青川吗？' } },
  ]));
  await p.evaluate(() => 0);
  await shot('q6-posted');
  await p.waitForTimeout(7500);
  await shot('q7-after-react');
  await p.click(L('.sp-tab[data-tab="notices"]')); await p.waitForTimeout(150);
  await shot('q8-notices');
  await p.click(L('.sp-sq-n-reply')); await p.waitForTimeout(200);
  await shot('q9-post-detail');
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(150);
  await p.click(L('.sp-tab[data-tab="dms"]')); await p.waitForTimeout(150);
  await p.click(L('.sp-row')); await p.waitForTimeout(200);
  await shot('q10-dm');
  await p.click(L('.sp-sq-dm-head')); await p.waitForTimeout(800);
  await shot('q11-account');
  await p.click(L('.sp-sq-follow')); await p.waitForTimeout(200);
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(150);
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(150);
  await p.click(L('.sp-tab[data-tab="me"]')); await p.waitForTimeout(150);
  await shot('q12-me');
  const s = await state();
  const inj = await p.evaluate(() => window.mock?.lastInjection ?? '');
  console.log(JSON.stringify({ sqMe: s.sqMe, types: [...new Set(s.events.map(e => e.type))].join(','), prompts: (await p.evaluate(() => window.prompts.length)), lastPromptLang: (await p.evaluate(() => window.prompts.at(-1)?.slice(0, 80))), errs }, null, 1));
  await b.close();
})();
