// 0.58：群功能（任务 4.3）——群聊信息里发群公告、设我在本群的昵称、开免打扰；聊天顶上的群公告条（能关）；
// 打“@”弹出群成员；有人 @ 我的群昵称时消息列表显示“[有人@我]”，免打扰时不算未读；窄屏不溢出（开发用）
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v58.cjs <截图目录>/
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
    { name: '林澈', summary: '高二（3）班学生，篮球队，话少', speechStyle: '短句' },
    { name: '周屿', summary: '林澈的发小，同班同学，话痨', speechStyle: '话多' },
    { name: '周老师', summary: '高二（3）班班主任，教数学', speechStyle: '严肃' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const id = n => Object.values(st0.people).find(x => x.name === n).id;
  const lin = id('林澈'), zy = id('周屿'), teacher = id('周老师');
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  // 建群“高二（3）班”
  await p.click(L('.sp-nav-btn[title="发起群聊"]')); await p.waitForTimeout(400);
  await p.click(L('.sp-group-ideas .sp-chip >> text=高二（3）班')); await p.waitForTimeout(150);
  await p.click(L('.sp-btn-primary >> text=创建群聊')); await p.waitForTimeout(500);
  const gid = (await state()).events.find(e => e.type === 'group.create').payload.group;

  // 1. 群聊信息：群公告、我在本群的昵称、免打扰
  await p.click(L('.sp-nav-right button >> nth=-1')); await p.waitForTimeout(200);
  await p.click(L('.sp-menu >> text=群聊信息')); await p.waitForTimeout(300);
  await p.click(L('.sp-notice-cell')); await p.waitForTimeout(200);
  await p.locator('#stphone-root .sp-sheet textarea').fill('周五前交报名表，周六八点校门口集合');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary'); await p.waitForTimeout(400);
  R.noticeVal = await p.locator(L('.sp-notice-cell .sp-cell-val')).innerText();
  await p.click(L('.sp-nick-cell')); await p.waitForTimeout(200);
  await p.locator('#stphone-root .sp-sheet input').fill('三班小雨');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary'); await p.waitForTimeout(400);
  R.nickVal = await p.locator(L('.sp-nick-cell .sp-cell-val')).innerText();
  await p.click(L('.sp-mute-cell .sp-switch, .sp-mute-cell input')); await p.waitForTimeout(400);
  const st1 = await state();
  R.notice = st1.events.filter(e => e.type === 'group.notice').map(e => e.payload.text);
  R.nicks = st1.groupNicks;
  R.muted = st1.convs['grp_' + gid]?.muted;
  R.muteHint = await p.locator(L('.sp-hint >> text=免打扰')).count();
  await shot('a1-info');
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);

  // 2. 聊天顶上的群公告条、聊天里的系统提示
  R.bar = await p.locator(L('.sp-notice-bar:not(.sp-hidden) .sp-notice-text')).innerText().catch(() => '');
  R.sys = await p.locator(L('.sp-sysmsg >> text=修改了群公告')).count();
  await shot('b1-bar');

  // 3. 打“@”弹出群成员，选周屿
  await p.click(L('.sp-input'));
  await p.keyboard.type('周六@');
  await p.waitForTimeout(300);
  R.pickTitle = await p.locator('#stphone-root .sp-action-sheet .sp-sheet-title').innerText().catch(() => '');
  R.pickItems = await p.$$eval('#stphone-root .sp-action-sheet .sp-action-item', xs => xs.map(x => x.textContent));
  await p.click('#stphone-root .sp-action-sheet .sp-action-item >> text=周屿'); await p.waitForTimeout(200);
  R.inputVal = await p.locator(L('.sp-input')).inputValue();

  // 4. 发出去，周屿 @ 我的群昵称回一句；回到消息列表
  await queue(upd([
    { ref: 'a', type: 'group.send', origin: 'npc_initiative', group: gid, actor: zy, content: { text: '@三班小雨 我去，带球' } },
    { ref: 'b', type: 'group.send', origin: 'npc_initiative', group: gid, actor: lin, content: { text: '我也去' } },
  ]));
  await p.keyboard.type('去打球吗');
  await p.click(L('.sp-send'));
  await p.waitForTimeout(2800);
  R.sent = (await state()).events.filter(e => e.type === 'group.send' && e.actor === 'user').map(e => e.payload.text).at(-1);
  // 关掉群公告条
  await p.click(L('.sp-notice-x')); await p.waitForTimeout(200);
  R.barHidden = await p.locator(L('.sp-notice-bar.sp-hidden')).count();
  R.seen = await p.evaluate(g => localStorage.getItem('sp-notice-seen-' + g), gid);
  // 把这两条标成没读（回消息列表前）：直接改 readSeq，模拟收起时收到
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);
  await p.evaluate(g => { const s = window.mock.chatMetadata.stphone; s.convs['grp_' + g].readSeq = s.events.find(e => e.type === 'group.send' && e.actor === 'user' && /去打球吗/.test(e.payload.text)).seq; }, gid);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed')); await p.waitForTimeout(500);
  await p.click(L('.sp-tab:nth-child(1)')).catch(() => {}); await p.waitForTimeout(300);
  const row = p.locator(L('.sp-list .sp-row')).first();
  R.atme = await row.locator('.sp-atme').count();
  R.mute = await row.locator('.sp-row-mute').count();
  R.unread = await row.locator('.sp-unread').innerText().catch(() => 'none');
  await shot('c1-list');

  // 5. 窄屏：群公告条和聊天不出屏幕
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(500);
  await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('sp-notice-seen-')).forEach(k => localStorage.removeItem(k)));
  await row.click(); await p.waitForTimeout(500);
  R.narrow = await p.evaluate(sel => { const el = document.querySelector(sel); if (!el) return { n: 0 }; const r = el.getBoundingClientRect(); return { n: 1, over: r.right > window.innerWidth + 0.5 || el.scrollWidth > el.clientWidth + 1 }; }, L('.sp-notice-bar:not(.sp-hidden)'));
  await shot('d1-narrow');

  const ok =
    /周五前交报名表/.test(R.noticeVal) && R.nickVal === '三班小雨' && R.notice.at(-1) === '周五前交报名表，周六八点校门口集合' && R.nicks?.[gid] === '三班小雨' && R.muted === true && R.muteHint >= 1 &&
    /群公告/.test(R.bar) && /周五前交报名表/.test(R.bar) && R.sys >= 1 &&
    R.pickTitle === '选择提醒的人' && R.pickItems[0] === '所有人' && R.pickItems.includes('周屿') && R.inputVal === '周六@周屿 ' &&
    R.sent === '周六@周屿 去打球吗' && R.barHidden === 1 && Number(R.seen) > 0 &&
    R.atme === 1 && R.mute === 1 && R.unread === '1' &&
    R.narrow.n === 1 && !R.narrow.over &&
    !errs.length;
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.join('\n'));
  console.log(ok ? 'V58 OK' : 'V58 FAIL');
  await b.close();
  process.exit(ok ? 0 : 1);
})();
