// 0.17：展开（内屏）适配、广场设置与隐私、日历活动编辑（开发用）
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
  const home = async () => { await p.click('#stphone-root .sp-rail-home'); await p.waitForTimeout(200); };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  // 先导入两个联系人（合上状态）
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }, { name: '周屿', summary: '林澈的发小，话痨', speechStyle: '感叹号多' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {});
  // 展开
  await p.hover('#stphone-root .sp-case');
  await p.click('#stphone-root .sp-controls button[aria-label="展开"]'); await p.waitForTimeout(900);
  await home();
  // 广场
  await p.click(L('[data-app="square"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-btn-primary >> text=创建我的网名账号')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder^="例如：今天"]'), '凌晨三点的猫');
  await p.fill(L('input[placeholder^="英文或拼音"]'), 'cat_3am');
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  await queue(upd([
    { ref: 'a1', type: 'sq.account', account: { handle: 'sleepy_k', name: '困困不想上早八', bio: '高三在逃', lang: 'zh', followers: 231 } },
    { ref: 'a2', type: 'sq.account', account: { handle: 'emmawrites', name: 'emma ✿', bio: 'sophomore', lang: 'en', region: 'USA', followers: 1840 } },
    { ref: 'a3', type: 'sq.account', account: { handle: 'lc_0917', name: 'LC', bio: '。', lang: 'zh', person: lin, open: true, followers: 40 } },
    { ref: 'a4', type: 'sq.account', account: { handle: 'qingchuan_news', name: '青川日报', lang: 'zh', followers: 1280000, verified: true } },
    { ref: 'p1', type: 'sq.post', actor: '$a4', content: { text: '【提醒】今晚起青川将迎来今冬第一场雪。#青川初雪#' }, ago: 40, likes: 8231, reposts: 1290 },
    { ref: 'p2', type: 'sq.post', actor: '$a1', content: { text: '下雪了还要月考 剧透一下答案好吗' }, ago: 12, likes: 23 },
    { ref: 'p3', type: 'sq.post', actor: '$a2', content: { text: 'ngl snow in qingchuan is unreal 😭', trans: '说真的青川下雪太不真实了😭' }, lang: 'en', ago: 25, likes: 56 },
    { ref: 'p4', type: 'sq.post', actor: '$a3', content: { text: '下雪了。' }, ago: 8, likes: 3 },
    { ref: 't', type: 'sq.trend', topics: [{ tag: '青川初雪', heat: 2310000, desc: '今冬第一场雪', story: true }, { tag: '月考延期了吗', heat: 980000, desc: '' }] },
  ]));
  await p.click(L('.sp-btn-primary >> text=保存')); await p.waitForTimeout(900);
  await shot('w1-square-wide');
  await p.click(L('.sp-sq-post >> text=ngl snow')); await p.waitForTimeout(250);
  await shot('w2-square-detail');
  await p.click(L('.sp-detail .sp-sq-av')); await p.waitForTimeout(600);
  await shot('w3-square-account-in-detail');
  await p.click(L('.sp-detail .sp-nav button[aria-label="返回"]')); await p.waitForTimeout(200);
  // 静音词 + 设置
  await p.click(L('.sp-tab[data-tab="me"]')); await p.waitForTimeout(150);
  await p.click(L('button[aria-label="设置与隐私"]')); await p.waitForTimeout(250);
  await shot('w4-square-settings');
  await p.click(L('.sp-set-link >> text=静音词')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder^="输入要静音的词"]'), '剧透');
  await p.click(L('.sp-sq-word-add .sp-btn-primary')); await p.waitForTimeout(200);
  await shot('w5-muted-words');
  await p.click(L('.sp-tab[data-tab="home"]')); await p.waitForTimeout(200);
  const feedHasSpoiler = await p.locator(L('.sp-sq-master .sp-sq-post >> text=剧透')).count();
  // 日历
  await home();
  await p.click(L('[data-app="calendar"]')); await p.waitForTimeout(300);
  await shot('w6-calendar-wide');
  await p.click(L('.sp-cal-add')); await p.waitForTimeout(250);
  await p.fill(L('.sp-cal-title-in'), '和林澈去看初雪');
  await p.click(L('.sp-cal-kinds .sp-chip >> text=约会'));
  await p.click(L('.sp-cal-edit .sp-switch')).catch(() => {});
  await p.fill(L('.sp-cal-edit input[placeholder^="例如：市体育馆"]'), '江边步道');
  await p.click(L('.sp-cal-person >> text=林澈'));
  await p.check(L('.sp-cal-edit .sp-check-row .sp-check'));
  await shot('w7-calendar-edit');
  await p.click(L('.sp-nav-text >> text=添加')); await p.waitForTimeout(600);
  await shot('w8-calendar-after');
  // 设置
  await home();
  await p.click(L('[data-app="settings"]')); await p.waitForTimeout(400);
  await shot('w9-settings-wide');
  await home();
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(300);
  await shot('w10-weather-wide');
  await home();
  await p.click(L('[data-app="wallet"]')); await p.waitForTimeout(300);
  await shot('w11-wallet-wide');
  const s = await state();
  const cal = s.events.filter(e => e.type === 'calendar.add').map(e => e.payload);
  const shares = s.events.filter(e => e.type === 'dm.send' && e.payload.kind === 'share').length;
  console.log(JSON.stringify({ cal, shares, feedHasSpoiler, muted: s.sqMe.mutedWords, errs }, null, 1));
  await b.close();
})();
