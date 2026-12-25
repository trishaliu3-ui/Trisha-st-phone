// 0.65：音乐特效（任务 4b.2）——导入的歌律动条跟着真实频谱跳、封面轻跳、歌词逐句亮起、放歌时飘音符；
// 链接的歌做循环动画；“减少动效”开关和系统减少动态效果时全部停下
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v65.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const fs = require('fs');
const os = require('os');
const path = require('path');
const out = process.argv[2] || './shots/';
// 两拍一秒的“鼓点”：低音一下一下的，律动条和封面才有东西可跳
function wav(sec, rate = 16000) {
  const n = sec * rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = Math.exp(-((t * 2) % 1) * 6);
    const v = 0.6 * env * Math.sin(2 * Math.PI * 70 * t) + 0.15 * Math.sin(2 * Math.PI * 880 * t);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2);
  }
  return buf;
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v65-'));
  fs.chmodSync(dir, 0o755);
  fs.writeFileSync(path.join(dir, 'Band - Night Drive.wav'), wav(40));
  fs.writeFileSync(path.join(dir, 'Band - Night Drive.lrc'), '[00:00.00]第一句慢慢开始\n[00:03.00]第二句跟上来\n[00:06.00]第三句\n[00:20.00]最后一句\n');
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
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
  const R = {};
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const vizInfo = () => p.evaluate(sel => {
    const v = document.querySelector(sel + ' .sp-mu-viz');
    if (!v) return null;
    const ys = [...v.querySelectorAll('i')].map(i => { const m = /scaleY\(([\d.]+)\)/.exec(i.style.transform); return m ? Number(m[1]) : 0; });
    const head = document.querySelector(sel + ' .sp-mu-head');
    return { state: v.dataset.state, src: v.dataset.src, max: Math.max(...ys), min: Math.min(...ys), pulse: head?.style.getPropertyValue('--sp-mu-pulse') || '' };
  }, M);

  await p.click(L('[data-app="music"]')); await p.waitForTimeout(300);
  if (!(await p.locator(L('button[aria-label="添加音乐"]')).count())) { await p.click('#stphone-root .sp-folder-ov [data-app="music"]'); await p.waitForTimeout(400); }
  await p.click(L('button[aria-label="添加音乐"]')); await p.waitForTimeout(200);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#stphone-root .sp-pop button:has-text("上传音频")')]);
  await chooser.setFiles([path.join(dir, 'Band - Night Drive.wav'), path.join(dir, 'Band - Night Drive.lrc')]);
  await p.waitForSelector(L('.sp-mu-row'), { timeout: 15000 });
  await p.click(L('.sp-mu-row >> nth=0')); await p.waitForTimeout(1500);

  // 1. 导入的歌：真实频谱
  R.file1 = await vizInfo();
  await p.waitForTimeout(170);
  R.file2 = await vizInfo();
  // 飘音符：开始放歌 2 秒后飘第一个
  await p.waitForTimeout(1000);
  R.note = await p.evaluate(() => { const n = document.querySelector('#stphone-root .sp-fx-note'); return n ? { glyph: n.textContent, top: n.style.top } : null; });
  // 歌词逐句亮起：第二句（3~6 秒）唱到一半左右
  await p.waitForFunction(sel => document.querySelector(sel + ' .sp-mu-line.sp-on')?.dataset.i === '1', M, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(600);
  R.lyric = await p.evaluate(sel => { const l = document.querySelector(sel + ' .sp-mu-line.sp-on'); return l ? { i: l.dataset.i, lp: l.style.getPropertyValue('--sp-lp'), clip: getComputedStyle(l).backgroundClip || getComputedStyle(l).webkitBackgroundClip } : null; }, M);
  await shot('b1-player');

  // 2. 减少动效：设置打开后律动条停下、封面不跳、不再飘音符
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.lessMotion = true; });
  await p.evaluate(() => document.querySelector('#stphone-root').dispatchEvent(new Event('noop')));
  await p.waitForTimeout(400);
  R.less = await vizInfo();
  await p.evaluate(() => document.querySelectorAll('#stphone-root .sp-fx-note').forEach(n => n.remove()));
  // 手动设置里的开关会叫 applyTheme；这里直接看设置页
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.lessMotion = false; });
  await p.waitForTimeout(100);
  // 3. 系统减少动态效果
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.evaluate(() => window.dispatchEvent(new Event('resize')));
  await p.waitForTimeout(300);
  // 暂停再放，让播放页重新看一次
  await p.click(L('.sp-mu-big')); await p.waitForTimeout(200); await p.click(L('.sp-mu-big')); await p.waitForTimeout(400);
  R.sysReduce = await vizInfo();
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await p.click(L('.sp-mu-big')); await p.waitForTimeout(200); await p.click(L('.sp-mu-big')); await p.waitForTimeout(400);
  R.back = await vizInfo();
  // 4. 暂停：律动条趴下
  await p.click(L('.sp-mu-big')); await p.waitForTimeout(500);
  R.paused = await vizInfo();
  R.audible = await p.evaluate(() => { const a = [...document.querySelectorAll('audio')]; return a.length; });

  // 5. 链接的歌：循环动画
  await p.click(L('.sp-nav button[aria-label="返回"]'));
  await p.waitForTimeout(300);
  await p.click(L('button[aria-label="添加音乐"]')); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-pop button:has-text("添加平台链接")'); await p.waitForTimeout(300);
  const ins = p.locator('#stphone-root .sp-sheet input');
  await ins.nth(0).fill('https://y.qq.com/n/ryqq/songDetail/000test');
  await ins.nth(1).fill('链接里的歌');
  await p.click('#stphone-root .sp-sheet .sp-btn-primary'); await p.waitForTimeout(500);
  await p.click(L('.sp-mu-row:has-text("链接里的歌")')); await p.waitForTimeout(800);
  R.link1 = await vizInfo();
  await p.waitForTimeout(230);
  R.link2 = await vizInfo();
  await shot('b2-link');

  // 6. 设置里有“减少动效”
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
})();
