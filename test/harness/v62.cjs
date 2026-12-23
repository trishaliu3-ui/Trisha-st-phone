// 0.62：表白墙（任务 4.7）——通讯录“＋”里加表白墙；私聊它投稿（匿名 / 署名），墙马上自动回复、不调用模型；
// 到了剧情时间 12:00 统一发朋友圈；之后给模型的提示词里写着“只有你自己知道是你投的”；窄屏不溢出
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v62.cjs <截图目录>/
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
  const upd = ps => '<stphone_update>' + JSON.stringify({ v: 1, proposals: ps }) + '</stphone_update>';
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const story = (mes) => p.evaluate(async (mes) => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '旁白', is_user: false, swipe_id: 0, mes });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, mes);
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([
    { name: '林澈', summary: '同班同学，篮球队', speechStyle: '短句' },
    { name: '苏晚', summary: '隔壁班的，爱八卦', speechStyle: '话多' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const id = n => Object.values(st0.people).find(x => x.name === n).id;
  const lin = id('林澈');

  // 剧情时间：上午 10 点
  await queue(upd([{ ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-09', time: '10:00', basis: '' }]));
  await story('上午十点，课间。');
  await p.waitForTimeout(1500);

  // 1. 通讯录“＋” → 加表白墙、二手墙、失物招领
  await p.click(L('.sp-nav-btn[aria-label="添加联系人"]')); await p.waitForTimeout(400);
  await p.click(L('.sp-cell >> text=加表白墙、二手墙、失物招领')); await p.waitForTimeout(1200);
  R.rows = await p.locator(L('.sp-wall-add')).count();
  const wallName = await p.locator(L('.sp-wall-add input')).first().inputValue();
  R.wallName = wallName;
  await shot('a1-wall-add');
  await p.locator(L('.sp-wall-add button')).first().click(); await p.waitForTimeout(500);
  R.btnAfter = await p.locator(L('.sp-wall-add button')).first().innerText();
  const st1 = await state();
  const wall = Object.values(st1.people).find(x => x.wall);
  R.wall = wall && [wall.name, wall.wall.kind, !!st1.contacts[wall.id]];
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-nav-btn[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);

  // 2. 打开墙的私聊：顶上有“匿名 / 署名”，投一条稿；墙马上自动回复，不调用模型
  await p.click(L(`.sp-row >> text=${wallName}`)).catch(() => {}); await p.waitForTimeout(400);
  await p.click(L('.sp-prof-act >> text=发消息')); await p.waitForTimeout(400);
  R.wallBar = await p.locator(L('.sp-wall-bar')).isVisible();
  R.barText = R.wallBar ? await p.locator(L('.sp-wall-bar')).innerText() : '';
  R.plusDisabled = await p.locator(L('.sp-plus')).isDisabled();
  const genBefore = await p.evaluate(() => window.systems.length);
  await p.fill(L('.sp-input'), '喜欢篮球队那个总在走廊投篮的人');
  await p.click(L('.sp-send')); await p.waitForTimeout(2500);
  R.noModelCall = (await p.evaluate(() => window.systems.length)) === genBefore;
  const body = await p.locator(M).innerText();
  R.ackShown = body.includes('匿名投稿已排进今天 12:00 那一批');
  const st2 = await state();
  const sub = st2.events.find(e => e.type === 'dm.send' && e.actor === 'user' && e.payload.wall);
  R.sub = sub && sub.payload.wall.anon;
  await shot('a2-submitted');

  // 3. 到中午 12 点（剧情时间）：墙发朋友圈
  await queue(upd([{ ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-09', time: '12:05', basis: '' }]));
  await story('中午放学，大家拿出手机。');
  await p.waitForTimeout(2500);
  const st3 = await state();
  const post = st3.events.filter(e => e.type === 'moment.post' && e.actor === wall.id);
  R.posts = post.map(e => [e.origin, e.payload.text, e.payload.wall && e.payload.wall.ref === sub.id]);
  // 4. 之后给模型的：写着只有你知道
  await p.waitForTimeout(1500);
  await queue(upd([{ ref: 'k', type: 'moment.comment', origin: 'npc_initiative', actor: lin, post: post[0] && post[0].id, content: { text: '这说的谁啊' } }]));
  await story('林澈刷着朋友圈。');
  await p.waitForTimeout(2500);
  const sysAll = await p.evaluate(() => window.systems.join('\n'));
  const users = await p.evaluate(() => (window.prompts || []).join('\n'));
  R.ruleInPrompt = sysAll.includes('公共账号');
  R.privacy = users ? /匿名投稿：只有.*自己知道/.test(users) : 'no users log';
  const st4 = await state();
  R.comment = st4.events.some(e => e.type === 'moment.comment' && e.actor === lin);

  // 5. 朋友圈里看得到
  const home = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => {}); await p.waitForTimeout(400); };
  await home();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(300);
  for (let i = 0; i < 4 && !(await p.locator(L('.sp-tab')).count()); i++) { await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300); }
  await p.click(L('.sp-tab:nth-child(3)')); await p.waitForTimeout(300);
  await p.click(L('.sp-cell >> text=朋友圈')); await p.waitForTimeout(600);
  R.inMoments = (await p.locator(M).innerText()).includes('【匿名投稿】喜欢篮球队');
  await shot('b1-moments');

  // 6. 窄屏
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(400);
  R.narrowOverflow = await p.evaluate(() => { const r = document.querySelector('#stphone-root .sp-phone, #stphone-root'); const b = r.getBoundingClientRect(); return b.right > window.innerWidth + 1; });

  console.log(JSON.stringify(R, null, 1));
  const ok = R.rows === 3 && R.wall && R.wall[1] === 'confess' && R.wall[2] && R.btnAfter === '已加' && R.wallBar && /匿名/.test(R.barText) && R.plusDisabled
    && R.noModelCall && R.ackShown && R.sub === true && R.posts.length === 1 && R.posts[0][0] === 'system' && R.posts[0][1] === '【匿名投稿】喜欢篮球队那个总在走廊投篮的人' && R.posts[0][2]
    && R.ruleInPrompt && R.privacy !== false && R.comment && R.inMoments && !R.narrowOverflow;
  console.log(errs.length ? errs.join('\n') : '(no page errors)');
  console.log(ok && !errs.length ? 'V62 OK' : 'V62 FAIL');
  await b.close();
})();
