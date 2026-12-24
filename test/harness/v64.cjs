// 0.64：灵动岛（任务 4b.1）——通话界面收起后顶部胶囊显示时长、点一下回到通话；放歌时胶囊显示歌名和音浪、
// 打开音乐 App 时不显示、点一下打开音乐；两件事同时有小圆点；通话结束胶囊消失；手机铺满时胶囊也在、不溢出
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v64.cjs <截图目录>/
const { chromium, devices } = require('playwright');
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
async function setup(b, ctxOpts) {
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.replyDelay = 1; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(300);
  return { p, errs };
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v64-'));
  fs.chmodSync(dir, 0o755);
  fs.writeFileSync(path.join(dir, 'Band - Evening Practice.wav'), wav(60));
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const R = {};
  const { p, errs } = await setup(b, { viewport: { width: 1280, height: 860 } });
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const D = '#stphone-root .sp-dyn';
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(250); };
  const dyn = () => p.evaluate(sel => { const el = document.querySelector(sel); return el && !el.hidden ? { mode: el.dataset.mode, label: el.querySelector('.sp-dyn-label').textContent, extra: el.dataset.extra, wave: el.dataset.wave, title: el.title } : null; }, D);

  R.atStart = await dyn();
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同班同学，篮球队', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn(); await homeBtn();

  // 1. 打电话：呼叫中收起 → 胶囊“呼叫中”；接通后时长在走；点胶囊回到通话
  await p.click(L('.sp-dock [data-app="phone"]')); await p.waitForTimeout(250);
  await p.click(L('.sp-cal-seg button >> text=通讯录')); await p.waitForTimeout(150);
  await queue(JSON.stringify({ answer: 'yes', lines: ['喂？'], sound: '' }));
  await p.click(L('button[aria-label="语音通话"]')); await p.waitForTimeout(400);
  R.minBtn = await p.locator('#stphone-root .sp-call .sp-call-min').isVisible();
  R.dynWhileCallShown = await dyn();
  await shot('a1-dialing');
  await p.click('#stphone-root .sp-call .sp-call-min'); await p.waitForTimeout(300);
  R.callHidden = await p.locator('#stphone-root .sp-call').isHidden();
  R.dialing = await dyn();
  await p.waitForFunction(() => document.querySelector('#stphone-root .sp-call')?.dataset.phase === 'connected', null, { timeout: 9000 });
  await p.waitForTimeout(300);
  R.connectComesBack = await p.locator('#stphone-root .sp-call').isVisible();
  await p.click('#stphone-root .sp-call .sp-call-min'); await p.waitForTimeout(2300);
  R.connected = await dyn();
  await shot('a2-call-island');
  // 胶囊不和时间、信号图标叠在一起
  R.overlap = await p.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    const d = r('#stphone-root .sp-dyn'), t = r('#stphone-root .sp-time'), s = r('#stphone-root .sp-sys');
    return { leftGap: Math.round(d.left - t.right), rightGap: Math.round(s.left - d.right), w: Math.round(d.width) };
  });
  await p.click(D); await p.waitForTimeout(300);
  R.restored = await p.locator('#stphone-root .sp-call').isVisible();
  R.afterRestore = await dyn();

  // 2. 通话中收起再去放歌：胶囊显示通话、右边小圆点是放歌
  await p.click('#stphone-root .sp-call .sp-call-min'); await p.waitForTimeout(200);
  await homeBtn();
  await p.click(L('[data-app="music"]')); await p.waitForTimeout(300);
  if (await p.locator('#stphone-root [data-app="music"] >> visible=true').count() && !(await p.locator(L('button[aria-label="添加音乐"]')).count())) { await p.click('#stphone-root .sp-folder-ov [data-app="music"]'); await p.waitForTimeout(400); }
  await p.click(L('button[aria-label="添加音乐"]')); await p.waitForTimeout(200);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#stphone-root .sp-pop button:has-text("上传音频")')]);
  await chooser.setFiles([path.join(dir, 'Band - Evening Practice.wav')]);
  await p.waitForSelector(L('.sp-mu-row'), { timeout: 15000 });
  await p.click(L('.sp-mu-row >> nth=0')); await p.waitForTimeout(1200);
  R.inMusicApp = await dyn();
  await homeBtn(); await homeBtn(); await p.waitForTimeout(200);
  R.callPlusMusic = await dyn();
  await shot('a3-two');
  // 挂断：胶囊换成放歌
  await p.click(D); await p.waitForTimeout(300);
  await p.click('#stphone-root .sp-call .sp-call-hang'); await p.waitForTimeout(2600);
  R.callGone = await p.locator('#stphone-root .sp-call').count() === 0;
  R.musicOnly = await dyn();
  await shot('a4-music');
  // 点胶囊打开音乐 App，胶囊收起
  await p.click(D); await p.waitForTimeout(400);
  R.musicOpened = await p.locator(L('[aria-label="暂停"]')).count() > 0;
  R.afterMusicTap = await dyn();
  // 暂停后胶囊不显示
  await p.click(L('[aria-label="暂停"] >> nth=0')); await p.waitForTimeout(300);
  await homeBtn(); await homeBtn();
  R.afterPause = await dyn();
  R.errs = errs;

  // 3. 手机铺满（竖屏）：胶囊在顶上、不出屏
  const m = await setup(b, { ...devices['iPhone 13'] });
  R.mobileErrs = m.errs;
  await m.p.waitForTimeout(300);
  await m.p.evaluate(() => {
    const el = document.querySelector('#stphone-root .sp-dyn');
    el.hidden = false; el.dataset.mode = 'music'; el.dataset.wave = '1'; el.dataset.extra = 'busy';
    el.querySelector('.sp-dyn-label').textContent = '一首名字很长很长的歌';
  });
  await m.p.waitForTimeout(500);
  R.mobileBox = await m.p.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    const d = r('#stphone-root .sp-dyn'), x = r('#stphone-root .sp-dyn-extra'), t = r('#stphone-root .sp-time'), s = r('#stphone-root .sp-sys');
    return { leftGap: Math.round(d.left - t.right), rightGap: Math.round(s.left - Math.max(d.right, x.right)), top: Math.round(d.top), w: Math.round(d.width) };
  });
  await m.p.screenshot({ path: out + 'a5-mobile.png' });

  console.log(JSON.stringify(R, null, 1));
  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
})();
