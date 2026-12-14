// 0.44：正文里写到的钱的事收进手机（任务 2.3）：人物转账标“正文里”、你花的钱在钱包里待确认（开发用）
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
  const home = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(400); };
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

  // 先设钱包
  await home();
  await p.click(L('[data-app="wallet"]')); await p.waitForTimeout(300);
  await p.fill(L('input[placeholder^="例如"]'), '500');
  await p.click(L('.sp-btn-primary >> text=确定')); await p.waitForTimeout(300);

  // 一段正文：林澈转了 20、你在面馆付了 28、网购了感冒药（没写价）
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 't1', type: 'transfer.send', origin: 'extracted', actor: lin, to: 'user', amount: '20', note: '面钱' },
    { ref: 'w1', type: 'wallet.pay', origin: 'extracted', actor: 'user', payee: '街角面馆', amount: '28', cat: '餐饮' },
    { ref: 'o1', type: 'shop.order', origin: 'extracted', actor: 'user', item: { name: '感冒药' } },
  ] }) + '</stphone_update>');
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '吃完面扫码付了钱' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '你扫码付了 28。林澈说一半算他的，转了 20 过来，备注“面钱”。回宿舍路上你在网上下单了一盒感冒药。' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(4000);
  const st = await state();
  R.events = Object.values(st.events).filter(e => ['transfer.send', 'wallet.pay', 'shop.order'].includes(e.type)).map(e => `${e.type}:${e.origin}:${e.status}`);
  // 钱包页：待确认两条
  await p.waitForTimeout(300);
  R.pendTitles = await p.locator(L('.sp-paypend .sp-moment-pending-title')).allInnerTexts();
  await shot('a1-wallet-pending');
  // 感冒药没写价钱：不填直接记上 → 提示要填
  const drug = L('.sp-paypend:has-text("感冒药")');
  await p.click(`${drug} button >> text=记上`); await p.waitForTimeout(300);
  R.toastNoPrice = await p.locator('#stphone-root .sp-toast.sp-show').innerText().catch(() => '');
  await p.fill(`${drug} input`, '19.5');
  await p.click(`${drug} button >> text=记上`); await p.waitForTimeout(400);
  await p.click(L('.sp-paypend:has-text("街角面馆") button >> text=记上')); await p.waitForTimeout(400);
  R.pendAfter = await p.locator(L('.sp-paypend')).count();
  R.balance = await p.locator(L('.sp-wallet-amt')).innerText().catch(() => '');
  R.ledger = await p.locator(L('.sp-ledger-label')).allInnerTexts();
  await shot('a2-wallet-confirmed');
  // 聊天里林澈的转账卡片标“正文里”
  await home();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-tab:nth-child(1)')).catch(() => {}); await p.waitForTimeout(200);
  await p.click(L('.sp-row-name >> text=林澈')); await p.waitForTimeout(400);
  R.transferTag = await p.locator(L('.sp-transfer-foot .sp-story-tag')).count();
  await shot('a3-chat-transfer');
  // 好物订单
  await home();
  await p.click(L('[data-app="shop"]')).catch(e => errs.push('没找到好物 ' + e.message.slice(0, 60))); await p.waitForTimeout(400);
  await p.click(L('button >> text=订单')).catch(() => {}); await p.waitForTimeout(300);
  R.orders = await p.locator(L('.sp-shop-ohead')).allInnerTexts().catch(() => []);
  await shot('a4-shop-orders');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
