// 0.68：主屏幕小组件（任务 4b.5）——倒数日（日历里的纪念日、通讯录里的人和我的生日）、最近的消息（点一行直接进那个聊天）；
// 合上时在第二页，半宽的小组件是单数时最后一块占满一行；展开时在左边一列
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v68.cjs <截图目录>/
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
  const story = mes => p.evaluate(async mes => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '旁白', is_user: false, swipe_id: 0, mes });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, mes);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); };
  const widgets = () => p.evaluate(sel => {
    const w = document.querySelector(sel + ' .sp-widgets');
    if (!w) return null;
    const box = w.getBoundingClientRect();
    return [...w.children].map(el => {
      const r = el.getBoundingClientRect();
      return { cls: el.className.replace('sp-widget ', ''), shown: getComputedStyle(el).display !== 'none', text: el.innerText.replace(/\s+/g, ' ').slice(0, 80), w: Math.round(r.width), inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5, over: el.scrollWidth > el.clientWidth + 1 };
    });
  }, M);
  const R = {};

  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(300);
  // 0. 还什么都没有：第二页没有倒数日和最近的消息
  await p.click('#stphone-root .sp-home-dots button[aria-label="小组件页"]'); await p.waitForTimeout(500);
  R.empty = (await widgets()).map(x => x.cls);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同班同学，篮球队', speechStyle: '短句' }, { name: '托比·莫兰', summary: '邻居', speechStyle: '话多' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  const toby = Object.values(st0.people).find(x => x.name === '托比·莫兰').id;
  await homeBtn(); await homeBtn();

  // 1. 正文：定时间、记纪念日、两个人发消息
  await queue(upd([
    { ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-09', time: '21:40', basis: '' },
    { ref: 'm0', type: 'dm.send', kind: 'new', origin: 'extracted', actor: toby, to: 'user', content: { text: '楼下的猫又来了' } },
    { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: '你到家了吗' } },
  ]));
  await story('晚上九点四十，托比说楼下的猫又来了，林澈发来“你到家了吗”。');
  await p.waitForTimeout(2500);
  await homeBtn(); await homeBtn();
  // 正文记的约定一律是“安排”；纪念日由你在日历里加
  await p.click(L('.sp-grid [data-app="calendar"]')); await p.waitForTimeout(400);
  await p.click(L('button[aria-label="添加日程"]')); await p.waitForTimeout(400);
  await p.fill(L('.sp-cal-title-in'), '在一起');
  await p.fill(L('input[type="date"]'), '2025-03-12');
  await p.click(L('.sp-cal-kinds .sp-chip >> text=纪念日'));
  await p.click(L('.sp-nav-text >> text=添加')); await p.waitForTimeout(500);
  R.cal = (await state()).events.filter(e => e.type === 'calendar.add').map(e => [e.origin, e.payload.kind, e.payload.date, e.payload.repeat]);
  await homeBtn(); await homeBtn(); await homeBtn();
  await p.click('#stphone-root .sp-home-dots button[aria-label="小组件页"]'); await p.waitForTimeout(500);
  R.page2 = await widgets();
  R.span = await p.evaluate(sel => [...document.querySelectorAll(sel + ' .sp-w-span')].map(x => x.className), M);
  await shot('h1-page2');
  // 2. 点“林澈”那一行：直接进聊天
  await p.click(L('.sp-w-msg >> text=林澈')); await p.waitForTimeout(700);
  R.openedChat = await p.evaluate(sel => (document.querySelector(sel)?.innerText || '').includes('你到家了吗'), M);
  await homeBtn(); await homeBtn(); await homeBtn();
  await p.click('#stphone-root .sp-home-dots button[aria-label="小组件页"]'); await p.waitForTimeout(500);
  R.afterRead = (await widgets()).find(x => x.cls.includes('sp-w-msgs'))?.text;
  // 3. 点倒数日：打开日历
  await p.click(L(".sp-w-count")); await p.waitForTimeout(500);
  R.calOpened = await p.evaluate(sel => !!document.querySelector(sel + ' .sp-cal, ' + sel + ' [class*="sp-cal"]'), M);
  await homeBtn(); await homeBtn();
  // 4. 展开：左边一列
  await p.hover('#stphone-root .sp-statusbar');
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)'); await p.waitForTimeout(800);
  R.unfolded = await p.evaluate(() => document.querySelector('#stphone-root').classList.contains('sp-unfolded'));
  R.wide = await widgets();
  await shot('h2-wide');
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})();
