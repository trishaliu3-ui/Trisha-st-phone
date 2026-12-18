// 0.52：导出聊天记录（任务 3.5）——聊天页 ⋯ 导出 .txt、设置里勾选好几个导出 .zip（开发用）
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
  const fs = require('fs');
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }, { name: '许宁安', summary: '学姐', speechStyle: '温和' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  const xu = Object.values(st0.people).find(x => x.name === '许宁安').id;
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  // 正文里林澈发来 3 条（一张图、一段语音），你回了 1 条；许宁安发来 1 条
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-07', time: '22:40', basis: '' },
    { ref: 'm0', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: '在吗' } },
    { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { image: '一张写满的卷子' } },
    { ref: 'm2', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { voice: '明天记得带伞' } },
    { ref: 'u1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin, content: { text: '知道了' } },
    { ref: 'x1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: xu, to: 'user', content: { text: '周六社团别迟到' } },
  ] }) + '</stphone_update>');
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '晚上十点四十，手机亮了。林澈发来：“在吗”，又发来一张写满的卷子和一段语音。你回他：“知道了”。许宁安也发来：“周六社团别迟到”。' });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1500);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(400);

  // 1. 聊天页 ⋯ → 导出聊天记录 → 下载 .txt
  await p.click(L('.sp-nav-right button >> nth=-1')); await p.waitForTimeout(200);
  R.menu = await p.locator(L('.sp-menu button')).allInnerTexts();
  const [d1] = await Promise.all([p.waitForEvent('download', { timeout: 4000 }), p.click(L('.sp-menu >> text=导出聊天记录'))]);
  R.file1 = d1.suggestedFilename();
  R.text1 = fs.readFileSync(await d1.path(), 'utf8');
  await p.waitForTimeout(200);
  R.toast1 = await toast();

  // 2. 设置 → 数据与存储 → 导出聊天记录：两个会话，全不选 / 全选，导出 zip
  await p.click(L('.sp-nav-btn')).catch(() => {}); await p.waitForTimeout(200);
  await p.click(L('.sp-nav-btn')).catch(() => {}); await p.waitForTimeout(300);
  await p.click(M + ' .sp-dock [data-app="settings"]').catch(() => {}); await p.waitForTimeout(300);
  if (!(await p.locator(L('.sp-cell >> text=数据与存储')).count())) { await p.click(L('.sp-nav-btn')).catch(() => {}); await p.waitForTimeout(300); await p.click(M + ' [data-app="settings"]'); await p.waitForTimeout(300); }
  await p.click(L('.sp-cell >> text=数据与存储')); await p.waitForTimeout(500);
  await p.click(L('.sp-set-row >> text=导出聊天记录')); await p.waitForTimeout(300);
  const S = '#stphone-root .sp-ex-sheet';
  R.rows = await p.locator(S + ' .sp-check-row').allInnerTexts();
  R.okLabel = await p.locator(S + ' .sp-btn-primary').innerText();
  await shot('x1-sheet');
  await p.click(S + ' .sp-btn-plain >> text=全不选'); await p.waitForTimeout(100);
  R.okDisabled = await p.locator(S + ' .sp-btn-primary').isDisabled();
  await p.click(S + ' .sp-btn-plain >> text=全选'); await p.waitForTimeout(100);
  const [d2] = await Promise.all([p.waitForEvent('download', { timeout: 4000 }), p.click(S + ' .sp-btn-primary')]);
  R.file2 = d2.suggestedFilename();
  R.zipBytes = fs.statSync(await d2.path()).size;
  R.sheetGone = (await p.locator(S).count()) === 0;
  R.toast2 = await toast();
  // 3. 只选一个 → .txt
  await p.click(L('.sp-set-row >> text=导出聊天记录')); await p.waitForTimeout(300);
  await p.locator(S + ' .sp-check-row').nth(1).click(); await p.waitForTimeout(100);
  const [d3] = await Promise.all([p.waitForEvent('download', { timeout: 4000 }), p.click(S + ' .sp-btn-primary')]);
  R.file3 = d3.suggestedFilename();
  // 4. 窄屏下弹窗不溢出
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(400);
  await p.click(L('.sp-set-row >> text=导出聊天记录')).catch(() => {}); await p.waitForTimeout(300);
  R.narrow = await p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { w: Math.round(r.width), right: Math.round(r.right), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight }; }, S);
  await shot('x2-narrow');

  const t = R.text1;
  R.check = {
    title: /^\ufeff?聊天记录：林澈/.test(t),
    day: t.includes('—— 2026年3月7日 星期六 ——'),
    lines: ['林澈：在吗', '林澈：[图片] 一张写满的卷子', '林澈：[语音', '明天记得带伞', '知道了（正文里）'].every(s => t.includes(s)),
    order: t.indexOf('在吗') < t.indexOf('知道了'),
    noOther: !t.includes('周六社团'),
    menu: R.menu.includes('导出聊天记录'),
    file1: /^stphone-chat-\d{4}-\d\d-\d\d-\d{6}\.txt$/.test(R.file1),
    rows: R.rows.length === 2,
    zip: /^stphone-chats-.*\.zip$/.test(R.file2) && R.zipBytes > 200 && R.sheetGone,
    file3: /\.txt$/.test(R.file3),
    disabled: R.okDisabled,
    narrow: !!R.narrow && R.narrow.right <= R.narrow.vw && R.narrow.bottom <= R.narrow.vh,
  };
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  console.log(Object.values(R.check).every(Boolean) && !errs.length ? 'V52 OK' : 'V52 FAIL');
  await b.close();
})();
