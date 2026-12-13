// 0.30：游戏页面（头像、漫画气泡、桌面）、题库抽题、海龟汤关键点、题库导入（开发用）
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
  let st;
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

  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // 真心话：抽一张给 TA
  await startGame('真心话大冒险');
  await queue('{"say":"……这个我不答，认罚"}');
  await p.click(L('.sp-gm-acts button >> text=抽真心话给 TA')); await p.waitForTimeout(900);
  await shot('h1-truth-card');
  st = await state();
  R.truthCard = st.games[0].state.card;
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // 海龟汤：清汤，问一个问题命中关键点
  await startGame('海龟汤');
  await queue('{"say":"来，只能问是不是"}');
  await p.click(L('.sp-gm-acts button >> text=来一碗清汤')); await p.waitForTimeout(900);
  await queue('{"judge":"很关键","hit":[1],"say":"你怎么想到的"}');
  await p.fill(L('.sp-gm-bar .sp-input'), '跟他的身体有关吗'); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
  await shot('h2-soup');
  st = await state();
  R.soup = { title: st.games[0].state.soup.title, hits: st.games[0].state.hits, red: !!st.games[0].state.soup.red };
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // 接龙卷轴
  await startGame('接龙');
  await queue('{"word":"心想事成","say":"简单"}');
  await p.fill(L('.sp-gm-bar .sp-input'), '一心一意'); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
  await shot('h3-chain');
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // 你说我猜：TA 出题，谜底由程序抽
  await startGame('你说我猜');
  await queue('{"hint":"夏天最常见的，切开红红的","say":"猜吧"}');
  await p.click(L('.sp-gm-acts button >> text=TA 出题，我来猜')); await p.waitForTimeout(900);
  await shot('h4-guess');
  st = await state();
  R.guessWord = st.games[0].state.word;
  R.guessPrompt = await p.evaluate(() => window.prompts.at(-1).includes('谜底是「'));
  await p.click(L('button[aria-label="返回"]')).catch(() => {}); await p.waitForTimeout(300);
  // 题库：导入两碗汤和真心话
  await p.click(L('.sp-nav-text >> text=题库')); await p.waitForTimeout(300);
  const soupBox = p.locator(L('.sp-set-section:has-text("海龟汤") textarea'));
  await soupBox.fill('标题：迟到\n汤面：他每天都迟到，老板却给他涨了工资。\n汤底：他是夜班的，迟到是因为白班同事总拖到很晚才交接。\n关键点：他上夜班；交接晚\n\n汤面：她把伞送给陌生人后哭了。\n汤底：那把伞是前任留下的最后一样东西。\n红汤：否');
  await p.click(L('.sp-set-section:has-text("海龟汤") .sp-mini-btn >> text=加进去')); await p.waitForTimeout(300);
  await p.click(L('.sp-set-section:has-text("真心话") summary >> text=暧昧'));
  await p.locator(L('.sp-set-section:has-text("真心话") details[open] textarea')).fill('1. 你会主动发第一条消息吗\n2. 你最近一次脸红是因为什么');
  await p.click(L('.sp-set-section:has-text("真心话") details[open] .sp-mini-btn >> text=加进去')); await p.waitForTimeout(300);
  await shot('h5-bank');
  R.bank = await p.evaluate(() => { const b = window.SillyTavern.getContext().extensionSettings.stphone.gameBank; return { soups: b.soups.map(s => [s.title, s.keys.length]), flirty: b.truth.flirty }; });

  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  await b.close();
})();
