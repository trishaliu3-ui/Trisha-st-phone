// 0.22：共用规则与“不像 TA”、课表、账单、信件、小游戏（开发用）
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
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(200); };
  const sheetOk = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(200); };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，好胜，篮球队，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn();
  // 剧情时间：周一 10:00
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="修改地点和天气"]'));
  const f = '#stphone-root .sp-pane[data-slot="main"] .sp-sheet input:visible';
  await p.locator(f).nth(0).fill('2026-03-09'); await p.locator(f).nth(1).fill('10:00');
  await sheetOk(); await homeBtn();
  const lin = Object.values((await state()).people).find(x => x.name === '林澈').id;
  // 课表：按人设排一份
  await p.click(L('[data-app="calendar"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-cal-seg button >> text=课表 / 排班')); await p.waitForTimeout(200);
  await p.click(L('.sp-wk-owners .sp-chip >> text=林澈')); await p.waitForTimeout(150);
  await queue(JSON.stringify([
    { title: '语文', kind: 'class', weekday: 1, start: '08:00', end: '08:45', place: '高二3班' },
    { title: '数学', kind: 'class', weekday: 1, start: '09:30', end: '10:15', place: '高二3班' },
    { title: '英语', kind: 'class', weekday: 2, start: '08:00', end: '08:45' },
    { title: '物理', kind: 'class', weekday: 3, start: '10:30', end: '11:15' },
    { title: '篮球训练', kind: 'class', weekday: 1, start: '16:30', end: '18:00', place: '体育馆' },
    { title: '篮球训练', kind: 'class', weekday: 4, start: '16:30', end: '18:00', place: '体育馆' },
  ]));
  await p.click(L('.sp-btn-small >> text=按人设排一份')); await p.waitForTimeout(1500);
  await shot('k1-week');
  await homeBtn();
  // 消息：林澈的回复里带动作描写会被丢掉；“不像 TA”
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-tab:nth-child(2)')); await p.waitForTimeout(150);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(200);
  await p.click(L('.sp-prof-act >> text=发消息')); await p.waitForTimeout(200);
  await queue(upd([
    { type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '上课呢。' } },
    { type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '*揉了揉头发* 下课说' } },
    { type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '想你了嘛～' } },
  ]));
  await p.fill(L('.sp-input'), '在干嘛');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(8000);
  const promptHasBusy = await p.evaluate(() => window.prompts.at(-1).includes('此刻在上课「数学」'));
  const bubble = p.locator(L('.sp-msg:not(.sp-mine) .sp-bubble >> text=想你了嘛')).first();
  await bubble.click({ button: 'right' }); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-pop button:has-text("不像 TA")'); await p.waitForTimeout(200);
  await p.locator('#stphone-root .sp-pane[data-slot="main"] .sp-sheet textarea:visible').fill('TA 不会撒娇，也不会说想你');
  await p.check('#stphone-root .sp-pane[data-slot="main"] .sp-sheet .sp-check >> visible=true');
  await sheetOk(); await p.waitForTimeout(300);
  await shot('c1-chat-after');
  await homeBtn();
  // 钱包账单
  await p.click(L('[data-app="wallet"]')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder^="例如 2000"]'), '800');
  await p.click(L('.sp-btn-primary')); await p.waitForTimeout(200);
  await p.click(L('.sp-cal-seg button >> text=账单')); await p.waitForTimeout(200);
  await p.fill(L('.sp-bill-form input[placeholder^="金额"]'), '15');
  await p.fill(L('.sp-bill-form input[placeholder^="备注"]'), '食堂午饭');
  await p.click(L('.sp-bill-form .sp-btn-primary')); await p.waitForTimeout(300);
  await shot('w1-bills');
  await homeBtn();
  // 信件
  await p.click(L('[data-app="mail"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="写信"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-ml-opts .sp-chip >> text=林澈'));
  await p.click(L('.sp-ml-opts .sp-chip >> text=书信'));
  await p.click(L('.sp-ml-paperpick >> text=花笺'));
  await p.fill(L('input[placeholder="主题（可选）"]'), '那把伞');
  await p.fill(L('.sp-ml-compose'), '那天下雨，谢谢你的伞。\n我洗干净了，周一还你。');
  await shot('m1-compose');
  await p.click(L('.sp-nav-text >> text=寄出')); await p.waitForTimeout(300);
  await p.evaluate(sel => 0, M);
  await queue(upd([{ type: 'mail.send', origin: 'npc_initiative', actor: lin, style: 'letter', days: 1, subject: '回信', content: { text: '伞不急着还。下次下雨，记得自己带一把。——林澈' } }]));
  // 剧情时间往后两天，信送到，触发回信
  await homeBtn();
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="修改地点和天气"]'));
  await p.locator(f).nth(0).fill('2026-03-11'); await p.locator(f).nth(1).fill('20:00');
  await sheetOk(); await homeBtn();
  await p.waitForTimeout(8000);
  const mailPrompt = await p.evaluate(() => window.prompts.some(x => x.includes('谢谢你的伞')));
  // 再往后一天，回信送到
  await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="修改地点和天气"]'));
  await p.locator(f).nth(0).fill('2026-03-13'); await p.locator(f).nth(1).fill('20:00');
  await sheetOk(); await homeBtn();
  await p.waitForTimeout(600);
  await p.click(L('[data-app="mail"]')); await p.waitForTimeout(300);
  await shot('m2-inbox');
  await p.click(L('.sp-ml-item')).catch(() => {}); await p.waitForTimeout(300);
  await shot('m3-read');
  await homeBtn();
  // 五子棋
  await p.click(L('[data-app="games"]')); await p.waitForTimeout(200);
  await shot('g0-games');
  await queue(JSON.stringify({ say: '来。别哭。' }));
  await p.click(L('.sp-gm-card >> text=五子棋'));
  await p.click('#stphone-root .sp-action-item >> text=林澈'); await p.waitForTimeout(900);
  for (const i of [112, 113, 114]) { await p.click(L(`.sp-gm-cell >> nth=${i}`)); await p.waitForTimeout(350); }
  await shot('g1-gomoku');
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(200);
  // 海龟汤
  await queue(JSON.stringify({ soup: '一个人走进餐厅点了一碗海龟汤，喝了一口就哭了。', answer: '他曾在海上遇难，同伴骗他喝的“海龟汤”其实不是海龟。', say: '问吧，只答是或不是。' }));
  await p.click(L('.sp-gm-card >> text=海龟汤'));
  await p.click('#stphone-root .sp-action-item >> text=林澈'); await p.waitForTimeout(300);
  await p.click(L('.sp-btn-small >> text=请 TA 出一碗汤')); await p.waitForTimeout(800);
  await queue(JSON.stringify({ say: '是。' }));
  await p.fill(L('.sp-gm-bar .sp-input'), '他以前喝过海龟汤吗？');
  await p.keyboard.press('Enter'); await p.waitForTimeout(800);
  await shot('g2-soup');
  const s = await state();
  console.log(JSON.stringify({ promptHasBusy, mailPrompt, donts: s.people[lin].donts, rejectedAction: !s.events.some(e => String(e.payload.text ?? '').includes('揉了揉')), schedule: s.events.filter(e => e.type === 'calendar.add').length, mails: s.events.filter(e => e.type === 'mail.send').length, bills: s.bills?.items?.length, errs }, null, 1));
  await b.close();
})();
