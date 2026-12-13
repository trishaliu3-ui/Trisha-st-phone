// 好友申请、AI 补全人物、群主移出成员、侧边小窗重排的浏览器流程（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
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
  const queue = text => p.evaluate(t => window.genQueue.push(t), text);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);

  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P');
  await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-lock-hint');
  await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('button[aria-label="添加联系人"]'));

  // AI 补全
  await p.fill(L('input[placeholder^="姓名"]'), '陈默');
  await queue('{"name":"陈默","summary":"隔壁班的体育委员，话少但可靠","speechStyle":"短句，不爱用表情"}');
  await p.click(L('.sp-mini-btn >> text=AI 补全'));
  await p.waitForTimeout(500);
  const filled = await p.evaluate(sel => document.querySelector(sel + ' textarea').value, M);
  // 改成发送好友申请
  await p.click(L('.sp-seg-btn >> text=发送好友申请'));
  await p.fill(L('input[placeholder^="申请附言"]'), '我是隔壁班的');
  await shot('e1-add-form');
  const chen = () => state().then(s => Object.values(s.people).find(x => x.name === '陈默')?.id);
  await p.click(L('.sp-btn-primary >> text=创建'));
  await p.waitForTimeout(300);
  const cid = await chen();
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 'a', type: 'contact.respond', origin: 'npc_initiative', actor: cid, action: 'accept' },
    { ref: 'b', type: 'dm.send', origin: 'npc_initiative', actor: cid, to: 'user', content: { text: '嗯，加了。' } },
  ] }) + '</stphone_update>');
  await p.waitForTimeout(2300);
  await p.click(L('.sp-cell >> text=新的朋友'));
  await p.waitForTimeout(200);
  await shot('e2-requests');
  await p.click(L('.sp-nav button[aria-label="返回"]'));

  // 当前角色直接添加 + 一个剧情人物（非联系人）
  await p.click(L('button[aria-label="添加联系人"]'));
  await p.fill(L('input[placeholder^="姓名"]'), '林澈');
  await p.click(L('.sp-btn-primary >> text=创建'));
  await p.waitForTimeout(200);
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '我在食堂遇到了学姐' });
    window.mock.chat.push({ name: '林澈', is_user: false, mes: '学姐许宁朝你点点头，说要加你微信。', swipe_id: 0 });
    window.genQueue.push('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
      { ref: 'n', type: 'person.create', origin: 'extracted', person: { name: '许宁', summary: '学生会的学姐' } },
      { ref: 'r', type: 'contact.request', origin: 'extracted', actor: '$n', content: { text: '我是许宁～' } },
    ] }) + '</stphone_update>');
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(900);
  await shot('e3-contacts');

  // 建群并移出成员
  await p.click(L('.sp-tab:nth-child(1)'));
  await p.click(L('button[aria-label="发起群聊"]'));
  for (const c of await p.locator(L('.sp-check')).all()) await c.check();
  await p.click(L('.sp-btn-primary'));
  await p.waitForTimeout(300);
  await p.click(L('button[aria-label="更多"]'));
  await p.click(L('.sp-menu >> text=群聊信息'));
  await p.waitForTimeout(200);
  await p.click(L('.sp-mini-btn >> text=移出'));
  await p.locator(L('.sp-check')).first().check();
  await p.click(L('.sp-btn-danger'));
  await p.waitForTimeout(300);
  await shot('e4-group-info');
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.waitForTimeout(200);
  await shot('e5-group-chat');

  // 展开 → 消息放到侧边小窗 → 换回主窗口：两栏/单栏自动切换
  await p.hover('#stphone-root .sp-statusbar');
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)');
  await p.waitForTimeout(400);
  await shot('e6-unfolded-restore');
  await p.click('#stphone-root .sp-rail-home');
  await p.click(L('.sp-dock [data-app="settings"]'));
  await p.click('#stphone-root .sp-rail-item:has-text("消息") .sp-rail-app', { button: 'right' });
  await p.click('#stphone-root .sp-rail-menu >> text=放到侧边小窗');
  await p.waitForTimeout(400);
  await shot('e7-side-messages');
  await p.click('#stphone-root .sp-sidebar-btn[aria-label="和主窗口互换"]');
  await p.waitForTimeout(400);
  await shot('e8-swapped');

  const s = await state();
  console.log(JSON.stringify({ filled, contacts: Object.keys(s.contacts).length, people: Object.values(s.people).map(x => x.name), errs }, null, 1));
  await b.close();
})();
