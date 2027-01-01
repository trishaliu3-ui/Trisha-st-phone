// 0.80：尺度分档（任务 6.4）。
// A. 默认保守：资料页没有“尺度”，私聊的提示词里没有档位说明。
// B. 设置成放开但没确认 {{user}} 是成年人：仍然按保守。
// C. 确认后资料页出现“TA 是成年人”；没人标成年人时提示词不变。
// D. 标了沈既白：存进人物、显示生效；E. 托比资料里写着高二学生：打开了也按保守、写明原因。
//    私聊提示词的“二 · 文风”层里有档位说明，名单只有沈既白。
// F. 调回保守，提示词回到原样；G. 390 宽手机不溢出；没有页面错误。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v80.cjs <截图目录>/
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
  await queue(JSON.stringify([{ name: '沈既白', summary: '二十六岁的摄影师', speechStyle: '短句' }, { name: '托比·莫兰', summary: '高二学生，篮球队的', speechStyle: '话多' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '沈既白').id;
  const toby = Object.values(st0.people).find(x => x.name === '托比·莫兰').id;
  const back = async () => { for (let i = 0; i < 5 && (await p.locator(L('button[aria-label="返回"]')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(250); } };
  const openProfile = async (name = '沈既白') => {
    for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
    await p.click(L('.sp-tab:nth-child(2)')); await p.waitForTimeout(300);
    await p.click(L(`.sp-row >> text=${name}`)); await p.waitForTimeout(400);
  };
  const reply = async (mes) => p.evaluate(async (mes) => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '嗯' });
    window.mock.chat.push({ name: '旁白', is_user: false, swipe_id: 0, mes });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, mes);


  const sett = () => window.SillyTavern.getContext().extensionSettings.stphone;
  const setS = o => p.evaluate(o => Object.assign(window.SillyTavern.getContext().extensionSettings.stphone, o), o);
  const dmPrompt = async (text) => {
    for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
    await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(300);
    const row = p.locator(L('.sp-row >> text=沈既白'));
    if (await row.count()) await row.first().click();
    else { await p.click(L('.sp-tab:nth-child(2)')); await p.waitForTimeout(300); await p.click(L('.sp-row >> text=沈既白')); await p.waitForTimeout(300); await p.click(L('.sp-prof-act >> text=发消息')); }
    await p.waitForTimeout(400);
    const n = await p.evaluate(() => (window.systems || []).length);
    await queue('<stphone_update>{"v":1,"proposals":[]}</stphone_update>');
    await p.fill(L('.sp-input textarea, textarea.sp-input, .sp-compose textarea'), text);
    await p.keyboard.press('Enter'); await p.waitForTimeout(3000);
    return (await p.evaluate(n => (window.systems || []).slice(n), n)).join('\n');
  };
  await setS({ replyMode: 'auto', autoReply: true });

  // A 默认保守：资料页没有“尺度”，提示词里没有档位说明
  await back(); await openProfile();
  R.safeNoBlock = (await p.locator(L('.sp-tier-block')).count()) === 0;
  const s0 = await dmPrompt('在吗');
  R.safeNoTier = s0.length > 0 && !s0.includes('这个存档的尺度');

  // B 选了放开但没确认成年：仍然按保守
  await setS({ contentTier: 'open' });
  await back(); await openProfile();
  R.unconfirmedNoBlock = (await p.locator(L('.sp-tier-block')).count()) === 0;

  // C 确认后资料页出现开关；没标成年人时提示词里也没有档位说明
  await setS({ tierAdultOk: true });
  await back(); await openProfile();
  R.block = (await p.locator(L('.sp-tier-block')).count()) === 1 && ((await p.locator(L('.sp-tier-note')).textContent()) || '').includes('确认 TA 是成年人后');
  const s1 = await dmPrompt('今天忙吗');
  R.noOneMarked = !s1.includes('这个存档的尺度');

  // D 标了沈既白是成年人：生效提示、提示词里有档位说明和名单
  await back(); await openProfile();
  await p.click(L('.sp-tier-row .sp-switch')); await p.waitForTimeout(500);
  R.saved = (await state()).people[lin].adult === true;
  R.onNote = (await p.locator(L('.sp-tier-note.sp-tier-on')).count()) === 1;
  await shot('d1-profile-tier');

  // E 托比资料里写着高二学生：打开了也按保守，写明原因
  await back(); await openProfile('托比·莫兰');
  await p.click(L('.sp-tier-row .sp-switch')); await p.waitForTimeout(500);
  R.tobySaved = (await state()).people[toby].adult === true;
  R.tobyReason = ((await p.locator(L('.sp-tier-note')).textContent()) || '').includes('高二学生');
  await shot('e1-profile-minor');

  const s2 = await dmPrompt('晚上出来吗');
  R.tierInPrompt = s2.includes('【这个存档的尺度：放开】') && s2.includes('【二 · 文风】');
  const line = s2.split('\n').find(x => x.startsWith('只有这些人')) || '';
  R.list = line.includes('沈既白') && !line.includes('托比');
  R.order = s2.indexOf('【二 · 文风】') < s2.indexOf('这个存档的尺度') && s2.indexOf('这个存档的尺度') < s2.indexOf('【三 ·');

  // F 调回保守：提示词回到原样
  await setS({ contentTier: 'safe' });
  const s3 = await dmPrompt('好吧');
  R.backSafe = !s3.includes('这个存档的尺度');

  // G 390 宽手机：资料页不溢出
  await setS({ contentTier: 'flirt' });
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
  await back(); await openProfile();
  await shot('g1-mobile');
  R.noOverflowMobile = await p.evaluate(() => { const pane = document.querySelector('#stphone-root .sp-pane[data-slot="main"]'); if (!pane) return true; const pr = pane.getBoundingClientRect(); return [...pane.querySelectorAll('.sp-view:not(.sp-behind) .sp-tier-block *')].every(el => { const e = el.getBoundingClientRect(); return !e.width || e.right <= pr.right + 2; }); });
  R.mobileBlock = (await p.locator(L('.sp-tier-block')).count()) === 1;
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.length ? errs.join('\n') : 'no page errors');
  console.log(Object.values(R).every(Boolean) && !errs.length ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
