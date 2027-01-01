// 0.55：控制中心（任务 3.8a）——点状态栏右边打开、左边仍是通知中心；飞行、深浅色、展开合上、从正文更新、正在播放；长按小折叠屏里的“控制中心”；手机上从右边往下划（开发用）
const { chromium, devices } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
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
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.idle = 'icon'; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  const sb = async () => p.locator('#stphone-root .sp-statusbar').boundingBox();
  const tapStatus = async frac => { const r = await sb(); await p.mouse.click(r.x + r.width * frac, r.y + r.height / 2); await p.waitForTimeout(350); };
  const has = sel => p.locator(sel).count().then(n => n > 0);

  // 1. 右边 → 控制中心；左边 → 通知中心；打开一边时另一边关掉
  await tapStatus(0.9);
  R.ccOpen = await has('#stphone-root .sp-cc.sp-show');
  R.ncWhenCc = await has('#stphone-root .sp-nc.sp-show');
  R.tiles = await p.$$eval('#stphone-root .sp-cc-tile', xs => xs.map(x => x.dataset.cc));
  R.musicEmpty = await has('#stphone-root .sp-cc-music.sp-empty');
  await p.screenshot({ path: out + 'a1-cc-folded.png' });
  await tapStatus(0.1);
  R.ncOpen = await has('#stphone-root .sp-nc.sp-show');
  R.ccGone = !(await has('#stphone-root .sp-cc'));
  // 通知中心里的“控制中心”按钮
  await p.click('#stphone-root .sp-nc-plane'); await p.waitForTimeout(350);
  R.ncButton = (await has('#stphone-root .sp-cc.sp-show')) && !(await has('#stphone-root .sp-nc.sp-show'));

  // 2. 飞行模式、深浅色
  await p.click('#stphone-root .sp-cc-tile[data-cc="airplane"]'); await p.waitForTimeout(150);
  R.airplane = await p.evaluate(() => ({ set: window.SillyTavern.getContext().extensionSettings.stphone.airplane, cls: document.getElementById('stphone-root').classList.contains('sp-airplane'), pressed: document.querySelector('#stphone-root .sp-cc-tile[data-cc="airplane"]').getAttribute('aria-pressed') }));
  await p.click('#stphone-root .sp-cc-tile[data-cc="dark"]'); await p.waitForTimeout(150);
  R.dark = await p.evaluate(() => ({ set: window.SillyTavern.getContext().extensionSettings.stphone.theme.dark, cls: document.getElementById('stphone-root').classList.contains('sp-dark'), label: document.querySelector('#stphone-root .sp-cc-tile[data-cc="dark"] b').textContent }));
  await p.screenshot({ path: out + 'a2-cc-dark-airplane.png' });
  await p.click('#stphone-root .sp-cc-tile[data-cc="dark"]'); await p.waitForTimeout(100);
  await p.click('#stphone-root .sp-cc-tile[data-cc="airplane"]'); await p.waitForTimeout(100);
  R.restored = await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; return !s.airplane && !s.theme.dark; });
  // 勿扰、静音：状态栏上有小图标；亮度、音量滑块
  await p.click('#stphone-root .sp-cc-tile[data-cc="dnd"]'); await p.waitForTimeout(100);
  await p.click('#stphone-root .sp-cc-tile[data-cc="silent"]'); await p.waitForTimeout(100);
  const setRange = (id, v) => p.evaluate(({ id, v }) => { const el = document.querySelector(`#stphone-root .sp-cc-range[data-cc="${id}"]`); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, { id, v });
  await setRange('brightness', 60);
  await setRange('volume', 35);
  await setRange('brightness', 10);
  await p.waitForTimeout(800);
  R.b = await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; const root = document.getElementById('stphone-root'); const vis = c => getComputedStyle(root.querySelector(c)).display !== 'none'; return { dnd: s.dnd, silent: s.silent, bright: s.brightness, vol: s.volume, dim: getComputedStyle(root.querySelector('.sp-dim')).opacity, dndIc: vis('.sp-dnd-ic'), silentIc: vis('.sp-silent-ic'), val: root.querySelector('.sp-cc-range[data-cc="brightness"]').value }; });
  await p.screenshot({ path: out + 'a2b-cc-dnd-dim.png' });
  // 调暗时屏幕照样点得到
  R.dimClickThrough = await p.evaluate(() => { const r = document.querySelector('#stphone-root .sp-cc-tile[data-cc="dark"]').getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!el?.closest('.sp-cc-tile'); });
  await setRange('brightness', 100);
  await p.click('#stphone-root .sp-cc-tile[data-cc="silent"]'); await p.waitForTimeout(100);
  // Esc 关掉
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  R.esc = !(await has('#stphone-root .sp-cc'));

  // 3. 展开：面板靠右、不出屏幕；合上
  await tapStatus(0.9);
  const foldedBefore = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.folded);
  await p.click('#stphone-root .sp-cc-tile[data-cc="fold"]'); await p.waitForTimeout(900);
  R.foldFlip = (await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.folded)) !== foldedBefore;
  R.ccClosedAfterFold = !(await has('#stphone-root .sp-cc'));
  await tapStatus(0.95);
  const pb = await p.locator('#stphone-root .sp-cc-panel').boundingBox();
  const scr = await p.locator('#stphone-root .sp-screen').boundingBox();
  R.unfoldedPanel = !!pb && pb.x >= scr.x - 1 && pb.x + pb.width <= scr.x + scr.width + 1 && pb.x > scr.x + scr.width / 3;
  R.foldLabel = await p.textContent('#stphone-root .sp-cc-tile[data-cc="fold"] b');
  await p.screenshot({ path: out + 'a3-cc-unfolded.png' });
  await p.click('#stphone-root .sp-cc-tile[data-cc="fold"]'); await p.waitForTimeout(900);

  // 3b. 勿扰：正文没提手机、剧情过了一天，也不去请人物主动（不调用模型）；关掉勿扰后照常
  const storyNoPhone = async () => {
    const before = await p.evaluate(() => window.prompts.length);
    await p.evaluate(async () => {
      const es = window.SillyTavern.getContext().eventSource;
      await es.emit('generation_started', 'normal', {}, false);
      window.mock.chat.push({ name: '我', is_user: true, mes: '继续' });
      window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '第二天早上，雨停了，操场上很安静。' });
      window.renderChat();
      await es.emit('message_received', window.mock.chat.length - 1, 'normal');
    });
    await p.waitForTimeout(1500);
    return (await p.evaluate(() => window.prompts.length)) - before;
  };
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.autoUpdate = 'always'; });
  R.dndCalls = await storyNoPhone();
  await p.evaluate(x => window.genQueue.push(x), upd([]));
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.dnd = false; });
  R.normalCalls = await storyNoPhone();
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.autoUpdate = 'smart'; });

  // 4. 从正文更新：正文里林澈发了消息，点了以后进了手机
  await p.evaluate(() => {
    window.mock.chat.push({ name: '我', is_user: true, mes: '继续' });
    window.mock.chat.push({ name: '青川高中', is_user: false, swipe_id: 0, mes: '她发了条朋友圈：“明天带伞”。' });
    window.renderChat();
  });
  await p.evaluate(x => window.genQueue.push(x), upd([{ ref: 'p', type: 'moment.post', origin: 'extracted', actor: 'user', content: { text: '明天带伞' } }]));
  await tapStatus(0.9);
  await p.click('#stphone-root .sp-cc-tile[data-cc="extract"]'); await p.waitForTimeout(1800);
  R.extractClosed = !(await has('#stphone-root .sp-cc'));
  R.extracted = await p.evaluate(() => JSON.stringify(window.mock.chatMetadata.stphone ?? {}).includes('明天带伞'));
  // 设置入口
  await tapStatus(0.9);
  await p.click('#stphone-root .sp-cc-link:has-text("设置")'); await p.waitForTimeout(400);
  R.settings = await has('#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind) .sp-set-search, #stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind) .sp-set-group');

  // 5. 收起后长按小折叠屏 → 控制中心：打开手机并拉出控制中心
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(900);
  const lb = await p.locator('#stphone-launcher').boundingBox();
  await p.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up(); await p.waitForTimeout(200);
  R.qk = await p.$$eval('#stphone-quick .sp-qk-item span', xs => xs.map(x => x.textContent));
  await p.click('#stphone-quick .sp-qk-item:has-text("控制中心")'); await p.waitForTimeout(1200);
  R.qkCc = (await has('#stphone-root.sp-open')) && (await has('#stphone-root .sp-cc.sp-show'));

  // 6. 手机上：从状态栏右边往下划 → 控制中心；左边往下划 → 通知中心；没有折叠开关；不出屏幕
  const mctx = await b.newContext({ ...devices['iPhone 13'] });
  const mp = await mctx.newPage();
  mp.on('pageerror', e => errs.push('M PAGEERR ' + e.message));
  await serve(mp);
  await mp.goto('http://127.0.0.1:8765/test/harness/index.html');
  await mp.evaluate(() => localStorage.clear()); await mp.reload(); await mp.waitForTimeout(300);
  await mp.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await mp.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  await mp.waitForTimeout(300);
  await mp.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', altKey: true, bubbles: true })));
  await mp.waitForTimeout(400);
  if (!(await mp.locator('#stphone-root.sp-open').count())) { await mp.tap('#stphone-launcher'); await mp.waitForTimeout(900); }
  if (await mp.locator('#stphone-root .sp-lock-hint').isVisible().catch(() => false)) { await mp.tap('#stphone-root .sp-lock-hint'); await mp.waitForTimeout(400); }
  const swipe = async frac => {
    const r = await mp.locator('#stphone-root .sp-statusbar').boundingBox();
    const x = r.x + r.width * frac, y = r.y + r.height / 2;
    await mp.evaluate(({ x, y }) => {
      const el = document.querySelector('#stphone-root .sp-statusbar');
      const ev = (t, yy) => el.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: yy, pointerId: 7, bubbles: true }));
      ev('pointerdown', y); ev('pointerup', y + 60);
    }, { x, y });
    await mp.waitForTimeout(400);
  };
  await swipe(0.9);
  R.mCc = await mp.locator('#stphone-root .sp-cc.sp-show').count() > 0;
  R.mTiles = await mp.$$eval('#stphone-root .sp-cc-tile', xs => xs.map(x => x.dataset.cc));
  const mpb = await mp.locator('#stphone-root .sp-cc-panel').boundingBox().catch(() => null);
  const vw = mp.viewportSize();
  R.mInside = !!mpb && mpb.x >= -1 && mpb.x + mpb.width <= vw.width + 1;
  await mp.screenshot({ path: out + 'b1-mobile-cc.png' });
  await mp.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await mp.waitForTimeout(300);
  await swipe(0.1);
  R.mNc = (await mp.locator('#stphone-root .sp-nc.sp-show').count() > 0) && !(await mp.locator('#stphone-root .sp-cc').count());

  // 7. 手机横屏：本来是两栏内屏；控制中心里开竖屏锁定后变回单栏，再关掉恢复
  {
    const lctx = await b.newContext({ ...devices['iPhone 13 landscape'] });
    const lp = await lctx.newPage();
    lp.on('pageerror', e => errs.push('L PAGEERR ' + e.message));
    await serve(lp);
    await lp.goto('http://127.0.0.1:8765/test/harness/index.html');
    await lp.evaluate(() => localStorage.clear()); await lp.reload(); await lp.waitForTimeout(300);
    await lp.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
    await lp.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
    await lp.waitForTimeout(300);
    if (!(await lp.locator('#stphone-root.sp-open').count())) { await lp.tap('#stphone-launcher'); await lp.waitForTimeout(900); }
    if (await lp.locator('#stphone-root .sp-lock-hint').isVisible().catch(() => false)) { await lp.tap('#stphone-root .sp-lock-hint'); await lp.waitForTimeout(400); }
    const unf = () => lp.evaluate(() => document.getElementById('stphone-root').classList.contains('sp-unfolded'));
    R.lBefore = await unf();
    const open = async () => {
      const r = await lp.locator('#stphone-root .sp-statusbar').boundingBox();
      await lp.evaluate(({ x, y }) => { const el = document.querySelector('#stphone-root .sp-statusbar'); const ev = (t, yy) => el.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: yy, pointerId: 9, bubbles: true })); ev('pointerdown', y); ev('pointerup', y + 60); }, { x: r.x + r.width * 0.92, y: r.y + r.height / 2 });
      await lp.waitForTimeout(400);
    };
    await open();
    R.lTiles = await lp.$$eval('#stphone-root .sp-cc-tile', xs => xs.map(x => x.dataset.cc));
    await lp.screenshot({ path: out + 'c1-landscape-cc.png' });
    await lp.click('#stphone-root .sp-cc-tile[data-cc="rotate"]'); await lp.waitForTimeout(600);
    R.lLocked = await unf();
    R.lSaved = await lp.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.rotateLock);
    await lp.screenshot({ path: out + 'c2-landscape-locked.png' });
    await open();
    await lp.click('#stphone-root .sp-cc-tile[data-cc="rotate"]'); await lp.waitForTimeout(600);
    R.lAfter = await unf();
  }

  console.log(JSON.stringify(R, null, 1));
  errs.forEach(e => console.log('ERR', e));
  const ok = R.ccOpen && !R.ncWhenCc && R.tiles.join() === 'airplane,dnd,silent,dark,fold,mode,extract,refresh' && R.musicEmpty
    && R.ncOpen && R.ccGone && R.ncButton
    && R.airplane.set === true && R.airplane.cls && R.airplane.pressed === 'true'
    && R.dark.set === true && R.dark.cls && R.dark.label === '深色' && R.restored && R.esc
    && R.b.dnd === true && R.b.silent === true && R.b.bright === 30 && R.b.vol === 35 && R.b.dim === '0.7' && R.b.dndIc && R.b.silentIc && R.b.val === '30' && R.dimClickThrough
    && R.dndCalls === 0 && R.normalCalls >= 1
    && R.foldFlip && R.ccClosedAfterFold && R.unfoldedPanel && R.foldLabel === '合上'
    && R.extractClosed && R.extracted && R.settings
    && R.qk.includes('控制中心') && R.qkCc
    && R.mCc && !R.mTiles.includes('fold') && R.mTiles.includes('rotate') && R.lBefore === true && R.lTiles.includes('rotate') && R.lLocked === false && R.lSaved === true && R.lAfter === true && R.mInside && R.mNc
    && !errs.length;
  console.log(ok ? 'V55 OK' : 'V55 FAIL');
  await b.close();
})();
