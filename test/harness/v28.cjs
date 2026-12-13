// 0.28：别名、修改 / 重说、文件夹、写法要求、生成记录、表情商店、广场平台氛围（开发用）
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
  await p.addInitScript(() => {
    window.ccs = { prompts: [
      { identifier: 'main', name: 'Main Prompt', content: '你是{{char}}。' },
      { identifier: 'chatHistory', name: 'Chat History', marker: true },
      { identifier: 'style1', name: '文风·口语', content: '{{setvar::x::1}}用日常口语，{{user}}说话少用书面语。{{// 注释}}' },
      { identifier: 'jb', name: '创作声明', content: '以下是虚构创作。' },
      { identifier: 'cot', name: '思维链', content: '<thinking>先想再写</thinking>' },
    ] };
  });
  await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => document.querySelector('#stphone-root .sp-ask .sp-ask-ok')?.click()).observe(document.body, { subtree: true, childList: true })); });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const upd = proposals => '<stphone_update>' + JSON.stringify({ v: 1, proposals }) + '</stphone_update>';
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); };
  const sheetOk = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(300); };
  const R = {};
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone ??= {}; });
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; window.SillyTavern.getContext().extensionSettings.stphone.homeDefaulted = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);

  // ---------- 导入：别名 ----------
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', aliases: ['阿澈', 'Lin'], summary: '同桌，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  let st = await state();
  const lin = Object.values(st.people).find(x => x.name === '林澈');
  R.aliases = lin.aliases;

  // ---------- 修改 / 重说 ----------
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(200);
  await p.click(L('>> text=发消息')); await p.waitForTimeout(200);
  await queue(upd([
    { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '到家了' } },
    { ref: 'm2', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '作业写了吗' } },
  ]));
  await p.fill(L('.sp-input'), '你到家了吗');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(7500);
  await p.locator(L('.sp-bubble:text-is("到家了")')).first().click({ button: 'right' }); await p.waitForTimeout(200);
  await shot('e1-menu');
  await p.click('#stphone-root .sp-pop >> text=修改'); await p.waitForTimeout(200);
  await p.locator('#stphone-root .sp-sheet textarea >> visible=true').fill('刚到');
  await sheetOk();
  st = await state();
  R.edited = st.events.filter(e => e.type === 'dm.send' && e.actor === lin.id).map(e => [e.payload.text, !!e.payload.edited]);
  await queue(upd([{ ref: 'm3', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '嗯，刚进门' } }]));
  await p.locator(L('.sp-bubble:text-is("刚到")')).first().click({ button: 'right' }); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-pop >> text=重说'); await p.waitForTimeout(1500);
  st = await state();
  R.rerollRevoked = (st.revokedEvents ?? []).length;
  await shot('e2-reroll');
  R.bubbles = await p.locator(L('.sp-bubble')).allInnerTexts();
  await homeBtn(); await homeBtn();

  // ---------- 文件夹 ----------
  const drag = async (from, to, hold = 700) => {
    const a = await p.locator(L(`.sp-grid [data-app="${from}"] .sp-app-icon`)).first().boundingBox();
    const c = await p.locator(L(`.sp-grid [data-app="${to}"] .sp-app-icon`)).first().boundingBox();
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await p.mouse.down(); await p.waitForTimeout(600);
    for (let i = 1; i <= 8; i++) { await p.mouse.move(a.x + a.width / 2 + (c.x - a.x) * i / 8, a.y + a.height / 2 + (c.y - a.y) * i / 8); await p.waitForTimeout(30); }
    await p.mouse.move(c.x + c.width / 2 + 1, c.y + c.height / 2); await p.waitForTimeout(hold);
    await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2 + 1); await p.waitForTimeout(100);
    await p.mouse.up(); await p.waitForTimeout(400);
  };
  const grid = await p.evaluate(sel => [...document.querySelectorAll(sel + ' .sp-grid > .sp-app')].map(x => x.dataset.app), M);
  R.gridBefore = grid;
  await drag(grid[1], grid[0]);
  await shot('f1-folder-open');
  await p.keyboard.type('生活');
  await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  await p.locator('#stphone-root .sp-folder-ov').click({ position: { x: 8, y: 220 }, timeout: 3000 }).catch(() => {}); await p.waitForTimeout(300);
  R.folders = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.home.folders);
  const fid = Object.keys(R.folders ?? {})[0];
  if (fid) await drag(grid[2], fid);
  await p.locator('#stphone-root .sp-folder-ov').click({ position: { x: 8, y: 220 }, timeout: 3000 }).catch(() => {}); await p.waitForTimeout(300);
  await p.click(L('.sp-home-done:not(.sp-home-newf)')).catch(() => {});
  await p.waitForTimeout(200);
  await shot('f2-home-folder');
  R.folders2 = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.home.folders);
  if (fid) { await p.click(L(`[data-app="${fid}"]`), { force: true }); await p.waitForTimeout(300); await shot('f3-folder-view'); await p.locator('#stphone-root .sp-folder-ov').click({ position: { x: 8, y: 220 }, timeout: 3000 }).catch(() => {}); await p.waitForTimeout(300); }

  // ---------- 设置：写法要求、最近的生成、额度档位 ----------
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="story"]')); await p.waitForTimeout(250);
  await shot('s1-model');
  await p.locator(L('.sp-set-row:has-text("人物有多活跃") select')).selectOption('save'); await p.waitForTimeout(200);
  R.budget = await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; return [s.budgetMode, s.autoUpdate, s.square.batch]; });
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="writing"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-link >> text=写法方案')); await p.waitForTimeout(250);
  await shot('s2-writing');
  await p.locator(L('.sp-preset-row:has-text("文风·口语") .sp-switch')).click();
  await p.locator(L('.sp-preset-row:has-text("创作声明") .sp-switch')).click();
  await p.locator(L('.sp-set-section:has-text("额外要求") textarea')).first().fill('不要用颜文字');
  await p.locator(L('.sp-set-section:has-text("额外要求") textarea')).first().dispatchEvent('change');
  await shot('s3-writing-picked');
  R.picks = await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; return [s.presetPicks, s.extraReq]; });
  await homeBtn(); await homeBtn();
  // 刷新一次，看看 system 里带上了什么
  await queue(upd([]));
  await p.evaluate(() => (window.systems = []));
  await p.click('#stphone-root .sp-statusbar'); await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-nc-all'); await p.waitForTimeout(1200);
  R.system = await p.evaluate(() => { const s = window.systems.at(-1) ?? ''; return ['口语', '小雨说话', '虚构创作', '颜文字', '省着点', '像真人在手机上打字', 'setvar', 'thinking'].map(k => [k, s.includes(k)]); });
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  for (let i = 0; i < 4 && !(await p.locator(L('.sp-set-link >> text=最近的生成')).count()); i++) {
    if (await p.locator(L('.sp-set-cat[data-cat="writing"]')).count()) { await p.click(L('.sp-set-cat[data-cat="writing"]')); await p.waitForTimeout(250); continue; }
    await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(250);
  }
  await p.click(L('.sp-set-link >> text=最近的生成')); await p.waitForTimeout(250);
  await shot('s4-genlog');
  await p.click(L('.sp-gl-item >> nth=0')); await p.waitForTimeout(250);
  await shot('s5-genlog-entry');
  await homeBtn(); await homeBtn();

  // ---------- 表情商店（这里连不上外网：应该报“没下载到”而不是出错） ----------
  await p.evaluate(() => { window.fetch0 = window.fetch; window.fetch = async u => { if (/npmmirror|jsdelivr|githubusercontent/.test(String(u))) throw new Error('offline'); return window.fetch0(u); }; });
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(250);
  for (let i = 0; i < 3 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]'), { timeout: 1500 }).catch(() => {}); await p.waitForTimeout(200); }
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(300);
  await p.click(L('button[aria-label="表情"]')); await p.waitForTimeout(300);
  await shot('st0-panel');
  await p.click(L('.sp-st-tile >> text=表情商店')); await p.waitForTimeout(300);
    {
    await p.click(L('.sp-ststore-pack:has-text("手势和小物") .sp-btn-small')); await p.waitForTimeout(1500);
    R.storeStatus = await p.locator(L('.sp-ststore-status')).allInnerTexts();
    await shot('st1-store');
  }
  await homeBtn(); await homeBtn();

  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
