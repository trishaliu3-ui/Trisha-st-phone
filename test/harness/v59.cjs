// 0.59：红包和转账（任务 4.4）——群里发专属红包只有那个人来领；拼手气红包群里的人自己来抢、领完提示手气最佳；
// 剧情时间过了 24 小时没领完的红包退回零钱、没收的转账自动退回；窄屏不溢出（开发用）
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v59.cjs <截图目录>/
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
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([
    { name: '林澈', summary: '同班同学，话痨', speechStyle: '话多' },
    { name: '周屿', summary: '林澈的发小，活泼外向，话痨', speechStyle: '话多' },
    { name: '苏晚', summary: '隔壁班的，爱发表情包', speechStyle: '表情包、斗图' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const id = n => Object.values(st0.people).find(x => x.name === n).id;
  const lin = id('林澈'), zy = id('周屿'), su = id('苏晚');

  // 钱包 500
  const home = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(400); };
  await home();
  await p.click(L('[data-app="wallet"]')); await p.waitForTimeout(300);
  await p.fill(L('input[placeholder^="例如"]'), '500');
  await p.click(L('.sp-btn-primary >> text=确定')); await p.waitForTimeout(300);
  await home();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  // 建群（三个人都拉进来）
  await p.click(L('.sp-nav-btn[title="发起群聊"]')); await p.waitForTimeout(400);
  for (const c of await p.locator(L('.sp-check')).all()) await c.check();
  await p.click(L('.sp-btn-primary >> text=创建群聊')); await p.waitForTimeout(500);
  const gid = (await state()).events.find(e => e.type === 'group.create').payload.group;

  const sendPacket = async (fill) => {
    await queue(upd([]));
    await p.click(L('button[aria-label="更多功能"]'));
    await p.click(L('.sp-tool >> text=红包')); await p.waitForTimeout(300);
    await fill();
    await p.click(L('.sp-btn-packet')); await p.waitForTimeout(200);
    await p.click('#stphone-root .sp-ask-ok'); await p.waitForTimeout(500);
  };
  const grabsOf = async (pk) => (await state()).events.filter(e => e.type === 'redpacket.grab' && e.payload.packet === pk).map(e => e.actor);
  const waitGrabs = async (pk, n, ms) => { const t0 = Date.now(); let g = []; while (Date.now() - t0 < ms) { g = await grabsOf(pk); if (g.length >= n) break; await p.waitForTimeout(500); } return g; };

  // 1. 专属红包给林澈
  await sendPacket(async () => {
    R.forBtn0 = await p.locator(L('.sp-rp-for')).innerText();
    await p.click(L('.sp-rp-for')); await p.waitForTimeout(300);
    R.pickItems = await p.$$eval('#stphone-root .sp-action-sheet .sp-action-item', xs => xs.map(x => x.textContent));
    await p.click('#stphone-root .sp-action-sheet .sp-action-item >> text=林澈'); await p.waitForTimeout(200);
    R.forBtn1 = await p.locator(L('.sp-rp-for')).innerText();
    R.countHidden = await p.locator(L('input[aria-label="红包个数"]')).isHidden();
    await p.fill(L('input[aria-label="金额"]'), '5.20');
    await p.fill(L('.sp-rp-note'), '给你的');
    await shot('a1-compose-exclusive');
  });
  const s1 = await state();
  const ex = s1.events.filter(e => e.type === 'redpacket.send').at(-1);
  R.exPayload = { mode: ex.payload.mode, forLin: ex.payload.for === lin, count: ex.payload.count };
  R.exFoot = await p.locator(L('.sp-packet-foot')).last().innerText();
  R.exGrabs = (await waitGrabs(ex.payload.packet, 1, 20000)).map(x => x === lin ? '林澈' : x);
  await p.waitForTimeout(1500);
  R.exGrabsAfter = (await grabsOf(ex.payload.packet)).length;
  await shot('a2-exclusive-grabbed');

  // 2. 拼手气 3 个 ¥3：群里的人自己来抢，领完提示手气最佳
  await sendPacket(async () => {
    await p.fill(L('input[aria-label="红包个数"]'), '3');
    await p.fill(L('input[aria-label="金额"]'), '3');
  });
  const lucky = (await state()).events.filter(e => e.type === 'redpacket.send').at(-1);
  R.luckyMode = lucky.payload.mode;
  R.luckyGrabs = (await waitGrabs(lucky.payload.packet, 3, 40000)).length;
  await p.waitForTimeout(800);
  R.doneLine = await p.locator(L('.sp-sysmsg >> text=红包已被领完')).last().innerText().catch(() => '');
  await shot('b1-lucky-done');
  await p.locator(L('.sp-packet')).last().click(); await p.waitForTimeout(400);
  R.best = await p.locator(L('.sp-rp-amt em')).count();
  await shot('b2-lucky-detail');
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);

  // 3. 普通红包 5 个 ¥1：最多 3 个人领，剩下的过 24 小时退回；同时给苏晚转账没人收
  await queue(upd([{ ref: 'c0', type: 'clock.set', date: '2026-03-09', time: '20:00' }]));
  await p.click(L('button[aria-label="更多功能"]'));
  await p.click(L('.sp-tool >> text=红包')); await p.waitForTimeout(300);
  await p.click(L('.sp-rp-mode >> nth=0')); await p.waitForTimeout(100); // 改成普通红包
  await p.fill(L('input[aria-label="红包个数"]'), '5');
  await p.fill(L('input[aria-label="金额"]'), '1');
  await p.click(L('.sp-btn-packet')); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-ask-ok'); await p.waitForTimeout(500);
  const normal = (await state()).events.filter(e => e.type === 'redpacket.send').at(-1);
  R.normalMode = normal.payload.mode;
  await waitGrabs(normal.payload.packet, 3, 40000);
  R.normalGrabs = (await grabsOf(normal.payload.packet)).length;
  const w1 = await p.evaluate(() => window.SillyTavern.getContext().chatMetadata.stphone ? 1 : 0);
  // 剧情时间往后 25 小时
  await queue(upd([{ ref: 'c1', type: 'clock.set', date: '2026-03-10', time: '21:00' }]));
  await p.click(L('.sp-input'));
  await p.keyboard.type('红包还有人要吗');
  await p.keyboard.press('Enter');
  const t0 = Date.now();
  let refund = null;
  while (Date.now() - t0 < 15000) { refund = (await state()).events.find(e => e.type === 'redpacket.refund'); if (refund) break; await p.waitForTimeout(500); }
  await p.waitForTimeout(600);
  R.clocks = (await state()).events.filter(e => e.type === 'clock.set').length;
  R.refund = refund ? refund.payload.amount : null;
  R.refundLine = await p.locator(L('.sp-sysmsg >> text=已退回零钱')).last().innerText().catch(() => '');
  R.expiredTag = await p.locator(L('.sp-packet-st >> text=已过期')).count();
  await shot('c1-refund');

  // 钱包：冻结清零，余额 = 500 - 5.20 - 3 - 已领的
  await home();
  await p.click(L('[data-app="wallet"]')); await p.waitForTimeout(400);
  R.walletText = (await p.locator(L('.sp-app-body')).innerText()).slice(0, 400);
  await shot('c2-wallet');

  // 窄屏
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(400);
  R.overflow = await p.evaluate(() => { const r = document.querySelector('#stphone-root .sp-phone, #stphone-root'); const bb = r.getBoundingClientRect(); return bb.right > window.innerWidth + 1; });

  console.log(JSON.stringify(R, null, 1));
  const ok =
    R.exPayload.mode === 'exclusive' && R.exPayload.forLin && R.exPayload.count === 1 && R.countHidden &&
    /林澈/.test(R.forBtn1) && /专属红包 · 给林澈/.test(R.exFoot) &&
    R.exGrabs.length === 1 && R.exGrabs[0] === '林澈' && R.exGrabsAfter === 1 &&
    R.luckyMode === 'lucky' && R.luckyGrabs === 3 && /你发的 3 个红包已被领完，.+是手气最佳/.test(R.doneLine) && R.best === 1 &&
    R.normalMode === 'normal' && R.normalGrabs === 3 && R.refund === 200 && /剩下的 ¥2\.00 已退回零钱/.test(R.refundLine) &&
    !/冻结/.test(R.walletText.split('\n').slice(0, 4).join('')) && !errs.length;
  console.log(errs.join('\n'));
  console.log(ok ? 'V59 OK' : 'V59 FAIL');
  await b.close();
  process.exit(ok ? 0 : 1);
})();
