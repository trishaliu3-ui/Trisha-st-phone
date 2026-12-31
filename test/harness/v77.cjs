// 0.77：情侣空间接上剧情（任务 6.2d）。
// A. 打开设置和空间，你先答今天的题、加一条“一起去看海”。
// B. 正文后更新：提示词里有【情侣空间】、今天的题、清单 ID，没有你今天的回答；模型回 couple.answer / couple.wish / couple.done。
// C. 空间页：两人的回答都看得到；TA 提的愿望标“林澈提的”；看海打了勾、带依据原句。
// D. 取消剧情里打的勾、删掉 TA 提的愿望：存进 dismissed，界面跟着变。设置关掉后提示词不再带。没有页面错误、不溢出。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v77.cjs <截图目录>/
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
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同班同学', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  const openProfile = async () => {
    for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
    await p.click(L('.sp-tab:nth-child(2)')); await p.waitForTimeout(300);
    await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(400);
  };

  const reply = async (mes) => p.evaluate(async (mes) => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '一起出门' });
    window.mock.chat.push({ name: '旁白', is_user: false, swipe_id: 0, mes });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, mes);
  const back = async () => { for (let i = 0; i < 5 && (await p.locator(L('button[aria-label="返回"]')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(250); } };

  // A
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.couple = true; });
  await back();
  await openProfile();
  await p.click(L('.sp-couple-open')); await p.waitForTimeout(250);
  await p.click('#stphone-root .sp-ask-ok'); await p.waitForTimeout(400);
  await p.click(L('.sp-couple-entry')); await p.waitForTimeout(400);
  const qText = (await p.locator(L('.sp-couple-q')).textContent()) || '';
  await p.fill(L('.sp-couple-qa textarea'), '在想你');
  await p.click(L('.sp-couple-send')); await p.waitForTimeout(300);
  await p.fill(L('.sp-couple-wish-in'), '一起去看海');
  await p.click(L('.sp-couple-add')); await p.waitForTimeout(300);
  const wid = (await state()).couple.spaces[lin].wishes[0].id;
  await shot('a1-before');

  // B
  const n0 = await p.evaluate(() => window.prompts.length);
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [
    { ref: 'cp1', type: 'couple.answer', origin: 'npc_initiative', actor: lin, content: { text: '在想你今天穿的那件外套' } },
    { ref: 'cp2', type: 'couple.wish', origin: 'npc_initiative', actor: lin, content: { text: '冬天一起去滑雪' } },
    { ref: 'cp3', type: 'couple.done', origin: 'extracted', actor: lin, wish: wid, basis: '两人终于站在了海边' },
  ] }) + '</stphone_update>');
  await reply('傍晚两人终于站在了海边。林澈说，冬天想和你一起去滑雪。');
  await p.waitForTimeout(2200);
  const ps = await p.evaluate(n => window.prompts.slice(n), n0);
  const pr = ps.join('\n');
  const sys = (await p.evaluate(n => (window.systems || []).slice(n), n0)).join('\n');
  R.promptHasSpace = pr.includes('【情侣空间】') && pr.includes(qText.trim()) && pr.includes(`[${wid}] 一起去看海`) && sys.includes('couple.answer');
  if (!R.promptHasSpace) console.log('DEBUG', ps.length, pr.includes('【情侣空间】'), pr.includes(qText.trim()), qText, pr.includes(`[${wid}]`), sys.includes('couple.answer'));
  R.promptHidesMine = !pr.includes('在想你');
  const evs = (await state()).events.filter(e => e.type.startsWith('couple.'));
  R.events = evs.map(e => e.type).sort().join(',') === 'couple.answer,couple.done,couple.wish';

  // C
  await back();
  await openProfile();
  await p.click(L('.sp-couple-entry')); await p.waitForTimeout(400);
  const ans = await p.locator(L('.sp-couple-ans')).allTextContents();
  R.bothShown = ans.length === 2 && ans[0].includes('在想你') && ans[1].includes('在想你今天穿的那件外套');
  R.taWish = (await p.locator(L('.sp-couple-wishes li >> text=冬天一起去滑雪')).count()) === 1 && (await p.locator(L('.sp-couple-by')).count()) === 1;
  R.doneQuote = (await p.locator(L('.sp-couple-done .sp-couple-quote')).textContent().catch(() => '')).includes('两人终于站在了海边');
  await shot('c1-after');
  R.noOverflow = await p.evaluate(() => { const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]'); const pr = pane.getBoundingClientRect(); return [...pane.querySelectorAll('.sp-view:not(.sp-behind) .sp-couple *')].every(el => { const e = el.getBoundingClientRect(); return !e.width || e.right <= pr.right + 2; }); });

  // D
  await p.click(L('.sp-couple-done .sp-couple-check')); await p.waitForTimeout(300);
  const sp1 = (await state()).couple.spaces[lin];
  R.uncheck = (await p.locator(L('.sp-couple-done')).count()) === 0 && (sp1.dismissed || []).length === 1;
  const taRow = p.locator(L('.sp-couple-wishes li')).filter({ hasText: '冬天一起去滑雪' });
  await taRow.locator('.sp-couple-del').click(); await p.waitForTimeout(300);
  R.taDeleted = (await p.locator(L('.sp-couple-wishes li >> text=冬天一起去滑雪')).count()) === 0 && ((await state()).couple.spaces[lin].dismissed || []).length === 2;
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
  await shot('d1-mobile');
  R.noOverflowMobile = await p.evaluate(() => { const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]'); if (!pane) return true; const pr = pane.getBoundingClientRect(); return [...pane.querySelectorAll('.sp-view:not(.sp-behind) .sp-couple *')].every(el => { const e = el.getBoundingClientRect(); return !e.width || e.right <= pr.right + 2; }); });
  // 设置关掉：正文后更新的提示词不再带
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.couple = false; });
  const n1 = await p.evaluate(() => window.prompts.length);
  await queue('<stphone_update>{"v":1,"proposals":[]}</stphone_update>');
  await reply('回去的路上，林澈低头看了一眼手机，给你发了条消息。');
  await p.waitForTimeout(1800);
  const ps2 = (await p.evaluate(n => window.prompts.slice(n), n1)).join('\n');
  const sys2 = (await p.evaluate(n => (window.systems || []).slice(n), n1)).join('\n');
  R.offNoPrompt = ps2.length > 0 && !ps2.includes('【情侣空间】') && !sys2.includes('couple.answer');
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  console.log(Object.values(R).every(Boolean) && !errs.length ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
