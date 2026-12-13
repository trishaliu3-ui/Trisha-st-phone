// 0.11：分享、合并转发、人设变化记录（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const S = '#stphone-root .sp-sheet';
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(t => window.genQueue.push(t), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const upd = ps => '<stphone_update>' + JSON.stringify({ v: 1, proposals: ps }) + '</stphone_update>';
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  for (const n of ['林澈', '苏晚']) {
    await p.click(L('button[aria-label="添加联系人"]'));
    await p.fill(L('input[placeholder^="姓名"]'), n);
    await p.fill(L('textarea'), n === '林澈' ? '冷淡寡言的同桌' : '新室友，爱笑');
    await p.click(L('.sp-btn-primary >> text=创建'));
    await p.waitForTimeout(200);
  }
  const ids = await state().then(s => Object.fromEntries(Object.values(s.people).map(x => [x.name, x.id])));
  await p.click(L('.sp-row >> text=林澈'));
  await p.click(L('.sp-prof-act >> text=发消息'));
  await p.waitForTimeout(200);
  await p.fill(L('.sp-input'), '你周末有空吗'); await p.keyboard.press('Enter');
  await p.click(L('button[aria-label="更多功能"]'));
  await p.click(L('.sp-tool >> text=链接'));
  const ins = p.locator(`${S} input, ${S} textarea`);
  await ins.nth(0).fill('猫咪为什么喜欢纸箱');
  await ins.nth(1).fill('研究发现纸箱让猫有安全感，越小越好。');
  await ins.nth(2).fill('哈哈像不像你');
  await queue(upd([
    { ref: 'a', type: 'dm.send', origin: 'npc_initiative', actor: ids['林澈'], to: 'user', content: { text: '……我不喜欢纸箱。' } },
    { ref: 'b', type: 'dm.send', origin: 'npc_initiative', actor: ids['林澈'], to: 'user', content: { share: { title: '市青少年篮球赛', desc: '周六下午两点，体育馆' } } },
    { ref: 'e', type: 'person.evolve', origin: 'npc_initiative', actor: ids['林澈'], person: { summary: '嘴上冷淡，其实很在意小雨，会主动约她' }, basis: '主动邀请小雨看比赛' },
  ]));
  await p.click(`${S} .sp-btn-primary`);
  await p.waitForTimeout(2600);
  await shot('w1-share-chat');
  // 多选合并转发给苏晚
  await p.locator(L('.sp-msg.sp-mine .sp-bubble')).first().click({ button: 'right' });
  await p.click('#stphone-root .sp-pop button:has-text("多选")');
  await p.waitForTimeout(150);
  for (const c of await p.locator(L('.sp-msg-check')).all()) if (!(await c.isChecked())) await c.check();
  await shot('w2-multiselect');
  await p.click(L('.sp-selectbar .sp-mini-btn'));
  await p.waitForTimeout(200);
  await shot('w3-targets');
  await p.click(L('.sp-row >> text=苏晚'));
  await p.locator(`${S} input`).fill('你看他');
  await p.click(`${S} .sp-btn-primary`);
  await p.waitForTimeout(400);
  // 资料卡：人设变化记录
  await p.click(L('.sp-nav-title-btn'));
  await p.waitForTimeout(200);
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 2000), M);
  await shot('w4-history');
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.click(L('.sp-tab:nth-child(1)'));
  await p.click(L('.sp-row >> text=苏晚'));
  await p.waitForTimeout(300);
  await shot('w5-forwarded');
  const s = await state();
  console.log(JSON.stringify({ types: s.events.map(e => e.type + (e.payload.kind ? ':' + e.payload.kind : '')).join(','), errs }));
  await b.close();
})();
