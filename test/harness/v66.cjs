// 0.66：背面副屏（任务 4b.3）——翻到背面时摄像头平台里的小屏：平常显示时间；放歌显示歌名、音浪，点一下暂停 / 接着放；
// 来消息亮一下显示是谁，点一下翻回正面打开那条；来电先在副屏显示，点一下翻回正面；摆件显示背面时也有；背面换成图片时副屏单独一块
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v66.cjs <截图目录>/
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v66-'));
  fs.chmodSync(dir, 0o755);
  fs.writeFileSync(path.join(dir, 'Band - Evening Practice.wav'), wav(60));
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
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
  const S = '#stphone-root .sp-sub';
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const upd = ps => '<stphone_update>' + JSON.stringify({ v: 1, proposals: ps }) + '</stphone_update>';
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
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
  const sub = () => p.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { mode: el.dataset.mode, big: el.querySelector('.sp-sub-big').textContent, small: el.querySelector('.sp-sub-small').textContent, glyph: el.querySelector('.sp-sub-glyph').textContent, playing: el.dataset.playing, pend: el.querySelector('.sp-sub-pend').hidden ? '' : el.querySelector('.sp-sub-pend').textContent, next: !el.querySelector('.sp-sub-next').hidden, label: el.getAttribute('aria-label'), visible: r.width > 0 && getComputedStyle(el).visibility !== 'hidden', w: Math.round(r.width), h: Math.round(r.height) };
  }, S);
  const back = () => p.evaluate(() => document.querySelector('#stphone-root').classList.contains('sp-show-back'));
  const R = {};

  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同班同学，篮球队', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await state();
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  await homeBtn(); await homeBtn();

  // 1. 翻到背面：副屏显示时间
  await flip();
  R.backShown = await back();
  R.idle = await sub();
  // 副屏在摄像头平台里，不出平台
  R.inCam = await p.evaluate(() => {
    const c = document.querySelector('#stphone-root .sp-cam').getBoundingClientRect();
    const s = document.querySelector('#stphone-root .sp-sub').getBoundingClientRect();
    const lens = [...document.querySelectorAll('#stphone-root .sp-cam .sp-lens')].map(x => x.getBoundingClientRect());
    return { inside: s.left >= c.left && s.right <= c.right && s.top >= c.top && s.bottom <= c.bottom, clearOfLens: lens.every(l => l.right <= s.left + 0.5 || l.left >= s.right - 0.5) };
  });
  await shot('b1-idle');
  // 点平常的副屏：翻回正面
  await p.click(S); await p.waitForTimeout(450);
  R.idleTapFront = !(await back());

  // 2. 放歌：副屏显示歌名、音浪；点一下暂停，再点接着放
  await p.click(L('[data-app="music"]')); await p.waitForTimeout(300);
  if (!(await p.locator(L('button[aria-label="添加音乐"]')).count())) { await p.click('#stphone-root .sp-folder-ov [data-app="music"]'); await p.waitForTimeout(400); }
  await p.click(L('button[aria-label="添加音乐"]')); await p.waitForTimeout(200);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#stphone-root .sp-pop button:has-text("上传音频")')]);
  await chooser.setFiles([path.join(dir, 'Band - Evening Practice.wav')]);
  await p.waitForSelector(L('.sp-mu-row'), { timeout: 15000 });
  await p.click(L('.sp-mu-row >> nth=0')); await p.waitForTimeout(1200);
  await homeBtn(); await homeBtn();
  await flip();
  R.music = await sub();
  R.waveAnim = await p.evaluate(() => getComputedStyle(document.querySelector('#stphone-root .sp-sub-wave i')).animationName);
  await shot('b2-music');
  await p.click(S); await p.waitForTimeout(400);
  R.afterTap = await sub();
  R.stillBack = await back();
  await p.click(S); await p.waitForTimeout(400);
  R.afterTap2 = (await sub()).playing;

  // 3. 看着背面来消息：副屏亮一下显示是谁；点一下翻回正面、打开那条聊天
  await queue(upd([
    { ref: 'c', type: 'clock.set', origin: 'extracted', date: '2026-03-09', time: '21:40', basis: '' },
    { ref: 'm0', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin, to: 'user', content: { text: '你到家了吗' } },
  ]));
  await story('晚上九点四十，林澈发来“你到家了吗”。');
  await p.waitForFunction(sel => document.querySelector(sel)?.dataset.mode === 'flash', S, { timeout: 8000 }).catch(() => {});
  R.flash = await sub();
  R.lit = await p.evaluate(sel => document.querySelector(sel).classList.contains('sp-sub-lit'), S);
  await shot('b3-flash');
  await p.click(S); await p.waitForTimeout(800);
  R.flashTapFront = !(await back());
  R.openedChat = await p.evaluate(sel => (document.querySelector(sel)?.innerText || '').includes('你到家了吗'), M);
  await shot('b4-opened');
  await homeBtn(); await homeBtn(); await homeBtn();

  // 4. 看着背面来电：副屏先显示来电；点一下翻回正面看到来电界面
  await flip();
  await queue(upd([{ ref: 'r', type: 'call.ring', origin: 'npc_initiative', actor: lin, call: 'voice', content: { text: '在哪呢' }, basis: '正文：林澈打来电话' }]));
  await story('林澈打来了电话。');
  await p.waitForFunction(sel => document.querySelector(sel)?.dataset.mode === 'ring', S, { timeout: 10000 }).catch(() => {});
  R.ring = await sub();
  R.ringStillBack = await back();
  await shot('b5-ring');
  if (R.ring?.mode === 'ring') {
    await p.click(S); await p.waitForTimeout(500);
    R.ringTapFront = !(await back());
    R.callScreen = await p.locator('#stphone-root .sp-call[data-phase="incoming"]').isVisible().catch(() => false);
    await p.click('#stphone-root .sp-call .sp-call-decline, #stphone-root .sp-call .sp-call-hang').catch(() => {});
    await p.waitForTimeout(1500);
  }

  // 5. 摆件显示背面：收起后副屏也在，点副屏的“暂停”不打开手机
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.idle = 'decor'; s.decorBack = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(600);
  R.decor = await p.evaluate(() => ({ decor: document.querySelector('#stphone-root').classList.contains('sp-decor'), back: document.querySelector('#stphone-root').classList.contains('sp-show-back') }));
  R.decorSub = await sub();
  await p.locator('#stphone-root').screenshot({ path: out + 'b6-decor.png' });
  if (R.decorSub?.mode === 'music') {
    const before = R.decorSub.playing;
    await p.click(S); await p.waitForTimeout(500);
    R.decorToggle = { before, after: (await sub()).playing, stillDecor: await p.evaluate(() => document.querySelector('#stphone-root').classList.contains('sp-decor')) };
  }
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(600);
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.idle = 'fold'; });

  // 6. 公仔壳、展开后翻到背面：副屏还在摄像头平台里、不压镜头
  await p.click('#stphone-root .sp-lock-hint', { force: true }).catch(() => {});
  await p.waitForTimeout(300);
  const geo = () => p.evaluate(() => {
    const c = document.querySelector('#stphone-root .sp-cam').getBoundingClientRect();
    const s = document.querySelector('#stphone-root .sp-sub').getBoundingClientRect();
    const lens = [...document.querySelectorAll('#stphone-root .sp-cam .sp-lens')].map(x => x.getBoundingClientRect());
    const side = document.querySelector('#stphone-root .sp-cam-side').getBoundingClientRect();
    return { inside: s.left >= c.left - 0.5 && s.right <= c.right + 0.5, clearOfLens: lens.every(l => l.right <= s.left + 0.5 || l.left >= s.right - 0.5), clearOfFlash: side.left >= s.right - 0.5, w: Math.round(s.width) };
  });
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(200);
  await p.click(L('.sp-set-cat[data-cat="look"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-outfit >> text=垂耳小狗')); await p.waitForTimeout(300);
  await flip();
  R.charCase = await geo();
  await shot('b7-char');
  await flip();
  await p.hover('#stphone-root .sp-statusbar');
  await p.click('#stphone-root .sp-controls .sp-ctl:nth-child(2)'); await p.waitForTimeout(700);
  await flip();
  R.unfolded = { unfolded: await p.evaluate(() => document.querySelector('#stphone-root').classList.contains('sp-unfolded')), ...(await geo()), mode: (await sub()).mode };
  await shot('b8-unfolded');
  await flip();
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
})();
