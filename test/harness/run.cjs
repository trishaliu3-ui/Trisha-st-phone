// 在浏览器里用模拟的酒馆接口跑一遍主要流程并截图（开发用）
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
  const emit = (...a) => p.evaluate(a => window.SillyTavern.getContext().eventSource.emit(...a), a);
  const shot = name => p.screenshot({ path: out + name + '.png' });
  const tf = () => p.evaluate(() => document.getElementById('stphone-root').style.transform);
  const ctl = n => p.hover('#stphone-root .sp-statusbar').then(() => p.click(`#stphone-root .sp-controls .sp-ctl:nth-child(${n})`));

  await emit('chat_id_changed');
  await p.keyboard.press('Alt+P');
  await p.waitForTimeout(300);
  await shot('0-lock');
  await p.click('#stphone-root .sp-lock-hint');
  await p.waitForTimeout(300);
  await shot('1-home-folded');

  // 合上状态：通讯录 → 添加当前角色 → 发消息
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-grid [data-app="contacts"]');
  await p.click('#stphone-root .sp-nav-right button[aria-label="添加联系人"]');
  await p.click('#stphone-root .sp-cell-primary');
  await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind) .sp-row');
  await p.click('text=发消息');
  const pid = await p.evaluate(() => Object.keys(window.mock.chatMetadata.stphone.people)[0]);
  await p.evaluate(pid => {
    window.genQueue.push('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ ref: 'm1', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: pid, to: 'user', content: { text: '到了。你呢？\n路上小心。' } }] }) + '</stphone_update>');
  }, pid);
  await p.fill('#stphone-root .sp-input', '到家了吗？');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(2400);
  await shot('2-chat-folded');

  // 展开整屏：消息 App 两栏
  await ctl(2);
  await p.waitForTimeout(300);
  await shot('3-home-unfolded');
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-dock [data-app="messages"]');
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-row');
  await p.waitForTimeout(400);
  await shot('4-messages-unfolded');

  // 分屏：左消息、右广场（建设中）
  await ctl(3);
  await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-dock [data-app="messages"]');
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-row');
  await p.click('#stphone-root .sp-pane-right .sp-dock [data-app="square"]');
  await p.waitForTimeout(400);
  await shot('5-split');

  // 合上 → 外观：链子挂饰、机身颜色转盘
  await ctl(2);
  await p.waitForTimeout(200);
  await ctl(4);
  await p.waitForTimeout(300);
  await p.selectOption('#stphone-root .sp-settings section:nth-child(3) select', 'chain');
  await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-settings section:nth-child(1) button.sp-set-color');
  await p.waitForTimeout(200);
  const wheel = await p.locator('#stphone-root .sp-wheel').boundingBox();
  await p.mouse.click(wheel.x + wheel.width * 0.8, wheel.y + wheel.height * 0.35);
  await p.waitForTimeout(300);
  await shot('7-appearance');
  const body = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.theme.bodyColor);
  console.log('bodyColor', body);
  await p.click('#stphone-root .sp-settings section:nth-child(2) select');
  await p.selectOption('#stphone-root .sp-settings section:nth-child(2) select', 'none');
  await p.waitForTimeout(300);
  await shot('8-nocase');
  // 拖动边界
  const box = await p.locator('#stphone-root .sp-case').boundingBox();
  await p.mouse.move(box.x + 4, box.y + 200);
  await p.mouse.down();
  await p.mouse.move(-500, -500, { steps: 5 });
  await p.mouse.up();
  const t1 = await tf();
  const sb = await p.locator('#stphone-root .sp-statusbar .sp-time').boundingBox();
  await p.mouse.move(sb.x + 5, sb.y + 5);
  await p.mouse.down();
  await p.mouse.move(3000, 3000, { steps: 5 });
  await p.mouse.up();
  const t2 = await tf();
  await p.setViewportSize({ width: 900, height: 560 });
  await p.waitForTimeout(200);
  const t3 = await tf();
  await shot('6-small-window');
  console.log(JSON.stringify({ t1, t2, t3, errs }, null, 1));
  await b.close();
})();
