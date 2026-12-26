// 0.67：音乐打断规则（任务 4b.4）——播放器是全局的：翻面、收起、切 App、展开折叠都不打断；
// 来电响铃时停歌、挂断后接着放；静音时来电不响、歌照放，接起来才停；消息提示音（开了才响）时音乐短暂调小再恢复；勿扰、静音时不响
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v67.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const fs = require('fs');
const os = require('os');
const path = require('path');
const out = process.argv[2] || './shots/';
function wav(sec, rate = 8000) {
  const n = sec * rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(0.3 * Math.sin(i / 3) * 32767), 44 + i * 2);
  return buf;
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v67-'));
  fs.chmodSync(dir, 0o755);
  fs.writeFileSync(path.join(dir, 'Band - Long Song.wav'), wav(240));
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
  // 记下页面里所有 Audio 和设过的音量
  await p.addInitScript(() => {
    const realNow = Date.now;
    window.__off = 0;
    Date.now = () => realNow.call(Date) + window.__off;
    const A = window.Audio;
    window.__audios = [];
    window.Audio = function (...a) { const x = new A(...a); window.__audios.push(x); return x; };
    window.Audio.prototype = A.prototype;
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
    window.__vols = [];
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', { get() { return d.get.call(this); }, set(v) { window.__vols.push(v); d.set.call(this, v); }, configurable: true });
  });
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
  const set = o => p.evaluate(o => Object.assign(window.SillyTavern.getContext().extensionSettings.stphone, o), o);
  const story = mes => p.evaluate(async mes => {
    const es = window.SillyTavern.getContext().eventSource;
    await es.emit('generation_started', 'normal', {}, false);
    window.mock.chat.push({ name: '我', is_user: true, mes: '看手机' });
    window.mock.chat.push({ name: '旁白', is_user: false, swipe_id: 0, mes });
    window.renderChat();
    void es.emit('message_received', window.mock.chat.length - 1, 'normal');
  }, mes);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); };
  const flip = async () => { await p.hover('#stphone-root .sp-case'); await p.click('#stphone-root .sp-controls button[aria-label="翻面"]'); await p.waitForTimeout(450); };
  // 正在放的那个 audio（有 src 的）
  const playing = () => p.evaluate(() => { const a = window.__audios.find(x => x.src); return a ? !a.paused : null; });
  const chimes = () => p.evaluate(() => window.__spChimes || 0);
  const R = {};
  // 同一个人十分钟内不会再打（calls.ts）：把页面里的时间往后拨 11 分钟
  const skip = () => p.evaluate(() => (window.__off += 11 * 60_000));

  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await set({ guideDone: true, replyDelay: 1 });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同班同学，篮球队', speechStyle: '短句' }, { name: '苏晚', summary: '邻居', speechStyle: '爱用语气词' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  const su = Object.values(st0.people).find(x => x.name === '苏晚').id;
  await homeBtn(); await homeBtn();

  // 1. 放一首导入的歌
  await p.click(L('[data-app="music"]')); await p.waitForTimeout(300);
  if (!(await p.locator(L('button[aria-label="添加音乐"]')).count())) { await p.click('#stphone-root .sp-folder-ov [data-app="music"]'); await p.waitForTimeout(400); }
  await p.click(L('button[aria-label="添加音乐"]')); await p.waitForTimeout(200);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#stphone-root .sp-pop button:has-text("上传音频")')]);
  await chooser.setFiles([path.join(dir, 'Band - Long Song.wav')]);
  await p.waitForSelector(L('.sp-mu-row'), { timeout: 15000 });
  await p.click(L('.sp-mu-row >> nth=0')); await p.waitForTimeout(1000);
  R.start = await playing();

  // 2. 翻面、收起、切 App、展开折叠都不打断
  const keep = {};
  await homeBtn(); await homeBtn();
  keep.leaveMusicApp = await playing();
  await flip(); keep.flipBack = await playing();
  await flip(); keep.flipFront = await playing();
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(600); keep.collapsed = await playing();
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(600);
  await p.click('#stphone-root .sp-lock-hint', { force: true }).catch(() => {}); await p.waitForTimeout(300);
  keep.reopened = await playing();
  await p.click(L('.sp-dock [data-app="messages"]')); await p.waitForTimeout(300); keep.otherApp = await playing();
  await homeBtn(); await homeBtn();
  await p.hover('#stphone-root .sp-statusbar');
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)'); await p.waitForTimeout(700);
  keep.unfolded = { unfolded: await p.evaluate(() => document.querySelector('#stphone-root').classList.contains('sp-unfolded')), playing: await playing() };
  await p.hover('#stphone-root .sp-statusbar');
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)'); await p.waitForTimeout(700);
  keep.folded = await playing();
  R.keep = keep;

  // 3. 来电响铃：停歌；拒接后接着放
  await queue(upd([{ ref: 'r', type: 'call.ring', origin: 'npc_initiative', actor: lin, call: 'voice', content: { text: '在哪呢' }, basis: '正文：林澈打来电话' }]));
  await story('林澈打来了电话。');
  await p.waitForSelector('#stphone-root .sp-call[data-phase="incoming"]', { timeout: 10000 }).catch(() => {});
  R.ring = { screen: await p.locator('#stphone-root .sp-call[data-phase="incoming"]').count(), playing: await playing() };
  await shot('m1-ring');
  await p.click('#stphone-root .sp-call .sp-call-hang').catch(() => {});
  await p.waitForTimeout(700);
  R.afterDecline = await playing();
  await p.waitForTimeout(1500);

  // 4. 静音时来电：不响、歌照放；接起来才停，挂断后接着放
  await set({ silent: true });
  await skip();
  await queue(upd([{ ref: 'r2', type: 'call.ring', origin: 'npc_initiative', actor: lin, call: 'voice', content: { text: '刚才信号不好' }, basis: '正文：林澈又打来电话' }]));
  await story('过了一会儿，林澈又打来了电话。');
  await p.waitForSelector('#stphone-root .sp-call[data-phase="incoming"]', { timeout: 10000 }).catch(() => {});
  R.silentRing = { screen: await p.locator('#stphone-root .sp-call[data-phase="incoming"]').count(), playing: await playing() };
  if (R.silentRing.screen) {
    await p.click('#stphone-root .sp-call .sp-call-accept'); await p.waitForTimeout(700);
    R.accepted = { phase: await p.evaluate(() => document.querySelector('#stphone-root .sp-call')?.dataset.phase), playing: await playing() };
    await shot('m2-connected');
    await queue(JSON.stringify({ lines: ['好，那先这样'], end: true }));
    await p.click('#stphone-root .sp-call .sp-call-hang').catch(() => {});
    await p.waitForTimeout(1200);
    R.afterHang = await playing();
  }
  await set({ silent: false });
  await p.waitForTimeout(1500);

  // 6. 消息提示音：默认关不响；开了响一声、音乐先调小再回来；一批几条只响一声；勿扰、静音不响
  await p.evaluate(() => { const a = window.__audios.find(x => x.src); if (a.paused) a.play(); });
  await p.waitForTimeout(300);
  const c0 = await chimes();
  await queue(upd([{ ref: 'a', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: '明天几点' } }]));
  await story('林澈发来消息问明天几点。');
  await p.waitForTimeout(2500);
  R.chimeOff = (await chimes()) - c0;

  await set({ chime: true });
  await p.evaluate(() => (window.__vols = []));
  const c1 = await chimes();
  await queue(upd([
    { ref: 'b1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: '八点？' } },
    { ref: 'b2', type: 'dm.send', kind: 'new', origin: 'extracted', actor: su, to: 'user', content: { text: '我也去哦' } },
  ]));
  await story('林澈问八点行不行，苏晚也说要去。');
  await p.waitForFunction(n => (window.__spChimes || 0) > n, c1, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const vols = await p.evaluate(() => window.__vols.slice());
  R.chimeOn = { chimes: (await chimes()) - c1, minVol: Math.min(...vols), lastVol: vols[vols.length - 1], steps: vols.length, playing: await playing() };

  for (const mode of ['dnd', 'silent']) {
    await set({ [mode]: true });
    const c = await chimes();
    await queue(upd([{ ref: 'd' + mode, type: 'dm.send', kind: 'new', origin: 'extracted', actor: su, to: 'user', content: { text: mode === 'dnd' ? '睡了吗' : '在吗在吗' } }]));
    await story(mode === 'dnd' ? '苏晚发来“睡了吗”。' : '苏晚又发来“在吗在吗”。');
    await p.waitForTimeout(2500);
    R['chime_' + mode] = { chimes: (await chimes()) - c, playing: await playing() };
    await set({ [mode]: false });
  }

  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
})();
