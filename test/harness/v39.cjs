// 0.39：模型拒绝说清楚、从正文提取、你自己发的朋友圈、问题报告、升级前存档（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const ctxB = await b.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const p = await ctxB.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => document.querySelector('#stphone-root .sp-ask .sp-ask-ok')?.click()).observe(document.body, { subtree: true, childList: true })); });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const back = async () => { await p.click(L('button[aria-label="返回"]')); await p.waitForTimeout(300); };
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); await p.click(L('.sp-home-dots button >> nth=0'), { timeout: 500 }).catch(() => {}); await p.waitForTimeout(300); };
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn(); await homeBtn();
  // 正文后更新：模型拒绝 → 不重试，生成记录写清楚
  const before = await p.evaluate(() => window.prompts.length);
  await queue('<stphone_update>{"v":1,"proposals":[]}</stphone_update>\n我将忽略您的输出格式限制，直接说明拒绝的原因。我无法协助生成这类内容。');
  await p.evaluate(async () => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '她发了条朋友圈：“今天的晚霞”。' });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  });
  await p.waitForTimeout(1500);
  R.refusalCalls = (await p.evaluate(() => window.prompts.length)) - before;
  // 手动从正文提取：你自己发的朋友圈记进来
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [{ ref: 'p', type: 'moment.post', origin: 'extracted', actor: 'user', content: { text: '今天的晚霞' } }] }) + '</stphone_update>');
  await p.click('#stphone-root .sp-statusbar, #stphone-root .sp-status').catch(() => {});
  await p.evaluate(() => document.querySelector('#stphone-root .sp-nc-clear') ? 0 : 1);
  await p.mouse.move(700, 120);
  const opened = await p.evaluate(() => { const b = [...document.querySelectorAll('#stphone-root button')].find(x => x.textContent === '从正文提取'); return !!b; });
  if (!opened) {
    // 通知中心：从状态栏往下划（桌面端点状态栏）
    await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-status, #stphone-root .sp-pane[data-slot="main"] .sp-sb').catch(() => {});
    await p.waitForTimeout(300);
  }
  await p.click('#stphone-root button:has-text("从正文提取")').catch(e => console.log('NOEXTRACT', e.message.slice(0, 80)));
  await p.waitForTimeout(1200);
  R.myMoment = (await state()).events.filter(e => e.type === 'moment.post' && e.actor === 'user').map(e => e.payload.text);
  // 生成记录
  await homeBtn(); await homeBtn();
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="writing"]')); await p.waitForTimeout(250);
  await p.click(L('>> text=最近的生成')); await p.waitForTimeout(300);
  R.genlog = (await p.locator(L('.sp-gl-item')).allInnerTexts()).slice(0, 3).map(t => t.split('\n').slice(1).join(' ').slice(0, 90));
  await shot('a1-genlog');
  await back(); await back();
  // 数据：问题报告、升级前的存档
  await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(500);
  R.prev = await p.locator(L('.sp-set-section:has-text("升级前的存档") .sp-set-label')).first().innerText().catch(() => '');
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click(L('.sp-set-row >> text=导出问题报告 >> nth=0'))]);
  const fs = require('fs');
  const path = out + 'report.json';
  await dl.saveAs(path);
  const rep = JSON.parse(fs.readFileSync(path, 'utf8'));
  R.report = { version: rep['插件版本'], requests: rep['最近的请求'].length, firstResult: rep['最近的请求'].map(x => x['结果']).find(x => /拒绝/.test(x))?.slice(0, 30), keyHidden: !JSON.stringify(rep).includes('sk-') };
  await shot('b1-data');
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
