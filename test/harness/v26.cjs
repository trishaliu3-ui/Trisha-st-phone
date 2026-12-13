// 0.26：通知中心、完整备份 / 恢复、手机浏览器铺满（开发用）
const { chromium, devices } = require('playwright');
const { serve } = require('./serve.cjs');
const fs = require('fs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const R = {};
  const errs = [];
  const setup = async (p, mobile = false) => {
    p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
    p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    p.on('dialog', d => d.accept());
    await serve(p);
    await p.goto('http://127.0.0.1:8765/test/harness/index.html');
    await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
    await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
    await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
    if (mobile) { await p.evaluate(() => window.__stphone?.phone?.show?.()); }
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
    await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(300);
  };
  const p = await b.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  await setup(p);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = (pg, n) => pg.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const upd = ps => '<stphone_update>' + JSON.stringify({ v: 1, proposals: ps }) + '</stphone_update>';
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(200); };
  await p.click(L('[data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn();
  const lin = Object.values((await state()).people).find(x => x.name === '林澈').id;
  // 林澈主动发两条消息
  await queue(upd([{ type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '放学等我一下' } }, { type: 'dm.send', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '有东西给你' } }]));
  await p.click(L('[data-app="messages"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);
  await p.click(L('button[aria-label="刷新"]'));
  await p.waitForTimeout(1200);
  await homeBtn(); await homeBtn();
  // 点状态栏
  await p.click('#stphone-root .sp-statusbar .sp-time'); await p.waitForTimeout(400);
  R.notices = await p.evaluate(() => [...document.querySelectorAll('#stphone-root .sp-nc-item b')].map(x => x.textContent));
  await shot(p, 'n1-center');
  await p.click('#stphone-root .sp-nc-item >> nth=0'); await p.waitForTimeout(500);
  R.openedChat = await p.evaluate(sel => document.querySelector(sel + ' .sp-nav-title')?.textContent, M);
  await homeBtn(); await homeBtn();
  // 拖状态栏仍然能移动手机
  const before = await p.evaluate(() => document.querySelector('#stphone-root').style.transform);
  const sb = await p.locator('#stphone-root .sp-statusbar').boundingBox();
  await p.mouse.move(sb.x + 60, sb.y + 10); await p.mouse.down(); await p.mouse.move(sb.x + 20, sb.y + 40, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
  R.dragStillWorks = before !== (await p.evaluate(() => document.querySelector('#stphone-root').style.transform));
  R.ncAfterDrag = await p.locator('#stphone-root .sp-nc').count();
  // ---------- 备份 ----------
  await p.click(L('[data-app="settings"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-set-link >> text=导出完整备份')); await p.waitForTimeout(300);
  await shot(p, 'b1-export');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#stphone-root .sp-bk-sheet .sp-btn-primary')]);
  const file = out + 'backup-test.zip';
  await dl.saveAs(file);
  R.backupName = dl.suggestedFilename();
  R.backupSize = fs.statSync(file).size;
  // 发一条新消息，然后从备份恢复：这条应该没了
  const before2 = (await state()).events.length;
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.theme.accent = '#123456'; });
  await homeBtn(); await homeBtn();
  await p.click(L('[data-app="messages"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-row >> text=林澈')).catch(() => {});
  await p.waitForTimeout(300);
  await p.fill(L('.sp-input'), '这条是备份以后发的');
  await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  const mid = (await state()).events.length;
  await homeBtn(); await homeBtn();
  await p.click(L('[data-app="settings"]')); await p.waitForTimeout(300);
  if (!(await p.locator(L('.sp-set-link >> text=从备份恢复')).count())) { await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(300); }
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click(L('.sp-set-link >> text=从备份恢复'))]);
  await fc.setFiles(file); await p.waitForTimeout(800);
  await shot(p, 'b2-restore');
  await p.click('#stphone-root .sp-bk-sheet .sp-btn-primary'); await p.waitForTimeout(1500);
  const after = await state();
  R.restore = { before: before2, afterSend: mid, afterRestore: after.events.length, hasNewMsg: after.events.some(e => e.payload?.text === '这条是备份以后发的'), toast: await p.locator('#stphone-root .sp-toast').innerText() };
  R.accentRestored = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.theme.accent);
  // ---------- 手机浏览器 ----------
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const m = await ctx.newPage();
  await setup(m, true);
  await m.waitForTimeout(300);
  R.mobile = await m.evaluate(() => { const r = document.querySelector('#stphone-root'); const b = r.getBoundingClientRect(); return { cls: r.classList.contains('sp-mobile'), w: Math.round(b.width), h: Math.round(b.height), vw: innerWidth, vh: innerHeight }; });
  await m.screenshot({ path: out + 'm1-home.png' });
  await m.click(L('[data-app="messages"]'), { force: true }); await m.waitForTimeout(400);
  await m.screenshot({ path: out + 'm2-messages.png' });
  await m.click('#stphone-root .sp-statusbar .sp-time', { force: true }); await m.waitForTimeout(400);
  await m.screenshot({ path: out + 'm3-notices.png' });
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})();
