// 0.54：收起后是一部合上的小折叠屏（任务 3.7a）——外屏显示时间 / 未读、刚来的消息亮一下、来电、正在更新、正在放歌（开发用）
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
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v54-'));
  fs.chmodSync(dir, 0o755);
  fs.writeFileSync(path.join(dir, 'Band - Evening Practice.wav'), wav(30));
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  const R = {};
  const upd = proposals => '<stphone_update>' + JSON.stringify({ v: 1, proposals }) + '</stphone_update>';
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.idle = 'icon'; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  const st0 = await p.evaluate(() => window.mock.chatMetadata.stphone);
  const lin = Object.values(st0.people).find(x => x.name === '林澈').id;
  await p.click(L('.sp-tab:nth-child(1)')); await p.waitForTimeout(200);
  const story = async (props, text, mid) => {
    await queue(upd(props));
    await p.evaluate(async t => {
      const es = window.SillyTavern.getContext().eventSource;
      await es.emit('generation_started', 'normal', {}, false);
      window.mock.chat.push({ name: '我', is_user: true, mes: '继续' });
      window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: t });
      window.renderChat();
      void es.emit('message_received', window.mock.chat.length - 1, 'normal');
    }, text);
    if (mid) { await p.waitForTimeout(40); await mid(); }
    await p.waitForTimeout(1500);
  };
  const face = () => p.evaluate(() => {
    const l = document.getElementById('stphone-launcher');
    const big = l.querySelector('.sp-fold-big');
    const r = l.getBoundingClientRect();
    return { mode: l.dataset.mode, playing: l.dataset.playing, tone: l.dataset.tone, big: big.textContent, small: l.querySelector('.sp-fold-small').textContent, glyph: l.querySelector('.sp-fold-glyph').textContent, bigFits: big.scrollWidth <= big.clientWidth + 1, w: Math.round(r.width), h: Math.round(r.height), visible: !l.classList.contains('sp-hidden') };
  });
  const shot = async name => {
    const r = await p.locator('#stphone-launcher').boundingBox();
    await p.screenshot({ path: out + name + '.png', clip: { x: r.x - 24, y: r.y - 24, width: r.width + 48, height: r.height + 48 } });
  };

  // ---------- 1. 收起：平常的样子（时间、日期） ----------
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(300);
  R.idle = await face();
  await shot('a1-idle');

  // ---------- 2. 正文后更新：外屏显示进度；林澈发来消息：外屏亮一下，显示“林”和一行预览 ----------
  await story([{ type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin, to: 'user', content: { text: '下午的课取消了，去图书馆吗' }, basis: '刚收到通知' }], '午休快结束了，手机震了一下。', async () => {
    R.busy = await face();
    await shot('a2-busy');
  });
  R.flash = await face();
  await shot('a3-flash');
  await p.waitForTimeout(6500);
  R.afterFlash = await face();
  await shot('a4-unread');

  // ---------- 3. 来电：外屏变绿，显示是谁 ----------
  await story([{ type: 'call.ring', origin: 'npc_initiative', actor: lin, call: 'voice', content: { text: '你到哪了？' }, voicemail: '看到回电话。', basis: '约好的时间到了' }], '天黑了，你还没到，手机响了起来。');
  await p.waitForTimeout(600);
  R.ring = await face();
  await shot('a5-ring');
  await p.click('#stphone-call .sp-oc-no').catch(() => {}); await p.waitForTimeout(800);
  R.afterRing = (await face()).mode;

  // ---------- 4. 放歌：外屏显示歌名、歌手、音浪；暂停后音浪不动 ----------
  await p.click('#stphone-launcher .sp-fold-screen'); await p.waitForTimeout(400);
  if (await p.locator('#stphone-root .sp-lock-hint').isVisible().catch(() => false)) { await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300); }
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(300);
  R.musicIcon = await p.locator(L('[data-app="music"]')).count();
  if (R.musicIcon) {
    await p.click(L('[data-app="music"]')); await p.waitForTimeout(300);
    // 在文件夹里：再点一次文件夹里的图标
    if (await p.locator('#stphone-root [data-app="music"] >> visible=true').count() && !(await p.locator(L('button[aria-label="添加音乐"]')).count())) { await p.click('#stphone-root .sp-folder-ov [data-app="music"]'); await p.waitForTimeout(400); }
    await p.click(L('button[aria-label="添加音乐"]')); await p.waitForTimeout(200);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#stphone-root .sp-pop button:has-text("上传音频")')]);
    await chooser.setFiles([path.join(dir, 'Band - Evening Practice.wav')]);
    await p.waitForSelector(L('.sp-mu-row'), { timeout: 15000 }).catch(async () => console.log('TOAST', await p.locator('#stphone-root .sp-toast').innerText().catch(() => '')));
    await p.click(L('.sp-mu-row >> nth=0')); await p.waitForTimeout(1200);
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(500);
    R.music = await face();
    await shot('a6-music');
  }

  // ---------- 4b. 合上 / 展开的动画（3.7b）：放的时候手机在动、小折叠屏先藏着，放完到位；连点两下不会卡住 ----------
  {
    const st = () => p.evaluate(() => {
      const root = document.getElementById('stphone-root');
      const l = document.getElementById('stphone-launcher');
      return { open: root.classList.contains('sp-open'), anims: root.getAnimations().length, wait: l.classList.contains('sp-fold-wait'), lhidden: l.classList.contains('sp-hidden'), pop: l.classList.contains('sp-fold-pop'), vis: p => 0 };
    });
    await p.click('#stphone-launcher .sp-fold-screen'); await p.waitForTimeout(900);
    if (await p.locator('#stphone-root .sp-lock-hint').isVisible().catch(() => false)) { await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300); }
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(160);
    R.closeMid = await st();
    await p.screenshot({ path: out + 'c1-closing.png' });
    await p.waitForTimeout(700);
    R.closeEnd = await st();
    await p.click('#stphone-launcher .sp-fold-screen'); await p.waitForTimeout(140);
    R.openMid = await st();
    await p.screenshot({ path: out + 'c2-opening.png' });
    await p.waitForTimeout(700);
    R.openEnd = await st();
    if (await p.locator('#stphone-root .sp-lock-hint').isVisible().catch(() => false)) { await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300); }
    // 连点：收起后马上又打开，再马上收起
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(80);
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(80);
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(900);
    R.rapidEnd = await st();
  }

  // ---------- 4c. 长按（3.7c）：快捷操作；快速回复直接发出去；暂停音乐；换大小；右键同样弹；Esc 关掉 ----------
  {
    const lb = await p.locator('#stphone-launcher').boundingBox();
    const cx = lb.x + lb.width / 2, cy = lb.y + lb.height / 2;
    const longPress = async () => { await p.mouse.move(cx, cy); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up(); await p.waitForTimeout(200); };
    const labels = () => p.$$eval('#stphone-quick .sp-qk-item span', xs => xs.map(x => x.textContent));
    await longPress();
    R.qkLabels = await labels();
    R.qkPhoneStaysClosed = !(await p.locator('#stphone-root.sp-open:not(.sp-decor)').count());
    const qb = await p.locator('#stphone-quick').boundingBox();
    R.qkInside = !!qb && qb.x >= 0 && qb.y >= 0 && qb.x + qb.width <= 1400 && qb.y + qb.height <= 900 && qb.x + qb.width <= lb.x;
    await p.screenshot({ path: out + 'd1-quick.png', clip: { x: Math.max(0, qb.x - 20), y: Math.max(0, Math.min(qb.y, lb.y) - 20), width: lb.x + lb.width - qb.x + 40, height: Math.max(qb.y + qb.height, lb.y + lb.height + 60) - Math.min(qb.y, lb.y) + 40 } });
    // 快速回复
    await queue(upd([]));
    await p.click('#stphone-quick .sp-qk-item:has-text("回复")'); await p.waitForTimeout(150);
    R.qkInputFocused = await p.evaluate(() => document.activeElement?.classList.contains('sp-qk-input'));
    await p.screenshot({ path: out + 'd2-quick-reply.png', clip: { x: Math.max(0, qb.x - 20), y: Math.max(0, Math.min(qb.y, lb.y) - 60), width: lb.x + lb.width - qb.x + 40, height: 300 } });
    await p.keyboard.type('好，马上到');
    await p.keyboard.press('Enter'); await p.waitForTimeout(500);
    R.qkClosedAfterSend = !(await p.locator('#stphone-quick').count());
    const st = await p.evaluate(() => window.mock.chatMetadata.stphone);
    R.qkSent = st.events.some(e => e.type === 'dm.send' && e.actor === 'user' && JSON.stringify(e.payload).includes('好，马上到'));
    // 暂停音乐
    if (R.musicIcon) {
      await longPress();
      await p.click('#stphone-quick .sp-qk-item:has-text("暂停音乐")'); await p.waitForTimeout(300);
      R.qkPaused = await p.locator('#stphone-launcher').getAttribute('data-playing');
    }
    // 右键弹出 → 换成大号
    await p.mouse.click(cx, cy, { button: 'right' }); await p.waitForTimeout(200);
    R.qkRight = (await labels()).length > 0;
    await p.click('#stphone-quick .sp-qk-item:has-text("换成大号")'); await p.waitForTimeout(300);
    const big = await p.locator('#stphone-launcher').boundingBox();
    R.qkBig = [Math.round(big.width), Math.round(big.height)];
    R.qkSaved = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.coverSize);
    await p.screenshot({ path: out + 'd3-large.png', clip: { x: big.x - 30, y: big.y - 30, width: big.width + 60, height: big.height + 90 } });
    // Esc 关掉
    await p.mouse.click(big.x + big.width / 2, big.y + big.height / 2, { button: 'right' }); await p.waitForTimeout(200);
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    R.qkEsc = !(await p.locator('#stphone-quick').count());
    // 普通点一下仍然打开手机
    await p.mouse.click(big.x + big.width / 2, big.y + big.height / 2); await p.waitForTimeout(700);
    R.qkTapOpens = !!(await p.locator('#stphone-root.sp-open').count());
  }

  // ---------- 5. 手机上：小一点（48×70），不出屏幕 ----------
  const mctx = await b.newContext({ ...devices['iPhone 13'] });
  const mp = await mctx.newPage();
  mp.on('pageerror', e => errs.push('M PAGEERR ' + e.message));
  await serve(mp);
  await mp.goto('http://127.0.0.1:8765/test/harness/index.html');
  await mp.evaluate(() => localStorage.clear()); await mp.reload(); await mp.waitForTimeout(300);
  await mp.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await mp.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await mp.waitForTimeout(300);
  const mr = await mp.evaluate(() => { const l = document.getElementById('stphone-launcher'); const r = l.getBoundingClientRect(); return { visible: !l.classList.contains('sp-hidden'), w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, big: l.querySelector('.sp-fold-big').textContent }; });
  R.mobile = mr;
  if (mr.visible) {
    const r = await mp.locator('#stphone-launcher').boundingBox();
    await mp.screenshot({ path: out + 'b1-mobile.png' });
    await mp.screenshot({ path: out + 'b2-mobile-zoom.png', clip: { x: Math.max(0, r.x - 20), y: Math.max(0, r.y - 20), width: r.width + 40, height: r.height + 40 } });
  }

  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  const ok = R.idle.visible && R.idle.mode === 'idle' && /^\d{1,2}:\d\d$/.test(R.idle.big) && R.idle.bigFits && R.idle.w === 58 && R.idle.h === 86
    && R.busy.mode === 'busy' && R.busy.tone === 'busy'
    && R.flash.mode === 'flash' && R.flash.glyph === '林' && R.flash.small.startsWith('下午的课')
    && R.afterFlash.mode === 'idle' && R.afterFlash.small === '1 条未读'
    && R.ring.mode === 'ring' && R.ring.glyph === '林' && R.ring.small === '来电' && R.afterRing !== 'ring'
    && (!R.musicIcon || (R.music.mode === 'music' && R.music.playing === '1' && R.music.big.includes('Evening') && R.music.small === 'Band'))
    && R.closeMid.open && R.closeMid.anims === 1 && R.closeMid.wait && !R.closeEnd.open && R.closeEnd.anims === 0 && !R.closeEnd.wait && !R.closeEnd.lhidden
    && R.openMid.open && R.openMid.anims === 1 && R.openMid.lhidden && R.openEnd.anims === 0
    && !R.rapidEnd.open && R.rapidEnd.anims === 0 && !R.rapidEnd.wait && !R.rapidEnd.lhidden
    && R.qkLabels.includes('回复 林澈') && R.qkLabels.includes('打开手机') && R.qkLabels.includes('换成大号') && (!R.musicIcon || R.qkLabels.includes('暂停音乐')) && R.qkPhoneStaysClosed && R.qkInside
    && R.qkInputFocused && R.qkClosedAfterSend && R.qkSent && (!R.musicIcon || R.qkPaused === '0') && R.qkRight && R.qkBig[0] === 74 && R.qkBig[1] === 108 && R.qkSaved === 'large' && R.qkEsc && R.qkTapOpens
    && (!mr.visible || (mr.w === 48 && mr.h === 70 && mr.inside))
    && !errs.length;
  console.log(ok ? 'V54 OK' : 'V54 FAIL');
  await b.close();
})();
