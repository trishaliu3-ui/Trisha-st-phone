// 0.81：消息表情回应（任务 6.6）。
// A. 默认关：长按 TA 的消息没有那排表情；私聊提示词里没有 msg.react。
// B. 打开后：提示词里有“表情回应”；人物点的爱心显示在你那条气泡角上。
// C. 长按 TA 的消息，点 😂：气泡角出现你点的（高亮）；存进事件；下一次提示词里标着“（回应：…）”。
// D. 再点同一个取消；E. 390 宽手机：长按菜单不出屏；F. 关掉后胶囊不显示；没有页面错误。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v81.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const fs = require('fs');
const out = process.argv[2] || './shots/';
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const setS = o => p.evaluate(o => Object.assign(window.SillyTavern.getContext().extensionSettings.stphone, o), o);
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '沈既白', summary: '二十六岁的摄影师', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const lin = Object.values((await state()).people).find(x => x.name === '沈既白').id;
  await setS({ replyMode: 'auto', autoReply: true });
  await p.click(L('.sp-row >> text=沈既白')); await p.waitForTimeout(300);
  await p.click(L('.sp-prof-act >> text=发消息')); await p.waitForTimeout(400);

  /** 发一句，模型回 proposals；返回这次发出去的 system 提示词 */
  const send = async (text, proposals) => {
    const n = await p.evaluate(() => (window.systems || []).length);
    await queue(`<stphone_update>{"v":1,"proposals":${JSON.stringify(proposals)}}</stphone_update>`);
    await p.fill(L('.sp-input textarea, textarea.sp-input, .sp-compose textarea'), text);
    await p.keyboard.press('Enter'); await p.waitForTimeout(3000);
    return (await p.evaluate(n => (window.systems || []).slice(n), n)).join('\n');
  };
  const msgId = async (actor, text) => (await state()).events.find(e => e.type === 'dm.send' && e.actor === actor && e.payload.text === text)?.id;
  const bubbleOf = id => L(`.sp-msg[data-id="${id}"]`);

  // A 默认关
  const s0 = await send('我到家了', [{ ref: 'm1', type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '今天被老板夸了' } }]);
  const mine1 = await msgId('user', '我到家了');
  const his1 = await msgId(lin, '今天被老板夸了');
  R.sent = !!mine1 && !!his1;
  R.offNoRule = s0.length > 0 && !s0.includes('msg.react');
  await p.click(`${bubbleOf(his1)} .sp-bubble`, { button: 'right' }); await p.waitForTimeout(200);
  R.offNoPicker = (await p.locator('#stphone-root .sp-pop').count()) === 1 && (await p.locator('#stphone-root .sp-react-pick').count()) === 0;
  await p.evaluate(() => document.querySelector('#stphone-root .sp-pop')?.remove());

  // B 打开：人物点一个爱心
  await setS({ reactions: true });
  const s1 = await send('明天一起吃饭？', [{ ref: 'r1', type: 'msg.react', origin: 'npc_initiative', actor: lin, refers: mine1, emoji: '爱心' }, { ref: 'm2', type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '好啊' } }]);
  R.onRule = s1.includes('表情回应') && s1.includes('msg.react');
  R.npcReact = (await state()).events.some(e => e.type === 'msg.react' && e.actor === lin && e.payload.target === mine1 && e.payload.emoji === 'heart');
  R.npcChip = ((await p.locator(`${bubbleOf(mine1)} .sp-react-chip`).textContent().catch(() => '')) || '').includes('❤️');
  await shot('b1-npc-heart');

  // C 你点 😂
  await p.click(`${bubbleOf(his1)} .sp-bubble`, { button: 'right' }); await p.waitForTimeout(200);
  R.picker = (await p.locator('#stphone-root .sp-react-pick button').count()) === 6;
  await shot('c1-picker');
  await p.click('#stphone-root .sp-react-pick button[aria-label="哈哈"]'); await p.waitForTimeout(500);
  R.popClosed = (await p.locator('#stphone-root .sp-pop').count()) === 0;
  R.myChip = (await p.locator(`${bubbleOf(his1)} .sp-react-chip.sp-on`).count()) === 1 && ((await p.locator(`${bubbleOf(his1)} .sp-react-chip`).textContent()) || '').includes('😂');
  R.saved = (await state()).events.some(e => e.type === 'msg.react' && e.actor === 'user' && e.payload.target === his1 && e.payload.emoji === 'haha');
  await shot('c2-my-haha');
  await send('哈哈哈', []);
  const u = await p.evaluate(() => (window.prompts || []).slice(-1)[0] || '');
  R.noteInPrompt = typeof u === 'string' && u.includes('今天被老板夸了（回应：') && u.includes('😂');

  // D 再点同一个取消
  await p.click(`${bubbleOf(his1)} .sp-bubble`, { button: 'right' }); await p.waitForTimeout(200);
  R.pickerOn = (await p.locator('#stphone-root .sp-react-pick button.sp-on').count()) === 1;
  await p.click('#stphone-root .sp-react-pick button[aria-label="哈哈"]'); await p.waitForTimeout(500);
  R.removed = (await p.locator(`${bubbleOf(his1)} .sp-react-chip`).count()) === 0;

  // E 390 宽：长按菜单不出屏
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(500);
  await p.click(`${bubbleOf(his1)} .sp-bubble`, { button: 'right' }); await p.waitForTimeout(250);
  await shot('e1-mobile-picker');
  R.mobileFits = await p.evaluate(() => {
    const pop = document.querySelector('#stphone-root .sp-pop');
    const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]');
    if (!pop || !pane) return false;
    const a = pop.getBoundingClientRect(), b = pane.getBoundingClientRect();
    return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1;
  });
  await p.evaluate(() => document.querySelector('#stphone-root .sp-pop')?.remove());

  // F 关掉：胶囊不显示
  await setS({ reactions: false });
  await send('睡了', []);
  R.offHidden = (await p.locator(L('.sp-react-chip')).count()) === 0;

  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  console.log(Object.values(R).every(Boolean) && !errs.length ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
