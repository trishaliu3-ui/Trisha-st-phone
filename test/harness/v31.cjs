// 0.31：正文卡片居中和跟随外观、写法方案、删信 / 全部已读、清空通话、素材库多选删除、默认主屏和文件夹、表情分页、滑块±（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  p.on('dialog', d => (d.type() === 'prompt' ? d.accept('重口') : d.accept()));
  await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => document.querySelector('#stphone-root .sp-ask .sp-ask-ok')?.click()).observe(document.body, { subtree: true, childList: true })); });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const set = () => p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); };
  const back = async (n = 3) => { for (let i = 0; i < n; i++) await p.click(L('button[aria-label="返回"]'), { timeout: 800 }).catch(() => {}); };
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await shot('a1-home-default');
  R.home = await p.evaluate(sel => ({ dock: [...document.querySelectorAll(sel + ' .sp-dock .sp-app')].map(x => x.dataset.app), grid: [...document.querySelectorAll(sel + ' .sp-grid > .sp-app')].map(x => x.dataset.app) }), M);

  // 导入林澈
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const lin = Object.values((await state()).people)[0].id;
  await homeBtn(); await homeBtn();

  // 正文卡片：居中 + 跟随外观
  await p.evaluate(async ({ lin }) => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看了眼手机' });
    window.mock.chat.push({ name: '林澈', is_user: false, mes: '他发来一条消息。', swipe_id: 0 });
    window.genQueue.push('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ ref: 'd', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: '到了' } }] }) + '</stphone_update>');
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, { lin });
  await p.waitForTimeout(900);
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="story"]')); await p.waitForTimeout(250);
  await p.locator(L('.sp-set-row:has-text("卡片位置") select')).selectOption('center'); await p.waitForTimeout(300);
  R.receipt = await p.evaluate(() => { const h = document.querySelector('.stphone-receipt-host'); const c = document.querySelector('.stphone-receipt'); return h ? { align: h.dataset.align, items: getComputedStyle(h).alignItems, card: getComputedStyle(c).backgroundColor, varSet: !!document.documentElement.style.getPropertyValue('--spr-card') } : null; });
  await p.locator('#chat').screenshot({ path: out + 'a2-receipt.png' });
  // 滑块 ± 按钮
  await shot('a3-model');
  // 写法方案：另存、改、恢复默认
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="writing"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-link >> text=写法方案')); await p.waitForTimeout(250);
  await p.locator(L('.sp-set-section:has-text("额外要求") textarea')).first().fill('不用颜文字');
  await p.locator(L('.sp-set-section:has-text("额外要求") textarea')).first().dispatchEvent('change');
  await p.click(L('.sp-mini-btn >> text=另存为新方案')); await p.waitForTimeout(250);
  console.log('SHEETS', await p.evaluate(() => [...document.querySelectorAll('#stphone-root .sp-sheet')].map(x => [x.querySelector('.sp-sheet-title')?.textContent, x.getBoundingClientRect().height, getComputedStyle(x.parentElement).display])));
  await p.locator('#stphone-root .sp-sheet input >> visible=true').fill('重口');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(250);
  await shot('a4-writing');
  R.profiles = (await set()).writingProfiles?.map(x => [x.name, x.extraReq]);
  await p.click(L('.sp-mini-btn >> text=恢复默认')); await p.waitForTimeout(250);
  R.afterReset = [(await set()).writingActive, (await set()).extraReq];
  await back(); await homeBtn(); await homeBtn();

  // 信笺：日常邮件、全部已读、删除
  await p.click(L('[data-app="mail"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-ml-base')); await p.waitForTimeout(400);
  R.mails = (await state()).events.filter(e => e.type === 'mail.send').length;
  await shot('b1-mail');
  await p.click(L('.sp-ml-allread')); await p.waitForTimeout(300);
  R.read = (await state()).mailRead?.length;
  await p.click(L('.sp-ml-item >> nth=0')); await p.waitForTimeout(300);
  await p.click(L('button[aria-label="删除"]')); await p.waitForTimeout(400);
  R.mailsLeft = await p.locator(L('.sp-ml-item')).count();
  await homeBtn(); await homeBtn();

  // 素材库：上传两张后选“没在用的”删除
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  await back();
  await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(250);
  await p.click(L('>> text=素材库')); await p.waitForTimeout(300);
  await p.evaluate(async () => {
    const mk = c => new Promise(r => { const cv = document.createElement('canvas'); cv.width = cv.height = 8; cv.getContext('2d').fillStyle = c; cv.getContext('2d').fillRect(0, 0, 8, 8); cv.toBlob(b => r(new File([b], c + '.png', { type: 'image/png' }))); });
    const m = await import('/dist/index.js').catch(() => null);
    window.__files = [await mk('red'), await mk('blue')];
  });
  await p.click(L('.sp-lib-tabs .sp-chip >> nth=1')); await p.waitForTimeout(250);
  const chooser = p.waitForEvent('filechooser');
  await p.click(L('.sp-lib-add')).catch(() => {});
  const fc = await chooser.catch(() => null);
  if (fc) {
    const fs = require('fs'), path = require('path'), os = require('os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v31-')); fs.chmodSync(dir, 0o755);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(path.join(dir, 'a.png'), png); fs.writeFileSync(path.join(dir, 'b.png'), png);
    await fc.setFiles([path.join(dir, 'a.png'), path.join(dir, 'b.png')]);
    await p.waitForTimeout(900);
  }
  R.libBefore = await p.locator(L('.sp-lib-cell')).count();
  await p.click(L('.sp-lib-pick')); await p.waitForTimeout(250);
  await p.click(L('.sp-lib-selbar .sp-mini-btn >> text=选没在用的')); await p.waitForTimeout(250);
  await shot('c1-lib-select');
  await p.click(L('.sp-lib-selbar .sp-danger')); await p.waitForTimeout(600);
  R.libAfter = await p.locator(L('.sp-lib-cell')).count();
  await back(4); await homeBtn(); await homeBtn();

  // 表情面板分页
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(250);
  await back();
  await p.click(L('.sp-tab:nth-child(1)')).catch(() => {}); await p.waitForTimeout(200);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(300);
  await p.click(L('button[aria-label="表情"]')); await p.waitForTimeout(300);
  R.stTabs = await p.locator(L('.sp-st-tabs button')).allInnerTexts();
  await p.click(L('.sp-st-tabs button >> text=内置')); await p.waitForTimeout(200);
  await shot('d1-stickers');
  await homeBtn(); await homeBtn();
  // 编辑主屏：＋文件夹
  await p.click(L('.sp-grid [data-app="calendar"]'), { button: 'right' }); await p.waitForTimeout(300);
  await p.click(L('.sp-home-newf')); await p.waitForTimeout(250);
  await p.click('#stphone-root .sp-folder-pickone >> nth=0'); await p.click('#stphone-root .sp-folder-pickone >> nth=1');
  await shot('d2-newfolder');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(300);
  R.folders = Object.values((await set()).home.folders).map(f => [f.name, f.apps.length]);
  await shot('d3-home');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
