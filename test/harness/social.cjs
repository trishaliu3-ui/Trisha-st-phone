// 群聊、转账、朋友圈、背景与气泡图片的浏览器流程（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const path = require('path');
const out = process.argv[2] || './shots/';

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 860 } });
  const errs = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  await p.waitForTimeout(400);
  const shot = name => p.screenshot({ path: out + name + '.png' });
  const L = sel => `#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind) ${sel}`;
  const queue = obj => p.evaluate(o => window.genQueue.push('<stphone_update>' + JSON.stringify(o) + '</stphone_update>'), obj);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  /** App 会保留上次的页面；需要从首页开始时一路点返回 */
  const toRoot = async () => {
    for (let i = 0; i < 6; i++) {
      const b = p.locator(L('.sp-nav button[aria-label="返回"]'));
      if (!(await b.count())) return;
      await b.first().click();
      await p.waitForTimeout(80);
    }
  };

  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P');
  await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-lock-hint');
  await p.waitForTimeout(300);

  // 联系人：当前角色 + 新建人物
  await p.click(L('.sp-dock [data-app="messages"]'));
  await toRoot();
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('button[aria-label="添加联系人"]'));
  await p.fill(L('input[placeholder^="姓名"]'), '林澈');
  await p.click(L('.sp-btn-primary >> text=创建'));
  await p.waitForTimeout(200);
  await p.click(L('button[aria-label="添加联系人"]'));
  await p.fill(L('input[placeholder^="姓名"]'), '苏晚');
  await p.fill(L('textarea'), '新室友，爱笑，学设计');
  await p.click(L('.sp-btn-primary'));
  await p.waitForTimeout(300);
  const st = await state();
  const [lin, su] = Object.values(st.people).map(x => x.id);

  // 钱包初始化
  await p.click(L('.sp-tab:nth-child(4)'));
  await p.click(L('>> text=服务 · 钱包'));
  await p.fill(L('input[placeholder^="例如"]'), '500');
  await p.click(L('.sp-btn-primary'));
  await p.waitForTimeout(300);
  await p.click(L('.sp-nav .sp-nav-btn'));

  // 发起群聊
  await p.click(L('.sp-tab:nth-child(1)'));
  await p.click(L('button[aria-label="发起群聊"]'));
  await p.fill(L('input[placeholder^="群名称"]'), '302 寝室');
  for (const c of await p.locator(L('.sp-check')).all()) await c.check();
  await queue({ v: 1, proposals: [
    { ref: 'a', type: 'group.send', origin: 'npc_initiative', group: '__G__', actor: su, content: { text: '欢迎欢迎！今晚火锅？' } },
    { ref: 'b', type: 'group.send', origin: 'npc_initiative', group: '__G__', actor: lin, content: { text: '可以。' } },
  ] });
  await p.click(L('.sp-btn-primary'));
  await p.waitForTimeout(300);
  const gid = Object.values((await state()).convs).find(c => c.kind === 'group').personId;
  await p.evaluate(g => { window.genQueue = window.genQueue.map(x => x.replaceAll('__G__', g)); }, gid);
  await p.fill(L('.sp-input'), '大家好，我是新来的～');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(2300);
  await shot('s1-group');

  // 私聊转账：林澈收下
  await p.click(L('.sp-nav .sp-nav-btn'));
  await p.waitForTimeout(200);
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L(`.sp-row >> text=林澈`));
  await p.click(L('>> text=发消息'));
  await p.click(L('.sp-plus'));
  await p.click(L('.sp-tool >> text=转账'));
  await p.fill(L('.sp-tf-input'), '9999');
  await p.click(L('.sp-btn-green'));
  await p.click('#stphone-root .sp-pay .sp-btn-green');
  await p.waitForTimeout(200);
  const insufficient = await p.locator('#stphone-root .sp-toast').textContent();
  await p.fill(L('.sp-tf-input'), '36.5');
  await p.click(L('.sp-tf-remark'));
  await p.fill('#stphone-root .sp-sheet input', '上次的奶茶');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary');
  await p.click(L('.sp-btn-green'));
  await p.waitForTimeout(200);
  await shot('s2a-pay');
  await p.click('#stphone-root .sp-pay .sp-btn-green');
  await p.waitForTimeout(300);
  const tid = Object.values((await state()).events).find(e => e.type === 'transfer.send').payload.transfer;
  await queue({ v: 1, proposals: [
    { ref: 'r', type: 'transfer.respond', actor: lin, transfer: tid, action: 'accept' },
    { ref: 'm', type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '收到了，下次我请。' } },
    { ref: 't', type: 'transfer.send', origin: 'npc_initiative', actor: lin, to: 'user', amount: 12, note: '电影票', basis: '他替你买了票，你先付的钱' },
  ] });
  await p.waitForTimeout(2600);
  await shot('s2-transfer');

  // 点开林澈的转账卡片收款
  await p.click(L('.sp-other .sp-transfer'));
  await p.waitForTimeout(300);
  await shot('s2b-detail');
  await p.click(L('.sp-tf-actions .sp-btn-green'));
  await p.waitForTimeout(400);
  await shot('s2c-received');
  const wallet = await p.evaluate(() => document.querySelector('#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind) .sp-tf-state')?.textContent);
  await p.click(L('.sp-nav .sp-nav-btn'));

  // 朋友圈：发一条，苏晚评论点赞
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.click(L('.sp-dock [data-app="messages"]'));
  await toRoot();
  await p.click(L('.sp-tab:nth-child(3)'));
  await p.click(L('>> text=朋友圈'));
  await p.click(L('button[aria-label="发朋友圈"]'));
  await p.fill('#stphone-root .sp-sheet textarea', '搬进新寝室的第一天');
  await p.fill('#stphone-root .sp-sheet input', '书桌上摆着一盆小绿萝');
  await queue({ v: 1, proposals: [] });
  await p.click('#stphone-root .sp-sheet .sp-btn-primary');
  await p.waitForTimeout(300);
  const post = Object.values((await state()).events).find(e => e.type === 'moment.post').id;
  await p.evaluate(() => { window.genQueue = []; });
  await queue({ v: 1, proposals: [
    { ref: 'l', type: 'moment.like', actor: su, post },
    { ref: 'c', type: 'moment.comment', actor: su, post, content: { text: '绿萝是我挑的！' } },
    { ref: 'p', type: 'moment.post', actor: lin, content: { text: '', image: '球场边的晚霞' } },
  ] });
  await p.waitForTimeout(2300);
  await shot('s3-moments');

  // 聊天背景与气泡图片
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.click(L('.sp-dock [data-app="settings"]'));
  await toRoot();
  const upload = async (rowText, file) => {
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click(L(`.sp-set-row:has-text("${rowText}") .sp-mini-btn`))]);
    await fc.setFiles(path.join(__dirname, file));
    await p.waitForTimeout(400);
  };
  await upload('背景图片', 'bg.png');
  await upload('我的气泡图片', 'bubble.png');
  const theme = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.theme);
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.click(L('.sp-dock [data-app="messages"]'));
  await toRoot();
  await p.click(L('.sp-tab:nth-child(1)'));
  await p.click(L('.sp-row >> text=302 寝室'));
  await p.waitForTimeout(400);
  await shot('s4-bg');

  // 正文卡片：正文后自动更新出群消息和转账
  await p.evaluate(async ({ gid, su }) => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '我看了眼手机消息' });
    window.mock.chat.push({ name: '林澈', is_user: false, mes: '寝室群里苏晚又在发消息。', swipe_id: 0 });
    window.genQueue.push('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ ref: 'g', type: 'group.send', origin: 'extracted', group: gid, actor: su, content: { text: '火锅订好啦，七点！' } }] }) + '</stphone_update>');
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, { gid, su });
  await p.waitForTimeout(800);
  await shot('s5-receipt');

  // 风格检查：深色模式下的转账、朋友圈、钱包
  const home = () => p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await home();
  await p.click(L('.sp-dock [data-app="settings"]'));
  await toRoot();
  await p.click(L('.sp-set-row:has-text("深色模式") .sp-switch'));
  await p.waitForTimeout(200);
  await home();
  await p.click(L('.sp-dock [data-app="messages"]'));
  await toRoot();
  await p.click(L('.sp-row >> text=林澈'));
  await p.waitForTimeout(300);
  await shot('d1-dark-chat');
  await p.click(L('.sp-mine .sp-transfer'));
  await p.waitForTimeout(200);
  await shot('d2-dark-detail');
  await p.click(L('.sp-nav .sp-nav-btn'));
  await p.click(L('.sp-plus'));
  await p.click(L('.sp-tool >> text=转账'));
  await p.waitForTimeout(200);
  await shot('d3-dark-transfer');
  await home();
  await p.click(L('.sp-dock [data-app="messages"]'));
  await toRoot();
  await p.click(L('.sp-tab:nth-child(3)'));
  await p.click(L('>> text=朋友圈'));
  await p.waitForTimeout(300);
  await shot('d4-dark-moments');
  await home();
  await p.click(L('.sp-grid [data-app="wallet"]'));
  await p.waitForTimeout(200);
  await shot('d5-dark-wallet');
  // 浅色；展开：左侧应用栏，主窗口聊天，钱包放到侧边小窗
  await home();
  await p.click(L('.sp-dock [data-app="settings"]'));
  await toRoot();
  await p.click(L('.sp-set-row:has-text("深色模式") .sp-switch'));
  await p.waitForTimeout(200);
  await p.hover('#stphone-root .sp-statusbar');
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)');
  await p.waitForTimeout(400);
  await p.click('#stphone-root .sp-rail-home');
  await shot('u1-unfolded-home');
  await p.click(L('.sp-grid [data-app="wallet"]'));
  await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-rail-home');
  await p.click(L('.sp-dock [data-app="messages"]'));
  await toRoot();
  await p.click(L('.sp-row >> text=林澈'));
  await p.waitForTimeout(300);
  await shot('u2-unfolded-chat');
  await p.click('#stphone-root .sp-rail-item:has-text("钱包") .sp-rail-app', { button: 'right' });
  await p.click('#stphone-root .sp-rail-menu >> text=放到侧边小窗');
  await p.waitForTimeout(300);
  await p.hover('#stphone-root .sp-rail-item:has-text("消息")');
  await shot('u3-side-window');
  await p.click('#stphone-root .sp-sidebar-btn[aria-label="和主窗口互换"]');
  await p.waitForTimeout(300);
  await shot('u4-swapped');
  await p.click('#stphone-root .sp-sidebar-btn[aria-label="退出"]');
  await p.waitForTimeout(300);
  await shot('u5-closed');
  const rail = await p.evaluate(() => [...document.querySelectorAll('#stphone-root .sp-rail-name')].map(x => x.textContent));
  console.log('rail', JSON.stringify(rail));

  const fin = await state();
  console.log(JSON.stringify({ insufficient, wallet, chatBgImage: !!theme.chatBgImage, mineImage: !!theme.mineImage, events: fin.events.length, injectLast: (await p.evaluate(() => window.injections.at(-1))).slice(0, 300), errs }, null, 1));
  await b.close();
})();
