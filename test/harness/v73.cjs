// 0.73：模型方面（任务 5.2）。
// A. 正文后更新时模型一直回空白：自动重试一次，生成记录说清楚“空白”、手机不动。
// B. 模型写到一半断了：修复请求让它少写几条，重来成功照常收下。
// C. 提示超过模型能读的长度（generateRaw 抛“maximum context length”）：删掉老的剧情再试一次，成功收下，生成记录写明删减过。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v73.cjs <截图目录>/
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
  await p.addInitScript(() => {
    window.failNext = 0;
    let st;
    Object.defineProperty(window, 'SillyTavern', {
      configurable: true,
      get: () => st,
      set: v => {
        const g = v.getContext;
        v.getContext = () => {
          const c = g();
          const orig = c.generateRaw.bind(c);
          c.generateRaw = async arg => {
            if (window.failNext > 0) { window.failNext--; window.prompts.push(arg.prompt); throw new Error("This model's maximum context length is 4096 tokens. However, your messages resulted in 6000 tokens."); }
            return orig(arg);
          };
          return c;
        };
        st = v;
      },
    });
  });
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
  const linId = (await p.evaluate(() => Object.values(window.mock.chatMetadata.stphone.people).find(x => x.name === '林澈')?.id));
  const reply = async (mes) => p.evaluate(async (mes) => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes });
    window.renderChat();
    await es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, mes);
  const dms = async () => (await state()).events.filter(e => e.type === 'dm.send' && e.actor === linId).map(e => e.payload.text);
  const msg = text => ({ ref: 'm' + Math.random().toString(36).slice(2, 6), type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: linId, to: 'user', content: { text } });

  // A. 一直空白
  let n0 = await p.evaluate(() => window.prompts.length);
  const ev0 = (await state()).events.length;
  await queue(''); await queue('');
  await reply('林澈收起伞，看了一眼手机。');
  await p.waitForTimeout(2000);
  R.emptyCalls = (await p.evaluate(() => window.prompts.length)) - n0;
  R.emptyNoChange = (await state()).events.filter(e => e.type === 'dm.send').length === 0 && (await state()).events.length >= ev0;

  // B. 写到一半断了 → 修复请求里说“断了” → 收下
  n0 = await p.evaluate(() => window.prompts.length);
  await queue('<stphone_update>{"v":1,"proposals":[' + JSON.stringify(msg('到楼下了')) + ',{"ref":"x","type":"dm.send","content":{"text":"明天');
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [msg('到楼下了')] }) + '</stphone_update>');
  await reply('林澈走到楼下，给小雨发了条消息。');
  await p.waitForTimeout(2200);
  R.cutCalls = (await p.evaluate(() => window.prompts.length)) - n0;
  R.cutRepairSaysCut = await p.evaluate(() => /写到一半断了/.test(window.prompts.at(-1)));
  R.cutDm = await dms();

  // C. 提示太长 → 删减重试 → 收下
  const long = Array.from({ length: 6 }, (_, i) => `第${i + 1}段：` + '雨下得很大，教室里的灯一盏盏熄灭，'.repeat(30)).join('\n\n');
  n0 = await p.evaluate(() => window.prompts.length);
  await p.evaluate(() => { window.failNext = 1; });
  await queue('<stphone_update>' + JSON.stringify({ v: 1, proposals: [msg('伞我放你桌上了')] }) + '</stphone_update>');
  for (let i = 0; i < 3; i++) await p.evaluate((t) => { window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: t }); }, long);
  await reply('林澈把伞放在小雨桌上。');
  await p.waitForTimeout(2500);
  const ps = await p.evaluate(n => window.prompts.slice(n), n0);
  R.ctxCalls = ps.length;
  R.ctxShorter = ps.length === 2 && ps[1].length < ps[0].length * 0.75;
  R.ctxMarked = ps.length === 2 && /太长，(前面|后面)删掉了一些/.test(ps[1]);
  R.ctxKeepsReply = ps.length === 2 && ps[1].includes('林澈把伞放在小雨桌上。');
  R.ctxDm = (await dms()).includes('伞我放你桌上了');

  // 生成记录
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-set-cat[data-cat="writing"]')); await p.waitForTimeout(250);
  await p.click(L('>> text=最近的生成')); await p.waitForTimeout(300);
  const items = await p.locator(L('.sp-gl-item')).allInnerTexts();
  R.genlog = items.slice(0, 8).map(t => t.replace(/\s+/g, ' ').slice(0, 110));
  R.logEmpty = items.some(t => /空白/.test(t) && /已经自动重试过一次/.test(t));
  R.logCtxError = items.some(t => /提示太长，超过了模型能读的长度/.test(t));
  R.logCtxNote = items.some(t => /提示太长，删减了 .*最近剧情.* 后重试/.test(t));
  await shot('v73-genlog');
  const ok = R.emptyCalls === 2 && R.emptyNoChange && R.cutCalls === 2 && R.cutRepairSaysCut && R.cutDm.includes('到楼下了') && R.ctxCalls === 2 && R.ctxShorter && R.ctxMarked && R.ctxKeepsReply && R.ctxDm && R.logEmpty && R.logCtxError && R.logCtxNote && !errs.length;
  console.log(JSON.stringify(R, null, 1));
  console.log('ERRS', errs);
  console.log(ok ? 'ALL OK' : 'FAILED');
  await b.close();
})();
