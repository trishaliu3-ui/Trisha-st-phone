// 0.51：多选删除（任务 3.4）——聊天里长按“从这条往上全选”、全选、三种删法（开发用）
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
  const toast = () => p.locator('#stphone-root .sp-toast.sp-show').innerText().catch(() => '');
  const longPress = async sel => { const box = await p.locator(sel).boundingBox(); await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up(); await p.waitForTimeout(250); };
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
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  // 正文里林澈发来 4 条，你回了 1 条
  const texts = ['在吗', '明天的卷子带了没', '借我抄一下选择题', '请你喝奶茶'];
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    ...texts.map((t, i) => ({ ref: 'm' + i, type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: t } })),
    { ref: 'u1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin, content: { text: '自己写' } },
  ] }) + '</stphone_update>');
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '手机连着震。林澈发来：“在吗”“明天的卷子带了没”“借我抄一下选择题”“请你喝奶茶”。你回他：“自己写”。' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1500);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(400);
  R.bubbles = await p.locator(L('.sp-bubble')).allInnerTexts();

  // 1. 长按第三条 → 菜单里有“多选”“从这条往上全选”
  await longPress(L('.sp-bubble >> text=借我抄一下选择题'));
  R.menu = await p.locator('#stphone-root .sp-pop button').allInnerTexts();
  await p.click('#stphone-root .sp-pop button >> text=从这条往上全选'); await p.waitForTimeout(300);
  R.barAfterUpTo = await p.locator(L('.sp-selectbar')).innerText();
  R.boxes = await p.locator(L('.sp-sel-box')).count();
  R.boxesOn = await p.locator(L('.sp-sel-box.sp-on')).count();
  R.composerHidden = await p.locator(L('.sp-composer.sp-hidden')).count();
  await shot('a1-upto');
  // 2. 点第一条取消勾、点最后一条勾上
  await p.click(L('.sp-bubble >> text=在吗')); await p.waitForTimeout(200);
  await p.click(L('.sp-bubble >> text=自己写')); await p.waitForTimeout(200);
  R.barAfterToggle = await p.locator(L('.sp-selectbar-n')).innerText();
  // 3. 全选 / 全不选
  await p.click(L('.sp-sel-all')); await p.waitForTimeout(200);
  R.barAll = await p.locator(L('.sp-selectbar-n')).innerText();
  R.allLabel = await p.locator(L('.sp-sel-all')).innerText();
  await p.click(L('.sp-sel-all')); await p.waitForTimeout(200);
  R.barNone = await p.locator(L('.sp-selectbar-n')).innerText();
  R.delDisabled = await p.locator(L('.sp-sel-del')).isDisabled();
  // 4. 选“借我抄”“请你喝奶茶”“自己写” → 删除 → 三种删法（撤回只 1 条能用）
  for (const t of ['借我抄一下选择题', '请你喝奶茶', '自己写']) { await p.click(L(`.sp-bubble >> text=${t}`)); await p.waitForTimeout(120); }
  await p.click(L('.sp-sel-del')); await p.waitForTimeout(300);
  R.options = await p.locator('#stphone-root .sp-choose-opt').allInnerTexts();
  await shot('a2-choose');
  await p.click('#stphone-root .sp-choose-opt >> text=只从我手机里删'); await p.waitForTimeout(500);
  R.toastLocal = await toast();
  R.afterLocal = await p.locator(L('.sp-bubble')).allInnerTexts();
  R.selectingAfter = await p.locator(L('.sp-chat.sp-selecting')).count();
  const st = await state();
  R.trash = (st.trash || []).map(x => x.label);
  await shot('a3-after-local');
  // 5. 再多选两条 → 当没发生过
  await longPress(L('.sp-bubble >> text=在吗'));
  await p.click('#stphone-root .sp-pop button >> text=多选'); await p.waitForTimeout(200);
  await p.click(L('.sp-bubble >> text=明天的卷子带了没')); await p.waitForTimeout(150);
  // 多选时长按 = 从这条往上全选（已经全选上了）
  R.barBeforeForget = await p.locator(L('.sp-selectbar-n')).innerText();
  await p.click(L('.sp-sel-del')); await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-choose-opt >> text=当没发生过'); await p.waitForTimeout(400);
  // 正文里写到的已经算进那一楼正文了：问一次“只抹掉手机里的”
  R.askForget = await p.locator('#stphone-root .sp-ask:not(.sp-choose) .sp-ask-box').innerText().catch(() => '');
  await shot('a3b-ask');
  if (R.askForget) { await p.click('#stphone-root .sp-ask-ok'); await p.waitForTimeout(500); }
  R.toastForget = await toast();
  R.afterForget = await p.locator(L('.sp-bubble')).allInnerTexts();
  R.revoked = (await state()).revokedEvents.length;
  // 6. 合并转发还在：长按 → 多选 → 合并转发按钮
  await p.evaluate(async () => { const es = window.SillyTavern.getContext().eventSource; window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '（没写手机）' }); window.renderChat(); });
  R.bubblesLeft = await p.locator(L('.sp-bubble')).count();
  R.forwardBtn = await p.locator(L('.sp-selectbar button >> text=合并转发')).count();
  // 窄屏
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
  await shot('a4-narrow');
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})();
