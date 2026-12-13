// 0.10 新功能的浏览器流程：主题、导入人物、资料卡、表情、语音、位置、红包、长按菜单、摇一摇（开发用）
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
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = sel => `${M} ${sel}`;
  const shot = name => p.screenshot({ path: out + name + '.png' });
  const phoneShot = name => p.locator('#stphone-root').screenshot({ path: out + name + '.png' });
  const queue = text => p.evaluate(t => window.genQueue.push(t), text);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const upd = proposals => '<stphone_update>' + JSON.stringify({ v: 1, proposals }) + '</stphone_update>';

  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await shot('v0-launcher');
  await p.keyboard.press('Alt+P');
  await p.waitForTimeout(300);
  await shot('v1-lock-page');
  await p.click('#stphone-root .sp-lock-hint');
  await p.waitForTimeout(300);
  await phoneShot('v2-home-porcelain');

  // 通讯录 → 从世界书导入
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await phoneShot('v3-contacts-empty');
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([
    { name: '林澈', summary: '高二（3）班，话少，冷淡但细心，篮球队', speechStyle: '短句', signature: '嗯。', relation: '同桌' },
    { name: '许宁', summary: '高三，学生会副会长，温柔干练', speechStyle: '礼貌，爱用～', signature: '今天也要加油' },
    { name: '周屿', summary: '林澈的发小，话痨，爱开玩笑', speechStyle: '感叹号多', signature: '人生苦短' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取'));
  await p.waitForTimeout(600);
  await phoneShot('v4-import-list');
  const importPrompt = await p.evaluate(() => window.prompts.at(-1));
  await p.click(L('.sp-btn-primary >> text=添加所选'));
  await p.waitForTimeout(300);
  await phoneShot('v5-contacts');

  // 资料卡：上传头像
  const lin = await state().then(s => Object.values(s.people).find(x => x.name === '林澈').id);
  await p.click(L('.sp-row >> text=林澈'));
  await p.waitForTimeout(200);
  await p.on('dialog', d => d.accept());
  await p.click(L('.sp-prof-av'));
  await p.waitForTimeout(200);
  p.once('filechooser', fc => fc.setFiles(path.join(__dirname, 'bg.png')));
  await p.click('#stphone-root .sp-lib-sheet .sp-lib-add');
  await p.waitForTimeout(800);
  await phoneShot('v6-profile');

  // 发消息：文字、语音、位置、表情
  await p.click(L('.sp-prof-act >> text=发消息'));
  await p.waitForTimeout(200);
  await p.fill(L('.sp-input'), '在吗');
  await p.keyboard.press('Enter');
  await p.click(L('button[aria-label="语音"]'));
  await p.fill(L('.sp-input'), '我到校门口了，你出来吧');
  await p.keyboard.press('Enter');
  await p.click(L('button[aria-label="语音"]'));
  await p.click(L('button[aria-label="表情"]'));
  await p.waitForTimeout(100);
  await phoneShot('v7-sticker-panel');
  await p.click(L('.sp-st-tile[title="抱抱"]'));
  await p.click(L('button[aria-label="更多功能"]'));
  await phoneShot('v8-tools');
  await p.click(L('.sp-tool >> text=位置'));
  await p.fill('#stphone-root .sp-sheet input', '学校东门的便利店');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary');
  await p.waitForTimeout(200);
  // 对方回复：语音 + 表情 + 红包 + 拍一拍
  await queue(upd([
    { ref: 'a', type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { voice: '来了，等我两分钟' } },
    { ref: 'b', type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { sticker: '好的' } },
    { ref: 'c', type: 'redpacket.send', origin: 'npc_initiative', actor: lin, to: 'user', amount: 6.66, note: '请你喝奶茶', basis: '让她等了' },
    { ref: 'd', type: 'pat', origin: 'npc_initiative', actor: lin, target: 'user' },
  ]));
  await p.waitForTimeout(2600);
  await phoneShot('v9-chat-rich');
  // 长按菜单
  const mine = p.locator(L('.sp-msg.sp-mine .sp-bubble')).first();
  await mine.click({ button: 'right' });
  await p.waitForTimeout(150);
  await phoneShot('v10-longpress');
  await p.click('#stphone-root .sp-pop button:has-text("撤回")');
  await p.waitForTimeout(300);
  // 打开红包
  await p.click(L('.sp-packet'));
  await p.waitForTimeout(200);
  await phoneShot('v11-envelope');
  await p.click('#stphone-root .sp-env-open');
  await p.waitForTimeout(500);
  await phoneShot('v12-packet-detail');
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.waitForTimeout(200);
  await phoneShot('v13-chat-after');

  // 群聊发红包，人物抢
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.waitForTimeout(200);
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.waitForTimeout(200);
  const ids = await state().then(s => Object.values(s.people).map(x => x.id));
  await p.evaluate(() => 0);
  // 钱包
  await p.click(L('.sp-tab:nth-child(4)'));
  await phoneShot('v14-me');
  await p.click(L('.sp-cell >> text=服务 · 钱包'));
  await p.fill(L('input[placeholder^="例如 2000"]'), '500');
  await p.click(L('.sp-btn-primary'));
  await p.waitForTimeout(200);
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.click(L('.sp-tab:nth-child(1)'));
  await p.click(L('button[aria-label="发起群聊"]'));
  for (const c of await p.locator(L('.sp-check')).all()) await c.check();
  await p.click(L('.sp-btn-primary'));
  await p.waitForTimeout(300);
  await p.click(L('button[aria-label="更多功能"]'));
  await p.click(L('.sp-tool >> text=红包'));
  await p.fill(L('input[aria-label="红包个数"]'), '3');
  await p.fill(L('input[aria-label="金额"]'), '30');
  await p.fill(L('.sp-rp-note'), '周末快乐');
  await phoneShot('v15-rp-compose');
  await p.click(L('.sp-btn-packet'));
  await p.waitForTimeout(300);
  const s1 = await state();
  const packet = s1.events.find(e => e.type === 'redpacket.send' && e.actor === 'user').payload.packet;
  const gid = s1.events.find(e => e.type === 'group.create').payload.group;
  await queue(upd([
    { ref: 'g1', type: 'redpacket.grab', origin: 'npc_initiative', actor: ids[1], packet },
    { ref: 'g2', type: 'redpacket.grab', origin: 'npc_initiative', actor: ids[2], packet },
    { ref: 'g3', type: 'group.send', origin: 'npc_initiative', actor: ids[2], group: gid, content: { text: '谢谢老板！！' } },
  ]));
  await p.waitForTimeout(2600);
  await phoneShot('v16-group-packet');

  // 摇一摇
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.click(L('.sp-tab:nth-child(3)'));
  await p.click(L('.sp-cell >> text=摇一摇'));
  await queue(JSON.stringify({ name: '阿遥', summary: '隔壁职高的吉他手，常在便利店门口练琴', speechStyle: '懒洋洋', signature: '弦断了再换', distance: '320米' }));
  await p.click(L('.sp-shake-btn'));
  await p.waitForTimeout(700);
  await phoneShot('v17-shake');

  // 设置：主题与控件
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.click(L('.sp-dock [data-app="settings"]'));
  await p.waitForTimeout(200);
  await phoneShot('v18-settings-top');
  await p.click(L('.sp-set-cat[data-cat="look"]')); await p.waitForTimeout(250);
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 2600), M);
  await phoneShot('v19-settings-behavior');
  await p.click(L('.sp-theme-card >> text=黑金'));
  await p.waitForTimeout(200);
  await p.evaluate(sel => (document.querySelector(sel + ' .sp-app-body').scrollTop = 0), M);
  await phoneShot('v20-settings-noir');
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.waitForTimeout(200);
  await phoneShot('v21-home-noir');
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(1)'));
  await p.click(L('.sp-row >> text=林澈'));
  await p.waitForTimeout(200);
  await phoneShot('v22-chat-noir');
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.click(L('.sp-dock [data-app="settings"]'));
  await p.waitForTimeout(250);
  if (!(await p.locator(L('.sp-theme-card')).count())) { await p.click(L('.sp-set-cat[data-cat="look"]')); await p.waitForTimeout(250); }
  await p.click(L('.sp-theme-card >> text=莫兰迪'));
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar');
  await p.waitForTimeout(200);
  await phoneShot('v23-home-morandi');
  await shot('v24-page-morandi');
  await p.keyboard.press('Alt+P');
  await p.waitForTimeout(200);
  await shot('v25-decor');

  const s = await state();
  console.log(JSON.stringify({
    people: Object.values(s.people).map(x => `${x.name}:${x.source}:${x.avatar ? 'img' : ''}`),
    contacts: Object.keys(s.contacts).length,
    types: s.events.map(e => e.type).join(','),
    importPromptHasWorld: importPrompt.includes('许宁') && importPrompt.includes('青川'),
    errs,
  }, null, 1));
  await b.close();
})();
