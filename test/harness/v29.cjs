// 0.29：心动（目的、照片、约见面）、游戏（悔棋、结束、再来一局、你说我猜两种出题、尺度、令字）（开发用）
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
  await p.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => document.querySelector('#stphone-root .sp-ask .sp-ask-ok')?.click()).observe(document.body, { subtree: true, childList: true })); });
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); };
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  // 导入林澈
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，好胜，篮球队，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn(); await homeBtn();

  // ---------- 心动 ----------
  await p.click(L('[data-app="dating"]')); await p.waitForTimeout(300);
  await shot('d0-setup');
  await p.fill(L('.sp-dt-setup input[placeholder^="网名"]'), '雨天');
  await p.fill(L('.sp-dt-setup input[type="number"]'), '24');
  await p.click(L('.sp-dt-setup .sp-chip >> text=约炮'));
  await p.click(L('.sp-dt-setup .sp-btn-primary')); await p.waitForTimeout(400);
  await queue(JSON.stringify({ profiles: [
    { nick: 'K.', gender: 'male', age: 27, dist: 1.2, height: 183, sign: '天蝎', wants: '约炮', bio: '不聊太久', tags: ['健身', '夜猫子'], photos: ['健身房镜子自拍，脸被手机挡住一半', '深夜便利店门口抽烟', '和一只柯基'], look: '健身房镜子自拍', voice: '很会撩，回得快', interest: 0.9, likedMe: true },
    { nick: '芒果冰', gender: 'female', age: 25, dist: 3, wants: '约会', bio: '', tags: ['展览'], photos: ['美术馆里的背影'], voice: '慢热', interest: 0.3 },
  ] }));
  await p.click(L('.sp-dt-empty .sp-btn-primary')); await p.waitForTimeout(1500);
  await p.click(L('.sp-dt-card.sp-top .sp-dt-photo'), { position: { x: 250, y: 120 } }); await p.waitForTimeout(150);
  await shot('d1-card');
  R.cardText = await p.locator(L('.sp-dt-card.sp-top')).innerText();
  await p.click(L('.sp-dt-btn.sp-like')); await p.waitForTimeout(900);
  await queue(JSON.stringify({ msgs: ['你也是夜猫子？', '今晚出来喝一杯？东门那家酒馆'], meet: { when: '今晚十点', where: '东门的酒馆' }, unmatch: false }));
  await p.click('#stphone-root .sp-dt-match .sp-btn-primary'); await p.waitForTimeout(300);
  await p.fill(L('.sp-dt-input'), '嗨');
  await p.press(L('.sp-dt-input'), 'Enter');
  await p.waitForTimeout(9000);
  st = await state();
  R.meet = st.dating.matches[0].meet;
  R.datingSys = await p.evaluate(() => { const s = (window.systems ?? []).at(-1) ?? ''; return ['约炮', '【一', '【三 · 心动的规则】', '像真人在手机上打字'].map(k => [k, s.includes(k)]); });
  await shot('d2-chat');
  await homeBtn(); await homeBtn();

  // ---------- 游戏 ----------
  const startGame = async name => {
    await p.click(L(`.sp-gm-card:has-text("${name}")`)); await p.waitForTimeout(200);
    await p.click('#stphone-root .sp-action-item >> text=林澈').catch(() => p.click(`#stphone-root >> text=林澈`)); await p.waitForTimeout(300); await p.click('#stphone-root .sp-action-item >> text=直接开一局').catch(() => {}); await p.waitForTimeout(400);
  };
  await p.click(L('[data-app="f_fun"]')); await p.waitForTimeout(300); await p.click('#stphone-root .sp-folder-ov [data-app="games"], #stphone-root .sp-folder-ov .sp-app >> nth=0'); await p.waitForTimeout(300);
  // 五子棋：下两手、悔棋、结束、再来一局
  await queue('{"say":"来"}');
  await startGame('五子棋');
  await p.waitForTimeout(800);
  await p.click(L('.sp-gm-cell >> nth=112')); await p.waitForTimeout(400);
  await p.click(L('.sp-gm-cell >> nth=113')); await p.waitForTimeout(400);
  R.stonesBefore = await p.locator(L('.sp-gm-cell.sp-b, .sp-gm-cell.sp-w')).count();
  await queue('{"say":"又悔"}');
  await p.click(L('.sp-gm-acts button >> text=悔棋')); await p.waitForTimeout(800);
  R.stonesAfter = await p.locator(L('.sp-gm-cell.sp-b, .sp-gm-cell.sp-w')).count();
  await shot('g1-gomoku');
  await p.click(L('.sp-nav-text >> text=结束')); await p.waitForTimeout(400);
  await shot('g2-over');
  await queue('{"say":"再来"}');
  await p.click(L('.sp-gm-result button >> text=再来一局')); await p.waitForTimeout(800);
  R.againStones = await p.locator(L('.sp-gm-cell.sp-b, .sp-gm-cell.sp-w')).count();
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // 列表里删掉进行中的
  R.goingBefore = await p.locator(L('.sp-gm-row-main')).count();
  await p.click(L('.sp-gm-row .sp-mini-btn >> nth=0')); await p.waitForTimeout(300);
  R.goingAfter = await p.locator(L('.sp-gm-row-main')).count();

  // 你说我猜：我出题，TA 猜错，再给提示，TA 猜中
  await startGame('你说我猜');
  await p.click(L('.sp-gm-acts button >> text=我出题，TA 来猜')); await p.waitForTimeout(300);
  await queue('{"guess":"帽子","say":"肯定是这个"}');
  await p.fill(L('.sp-gm-bar .sp-input'), '雨伞 下雨出门要带'); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
  await queue('{"guess":"雨伞","say":"早说嘛"}');
  await p.fill(L('.sp-gm-bar .sp-input'), '能撑开的'); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
  await shot('g3-guess-me');
  st = await state();
  R.guessMe = { over: st.games[0].over, log: st.games[0].log.map(l => l.text) };
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // TA 出题：提示漏了谜底要拦下
  await startGame('你说我猜');
  await queue('{"word":"火锅","hint":"冬天大家围着吃火锅","say":""}');
  await p.click(L('.sp-gm-acts button >> text=TA 出题，我来猜')); await p.waitForTimeout(900);
  st = await state();
  R.leak = st.games[0].log.map(l => l.text);
  await shot('g4-guess-ta');
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // 真心话：尺度
  await startGame('真心话大冒险');
  await p.click(L('.sp-gm-tier .sp-chip >> text=暧昧')); await p.waitForTimeout(200);
  await queue('{"type":"真心话","question":"你上一次心动是什么时候","say":"老实说"}');
  await p.click(L('.sp-gm-acts button >> text=轮到 TA 问我')); await p.waitForTimeout(900);
  R.truthPrompt = await p.evaluate(() => window.prompts.at(-1).includes('暧昧'));
  await shot('g5-truth');
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // 飞花令：换令字
  await startGame('接龙');
  await p.click(L('.sp-chip >> text=飞花令')); await p.waitForTimeout(200);
  await p.click(L('.sp-gm-acts .sp-chip:text-is("花")')); await p.waitForTimeout(200);
  await shot('g6-chain');
  st = await state();
  R.lingzi = st.games[0].state.key;

  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
