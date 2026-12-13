// 0.18：商店（开发用）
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
  const homeBtn = () => p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  const setTime = async (d, t) => {
    await homeBtn(); await p.waitForTimeout(200);
    await p.click(L('[data-app="weather"]')); await p.waitForTimeout(200);
    await p.click(L('button[aria-label="修改地点和天气"]'));
    const f = '#stphone-root .sp-pane[data-slot="main"] .sp-sheet input:visible';
    await p.locator(f).nth(0).fill(d); await p.locator(f).nth(1).fill(t);
    await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(200);
    await homeBtn(); await p.waitForTimeout(200);
  };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少，篮球队，最近训练扭伤了手腕', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn(); await p.waitForTimeout(200);
  await p.click(L('[data-app="wallet"]')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder^="例如 2000"]'), '800');
  await p.click(L('.sp-btn-primary')); await p.waitForTimeout(200);
  await setTime('2026-03-07', '10:00');
  const lin = Object.values((await state()).people).find(x => x.name === '林澈').id;
  const item = (name, price, extra = {}) => ({ type: 'shop.item', item: { name, price, shop: '青川优选', desc: '', category: '零食', days: 1, rating: 4.8, sold: 1200, reviews: [{ name: '橘子汽水', stars: 5, text: '回购第三次了，甜度刚好' }, { name: 'z***9', stars: 3, text: '包装有点压扁，味道还行' }], ...extra } });
  await queue(upd([
    item('【三只松鼠同款】草莓大福 6 枚装 冷链', 26.8, { orig: 39.9, image: '粉白色大福切开露出整颗草莓', tags: ['冷链', '新品'], options: [{ name: '口味', values: ['草莓', '芒果', '抹茶'] }], days: 0.2 }),
    item('无线降噪耳机 Air 轻巧款', 199, { category: '数码', image: '奶白色耳机盒半开', shop: '声动数码', days: 2 }),
    item('冬季加厚围巾 羊绒混纺', 69, { category: '服饰', image: '灰蓝格纹围巾叠放', options: [{ name: '颜色', values: ['灰蓝', '燕麦', '酒红'] }], days: 2 }),
    item('考试必备 速干中性笔 12 支', 15.9, { category: '文具', image: '一排黑色中性笔', days: 1 }),
  ]));
  await p.click(L('.sp-dock [data-app="shop"]')); await p.waitForTimeout(900);
  await shot('s1-home');
  await p.click(L('.sp-shop-card >> text=草莓大福')); await p.waitForTimeout(250);
  await p.click(L('.sp-chip >> text=抹茶'));
  await shot('s2-item');
  await p.click(L('.sp-shop-add')); await p.waitForTimeout(200);
  await p.click(L('.sp-nav button[aria-label="返回"]')); await p.waitForTimeout(150);
  await p.click(L('.sp-tab[data-tab="cart"]')); await p.waitForTimeout(150);
  await shot('s3-cart');
  await p.click(L('.sp-shop-buy')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder^="例如：青川一中"]'), '青川一中 女生宿舍 3 号楼');
  await shot('s4-checkout');
  await p.click(L('.sp-shop-bar .sp-shop-buy')); await p.waitForTimeout(300);
  // 送礼
  await p.click(L('.sp-tab[data-tab="home"]')); await p.waitForTimeout(150);
  await queue(upd([
    item('专业运动护腕 加压绷带款 一对', 39, { category: '运动', for: lin, reason: '他最近训练扭到手腕，打球时戴着能护住', image: '黑色护腕', days: 2 }),
    item('篮球主题钥匙扣 金属', 19.9, { category: '饰品', for: lin, reason: '小小的，不会让他觉得太正式', days: 2 }),
    item('暖手宝 充电款', 59, { category: '家居', for: lin, reason: '冬天放学路上用得到', days: 2 }),
  ]));
  await p.click(L('.sp-shop-gift'));
  await p.click('#stphone-root .sp-action-item >> text=林澈'); await p.waitForTimeout(800);
  await shot('s5-gift-list');
  await p.click(L('.sp-shop-card >> text=护腕')); await p.waitForTimeout(200);
  await p.click(L('.sp-shop-barbtn[aria-label="送人"]')); await p.waitForTimeout(200);
  await p.fill(L('input[placeholder^="写给 TA 的话"]'), '别再扭到了');
  await shot('s6-gift-checkout');
  await p.click(L('.sp-shop-bar .sp-shop-buy')); await p.waitForTimeout(300);
  await p.click(L('.sp-nav button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(150);
  await p.click(L('.sp-nav button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(150);
  await p.click(L('.sp-tab[data-tab="orders"]')); await p.waitForTimeout(150);
  await shot('s7-orders');
  // 剧情时间往前走两天：礼物送到，林澈回应
  await queue(upd([{ type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '……护腕收到了。谁让你买的' } }]));
  await setTime('2026-03-09', '12:00');
  await p.waitForTimeout(7500);
  await p.click(L('.sp-dock [data-app="shop"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-shop-ocard >> text=护腕')); await p.waitForTimeout(250);
  await shot('s8-order-delivered');
  const s = await state();
  const lastDm = s.events.filter(e => e.type === 'dm.send' && e.actor === lin).map(e => e.payload.text);
  const giftPrompt = await p.evaluate(() => window.prompts.find(x => x.includes('礼物刚刚送到了')) ? true : false);
  // 展开
  await p.hover('#stphone-root .sp-case');
  await p.click('#stphone-root .sp-controls button[aria-label="展开"]'); await p.waitForTimeout(900);
  await p.click(L('.sp-tab[data-tab="home"]')).catch(() => {}); await p.waitForTimeout(200);
  await p.click(L('.sp-shop-card >> text=围巾')); await p.waitForTimeout(250);
  await shot('s9-wide');
  const w = await p.evaluate(() => document.querySelector('#stphone-root .sp-pane[data-slot="main"] .sp-shop-body')?.textContent.length);
  console.log(JSON.stringify({ orders: s.events.filter(e => e.type === 'shop.order').map(e => [e.payload.to === 'user' ? 'self' : 'gift', e.payload.total]), lastDm, giftPrompt, cart: s.shop?.cart?.length, errs }, null, 1));
  await b.close();
})();
