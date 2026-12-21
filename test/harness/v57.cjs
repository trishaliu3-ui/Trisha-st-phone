// 0.57：群像真的群（任务 4.2）——设置开了以后群聊信息里列出每个人在群里的样子、点了能改；
// 潜水的人一批里只收一句；接龙、投票画成卡片，点“我也接”接上一行、点选项就是投票；窄屏不溢出（开发用）
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v57.cjs <截图目录>/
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
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.groupLife = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([
    { name: '林澈', summary: '高二（3）班学生，篮球队，话少', speechStyle: '短句' },
    { name: '周屿', summary: '林澈的发小，同班同学，话痨', speechStyle: '话多' },
    { name: '周老师', summary: '高二（3）班班主任，教数学', speechStyle: '严肃' },
  ]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const id = n => Object.values(st0.people).find(x => x.name === n).id;
  const lin = id('林澈'), zy = id('周屿'), teacher = id('周老师');
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);

  // 建群“高二（3）班”
  await p.click(L('.sp-nav-btn[title="发起群聊"]')); await p.waitForTimeout(400);
  await p.click(L('.sp-group-ideas .sp-chip >> text=高二（3）班')); await p.waitForTimeout(150);
  await p.click(L('.sp-btn-primary >> text=创建群聊')); await p.waitForTimeout(500);
  const gid = (await state()).events.find(e => e.type === 'group.create').payload.group;

  // 1. 群聊信息：每个人的样子（林澈潜水、周屿话多、周老师管事的，都是自动）
  await p.click(L('.sp-nav-right button >> nth=-1')); await p.waitForTimeout(200);
  await p.click(L('.sp-menu >> text=群聊信息')); await p.waitForTimeout(300);
  const voices = async () => Object.fromEntries(await p.$$eval(`${M} .sp-voice-row`, xs => xs.map(x => [x.dataset.person, x.querySelector('.sp-cell-val').textContent])));
  R.v1 = await voices();
  await p.locator(L('.sp-group-voices')).scrollIntoViewIfNeeded();
  await shot('a1-voices');
  // 周老师改成潜水
  await p.click(L(`.sp-voice-row[data-person="${teacher}"]`)); await p.waitForTimeout(200);
  await p.click('.sp-choose-opt >> text=潜水'); await p.waitForTimeout(300);
  R.v2 = await voices();
  R.saved = (await state()).groupVoices;
  // 改回自动再改成潜水（测“自动”能删掉）
  await p.click(L(`.sp-voice-row[data-person="${lin}"]`)); await p.waitForTimeout(200);
  await p.click('.sp-choose-opt >> text=话多'); await p.waitForTimeout(300);
  await p.click(L(`.sp-voice-row[data-person="${lin}"]`)); await p.waitForTimeout(200);
  await p.click('.sp-choose-opt >> text=自动'); await p.waitForTimeout(300);
  R.saved2 = (await state()).groupVoices;
  await p.click(L('.sp-nav-btn[aria-label="返回"]')); await p.waitForTimeout(300);

  // 2. 你在群里发一句，模型回：周老师（潜水）说两句只收第一句；周屿发接龙、林澈发投票
  await queue(upd([
    { ref: 'a', type: 'group.send', origin: 'npc_initiative', group: gid, actor: teacher, content: { text: '下周一交报名表' } },
    { ref: 'b', type: 'group.send', origin: 'npc_initiative', group: gid, actor: teacher, content: { text: '别忘了' } },
    { ref: 'c', type: 'group.send', origin: 'npc_initiative', group: gid, actor: zy, content: { text: '接龙：周六打球\n1. 周屿 带球' } },
    { ref: 'd', type: 'group.send', origin: 'npc_initiative', group: gid, actor: lin, content: { text: '投票：几点集合\nA. 九点\nB. 十点' } },
  ]));
  await p.fill(L('.sp-input'), '周末有人出去玩吗');
  await p.click(L('.sp-send'));
  await p.waitForTimeout(2800);
  const st2 = await state();
  const texts = st2.events.filter(e => e.type === 'group.send' && e.payload.group === gid).map(e => [e.actor === teacher ? 'T' : e.actor === zy ? 'Z' : e.actor === lin ? 'L' : 'U', e.payload.text]);
  R.texts = texts;
  R.cards = { chain: await p.locator(L('.sp-gcard.sp-chain')).count(), poll: await p.locator(L('.sp-gcard.sp-poll')).count() };
  await shot('b1-cards');

  // 3. 点投票的 B：群里发一个“B”，卡片上 B 1 票、你选了 B
  await queue(upd([]));
  await p.click(L('.sp-poll-opt >> nth=1')); await p.waitForTimeout(500);
  R.voteSent = (await state()).events.filter(e => e.type === 'group.send' && e.actor === 'user').map(e => e.payload.text);
  R.pollFoot = await p.locator(L('.sp-gcard.sp-poll .sp-gcard-foot')).innerText();
  R.pollOn = await p.locator(L('.sp-poll-opt.sp-on .sp-poll-key')).innerText().catch(() => '');

  // 4. 点“我也接”：弹出一行（预先填了你的名字），接上后群里多一条完整的接龙，旧的那张卡写“后面有人接上了”
  await queue(upd([]));
  await p.click(L('.sp-gcard.sp-chain .sp-gcard-btn')); await p.waitForTimeout(300);
  R.prefill = await p.locator('#stphone-root .sp-sheet input, #stphone-root .sp-sheet textarea').first().inputValue();
  await p.locator('#stphone-root .sp-sheet input, #stphone-root .sp-sheet textarea').first().fill(R.prefill + '带水');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary'); await p.waitForTimeout(600);
  const st4 = await state();
  R.chainSent = st4.events.filter(e => e.type === 'group.send' && e.actor === 'user').map(e => e.payload.text).at(-1);
  R.chainCards = await p.locator(L('.sp-gcard.sp-chain')).count();
  R.oldFoot = await p.locator(L('.sp-gcard.sp-chain .sp-gcard-foot')).first().innerText().catch(() => '');
  R.newBtn = await p.locator(L('.sp-gcard.sp-chain >> nth=-1')).locator('.sp-gcard-btn').innerText().catch(() => '');
  await shot('c1-chain');

  // 5. 设置里有开关
  // 6. 窄屏：卡片不出屏幕
  await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(500);
  R.narrow = await p.evaluate(sel => { const cards = [...document.querySelectorAll(sel)]; const body = cards[0]?.closest('.sp-msgs, .sp-app-body, .sp-chat-list') ?? document.body; const br = body.getBoundingClientRect(); return { n: cards.length, over: cards.some(c => c.getBoundingClientRect().right > Math.min(window.innerWidth, br.right) + 0.5) }; }, L('.sp-gcard'));
  await shot('d1-narrow');

  const ok =
    /潜水（自动）/.test(R.v1[lin] ?? '') && /话多（自动）/.test(R.v1[zy] ?? '') && /管事的（自动）/.test(R.v1[teacher] ?? '') &&
    R.v2[teacher] === '潜水' && R.saved?.[gid]?.[teacher] === 'lurker' &&
    R.saved2?.[gid]?.[lin] === undefined && R.saved2?.[gid]?.[teacher] === 'lurker' &&
    texts.filter(t => t[0] === 'T').length === 1 && texts.some(t => t[0] === 'Z' && t[1].startsWith('接龙')) && texts.some(t => t[0] === 'L' && t[1].startsWith('投票')) &&
    R.cards.chain === 1 && R.cards.poll === 1 &&
    R.voteSent.at(-1) === 'B' && /1 人投了，你选了 B/.test(R.pollFoot) && R.pollOn === 'B' &&
    R.prefill.trim().length > 0 && /^接龙：周六打球\n1\. 周屿 带球\n2\. .+带水$/.test(R.chainSent ?? '') &&
    R.chainCards === 2 && /后面有人接上了/.test(R.oldFoot) && R.newBtn === '你已经接过了' &&
    R.narrow.n >= 2 && !R.narrow.over &&
    !errs.length;
  console.log(JSON.stringify(R, null, 1));
  console.log(errs.join('\n'));
  console.log(ok ? 'V57 OK' : 'V57 FAIL');
  await b.close();
  process.exit(ok ? 0 : 1);
})();
