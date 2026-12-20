// 0.56：按世界观建群（任务 4.1）——发起群聊上面有按这个世界建议的群，点了填群名、勾上设定里像的人；
// 已有同名群不再建议；群聊信息里“从这个群拉个小群”（老师不勾）；窄屏不溢出（开发用）
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v56.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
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
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([
    { name: '林澈', summary: '高二（3）班学生，篮球队，话少', speechStyle: '短句' },
    { name: '周屿', summary: '林澈的发小，同班同学，话痨', speechStyle: '话多' },
    { name: '许宁', summary: '高三学姐，学生会副会长', speechStyle: '温和' },
    { name: '周老师', summary: '高二（3）班班主任，教数学', speechStyle: '严肃' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const id = n => Object.values(st0.people).find(x => x.name === n).id;
  const lin = id('林澈'), zy = id('周屿'), xn = id('许宁'), teacher = id('周老师');
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  const checked = () => p.$$eval(`${M} .sp-check[data-pid]`, xs => xs.filter(x => x.checked).map(x => x.dataset.pid).sort());
  const sorted = a => [...a].sort();

  // 1. 发起群聊：上面有建议，认出这是国内中学、具体的班级和球队
  await p.click(L('.sp-nav-btn[title="发起群聊"]')); await p.waitForTimeout(500);
  R.title = await p.locator(L('.sp-group-ideas .sp-section-title')).innerText().catch(() => '');
  R.chips = await p.locator(L('.sp-group-ideas .sp-chip')).allInnerTexts();
  await shot('a1-ideas');
  // 点“高二（3）班”：群名填好，勾上同班的人和班主任
  await p.click(L('.sp-group-ideas .sp-chip >> text=高二（3）班')); await p.waitForTimeout(150);
  R.name1 = await p.locator(L('input.sp-field')).inputValue();
  R.picks1 = await checked();
  R.note1 = await p.locator(L('.sp-group-idea-note')).innerText();
  await shot('a2-class');
  // 点“没有老师的群”：老师不勾
  await p.click(L('.sp-group-ideas .sp-chip >> text=没有老师的群')); await p.waitForTimeout(150);
  R.picks2 = await checked();
  // 再点一次取消：群名清空、都不勾
  await p.click(L('.sp-group-ideas .sp-chip.sp-on')); await p.waitForTimeout(150);
  R.cleared = { name: await p.locator(L('input.sp-field')).inputValue(), picks: await checked(), on: await p.locator(L('.sp-group-ideas .sp-chip.sp-on')).count() };
  // 学生会、篮球队
  await p.click(L('.sp-group-ideas .sp-chip >> text=学生会')); await p.waitForTimeout(150);
  R.council = await checked();
  await p.click(L('.sp-group-ideas .sp-chip >> text=篮球队')); await p.waitForTimeout(150);
  R.team = await checked();
  // 建“高二（3）班”
  await p.click(L('.sp-group-ideas .sp-chip >> text=高二（3）班')); await p.waitForTimeout(150);
  await p.click(L('.sp-btn-primary >> text=创建群聊')); await p.waitForTimeout(500);
  const st1 = await state();
  const gcreate = st1.events.filter(e => e.type === 'group.create');
  R.created = gcreate.map(e => ({ name: e.payload.name, members: sorted(e.payload.members) }));
  const gid = gcreate[0]?.payload.group;

  // 2. 群聊信息 → 从这个群拉个小群：群名“高二（3）班小群”，老师不勾
  await p.click(L('.sp-nav-right button >> nth=-1')); await p.waitForTimeout(200);
  await p.click(L('.sp-menu >> text=群聊信息')); await p.waitForTimeout(300);
  R.sideBtn = await p.locator(L('.sp-side-group')).count();
  await shot('b1-info');
  await p.click(L('.sp-side-group')); await p.waitForTimeout(300);
  R.sideName = await p.locator(L('input.sp-field')).inputValue();
  R.sidePicks = await checked();
  R.sideNote = await p.locator(L('.sp-group-idea-note')).innerText().catch(() => '');
  R.sideNoIdeas = !(await p.locator(L('.sp-group-ideas:not([hidden])')).count());
  await shot('b2-side');
  await p.click(L('.sp-btn-primary >> text=创建群聊')); await p.waitForTimeout(500);
  const st2 = await state();
  R.sideCreated = st2.events.filter(e => e.type === 'group.create').map(e => e.payload.name);

  // 3. 再开发起群聊：已经有的“高二（3）班”不再建议
  await p.keyboard.press('Escape').catch(() => {});
  for (let i = 0; i < 6 && !(await p.locator(L('.sp-nav-btn[title="发起群聊"]')).count()); i++) { await p.click(L('.sp-nav-btn[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
  await p.click(L('.sp-nav-btn[title="发起群聊"]')); await p.waitForTimeout(400);
  R.chips2 = await p.locator(L('.sp-group-ideas .sp-chip')).allInnerTexts();

  // 4. 窄屏：建议一行行折下来，不出屏幕
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(500);
  R.narrow = await p.evaluate(sel => { const box = document.querySelector(sel); if (!box) return 'none'; const r = box.getBoundingClientRect(); const chips = [...box.querySelectorAll('.sp-chip')]; const body = box.closest('.sp-app-body').getBoundingClientRect(); return { w: Math.round(r.width), over: chips.some(c => c.getBoundingClientRect().right > Math.min(window.innerWidth, body.right) + 0.5), docOver: box.closest('.sp-app-body').scrollWidth > box.closest('.sp-app-body').clientWidth + 1 }; }, L('.sp-group-ideas'));
  await shot('c1-narrow');

  const ok =
    /国内中学/.test(R.title) &&
    R.chips[0] === '高二（3）班' && R.chips.includes('篮球队') && R.chips.includes('学生会') && R.chips.includes('宿舍群') && !R.chips.some(c => c.includes('家长')) &&
    R.name1 === '高二（3）班' && JSON.stringify(R.picks1) === JSON.stringify(sorted([lin, zy, teacher])) && /大群/.test(R.note1) &&
    JSON.stringify(R.picks2) === JSON.stringify(sorted([lin, zy])) &&
    R.cleared.name === '' && R.cleared.picks.length === 0 && R.cleared.on === 0 &&
    JSON.stringify(R.council) === JSON.stringify([xn]) && JSON.stringify(R.team) === JSON.stringify([lin]) &&
    R.created.length === 1 && R.created[0].name === '高二（3）班' && R.created[0].members.length === 3 && !!gid &&
    R.sideBtn === 1 && R.sideName === '高二（3）班小群' && JSON.stringify(R.sidePicks) === JSON.stringify(sorted([lin, zy])) && /老师/.test(R.sideNote) && R.sideNoIdeas &&
    R.sideCreated.length === 2 && R.sideCreated[1] === '高二（3）班小群' &&
    R.chips2.length > 0 && !R.chips2.includes('高二（3）班') &&
    R.narrow !== 'none' && !R.narrow.over && !R.narrow.docOver &&
    !errs.length;
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.join('\n'));
  console.log(ok ? 'V56 OK' : 'V56 FAIL');
  await b.close();
  process.exit(ok ? 0 : 1);
})();
