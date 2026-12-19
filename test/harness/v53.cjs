// 0.53：收起后的适配（任务 3.6a）——收起时小图标上的待确认黄标、横幅直达；收起时来电卡片接听 / 拒绝、小图标在响（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const R = {};
  const upd = proposals => '<stphone_update>' + JSON.stringify({ v: 1, proposals }) + '</stphone_update>';

  async function open(idle) {
    const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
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
    await p.evaluate(i => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; s.idle = i; }, idle);
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
    await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
    await p.click(L('.sp-dock [data-app="messages"]'));
    await p.click(L('.sp-tab:nth-child(2)'));
    await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
    await queue(JSON.stringify([{ name: '林澈', summary: '同桌，话少', speechStyle: '短句' }]));
    await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
    await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
    const st = await p.evaluate(() => window.mock.chatMetadata.stphone);
    const lin = Object.values(st.people).find(x => x.name === '林澈').id;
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
    return { p, M, L, lin, story };
  }

  // ---------- 1. 小图标模式：待确认 ----------
  {
    const { p, M, L, lin, story } = await open('icon');
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(300);
    R.launcherShown = await p.locator('#stphone-launcher').isVisible();
    // 正文里写“你回了林澈一句”，但原话对不上 → 待确认
    await story([{ ref: 'u1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin, content: { text: '其实我一直在等你', quote: true } }], '你拿起手机，给林澈回了一句，又把手机扣在桌上。');
    R.pend = await p.locator('#stphone-launcher .sp-pend:not(.sp-hidden)').innerText().catch(() => '');
    R.launcherTitle = await p.locator('#stphone-launcher').getAttribute('title');
    R.banner = await p.locator('#stphone-banner:not(.sp-hidden)').innerText().catch(() => '');
    await p.screenshot({ path: out + 'a1-pend-launcher.png', clip: { x: 900, y: 0, width: 500, height: 900 } });
    // 点黄色标记：打开手机、直达林澈的聊天
    const box = await p.locator('#stphone-launcher .sp-pend').boundingBox();
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await p.waitForTimeout(600);
    R.openedVisible = await p.locator('#stphone-root.sp-open').count() === 1;
    R.locked = await p.locator('#stphone-root .sp-lock:not(.sp-hidden)').count();
    R.chatTitle = await p.locator(L('.sp-nav-title')).innerText().catch(() => '');
    await p.locator('#stphone-root').screenshot({ path: out + 'a2-pend-open.png' });
    // 锁屏上也有一条“待确认”
    await p.evaluate(() => window.__stphonePhone?.lock?.());
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(400);
    R.lockPend = await p.locator('#stphone-root .sp-lock-pend').innerText().catch(() => '');
    await p.locator('#stphone-root').screenshot({ path: out + 'a3-lock-pend.png' });
    await p.close();
  }

  // ---------- 2. 小图标模式：收起时来电，点接听 ----------
  {
    const { p, lin, story } = await open('icon');
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(300);
    await story([{ type: 'call.ring', origin: 'npc_initiative', actor: lin, call: 'voice', content: { text: '你到哪了？' }, voicemail: '看到回电话。', basis: '约好的时间到了' }], '天黑了，你还没到，手机一直安安静静的。');
    await p.waitForTimeout(600);
    R.card = await p.locator('#stphone-call').innerText().catch(() => '');
    R.tone = await p.locator('#stphone-launcher').getAttribute('data-tone');
    R.plainBanner = await p.locator('#stphone-banner:not(.sp-hidden)').count();
    await p.screenshot({ path: out + 'b1-call-card.png', clip: { x: 900, y: 0, width: 500, height: 900 } });
    await p.click('#stphone-call .sp-oc-yes'); await p.waitForTimeout(800);
    R.cardGone = await p.locator('#stphone-call').count() === 0;
    R.phase = await p.locator('#stphone-root .sp-call').getAttribute('data-phase').catch(() => '');
    R.first = await p.locator('#stphone-root .sp-call .sp-call-them').first().innerText().catch(() => '');
    R.toneAfter = await p.locator('#stphone-launcher').getAttribute('data-tone');
    await p.locator('#stphone-root').screenshot({ path: out + 'b2-call-accepted.png' });
    await p.click('#stphone-root .sp-call .sp-call-hang'); await p.waitForTimeout(2000);
    const st = await p.evaluate(() => window.mock.chatMetadata.stphone);
    R.log1 = st.events.filter(e => e.type === 'call.log').map(e => e.payload.result);
    await p.close();
  }

  // ---------- 3. 摆件模式：收起时来电，点拒绝；窄屏卡片不溢出 ----------
  {
    const { p, lin, story } = await open('decor');
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(300);
    R.decor = await p.locator('#stphone-root.sp-decor').count();
    await story([{ type: 'call.ring', origin: 'npc_initiative', actor: lin, call: 'video', content: { text: '看这个' }, basis: '想给你看' }], '雨停了，你把手机放在窗台上。');
    await p.waitForTimeout(600);
    R.card2 = await p.locator('#stphone-call').innerText().catch(() => '');
    await p.setViewportSize({ width: 360, height: 640 }); await p.waitForTimeout(200);
    const cb = await p.locator('#stphone-call').boundingBox();
    R.cardFits = !!cb && cb.x >= 0 && cb.x + cb.width <= 360;
    await p.screenshot({ path: out + 'c1-call-card-narrow.png' });
    await p.click('#stphone-call .sp-oc-no'); await p.waitForTimeout(800);
    R.card2Gone = await p.locator('#stphone-call').count() === 0;
    const st = await p.evaluate(() => window.mock.chatMetadata.stphone);
    R.log2 = st.events.filter(e => e.type === 'call.log').map(e => e.payload.result);
    R.stillCollapsed = await p.locator('#stphone-root.sp-decor').count();
    await p.close();
  }

  // ---------- 4. 收起时正文后更新：小图标转圈；更新好了弹“手机更新好了”；摆件锁屏上显示正在更新 ----------
  {
    const { p, lin, story } = await open('icon');
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(300);
    await story([{ ref: 'p1', type: 'moment.post', origin: 'extracted', actor: lin, content: { text: '球场的灯又坏了。' } }], '林澈在手机上发了条朋友圈：“球场的灯又坏了。”', async () => {
      R.busyTone = await p.locator('#stphone-launcher').getAttribute('data-tone');
      R.busyTitle = (await p.locator('#stphone-launcher').getAttribute('title')).split('\n')[0];
    });
    R.doneTone = await p.locator('#stphone-launcher').getAttribute('data-tone');
    R.doneBanner = await p.locator('#stphone-banner:not(.sp-hidden)').innerText().catch(() => '');
    // 没新东西时不弹
    await p.evaluate(() => document.getElementById('stphone-banner').classList.add('sp-hidden'));
    await story([], '你看了一眼手机，什么也没有。');
    R.emptyBanner = await p.locator('#stphone-banner:not(.sp-hidden)').count();
    await p.close();
  }
  {
    const { p, lin, story } = await open('decor');
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(300);
    await story([{ ref: 'p1', type: 'moment.post', origin: 'extracted', actor: lin, content: { text: '下雨了。' } }], '林澈在手机上发了条朋友圈：“下雨了。”', async () => {
      R.decorBusy = await p.locator('#stphone-root .sp-lock-busy').textContent().catch(() => '');
    });
    R.decorBusyAfter = await p.locator('#stphone-root .sp-lock-busy').count();
    await p.close();
  }

  // ---------- 5. 位置：不挡输入栏、不和别的浮动按钮叠、窗口变小留在屏幕里、横幅在顶栏下面 ----------
  {
    const { p, lin, story } = await open('icon');
    await p.evaluate(() => {
      const mk = (id, css) => { const d = document.createElement('div'); d.id = id; d.style.cssText = css; document.body.append(d); return d; };
      mk('top-bar', 'position:fixed;left:0;right:0;top:0;height:40px;background:#555;z-index:1');
      mk('send_form', 'position:fixed;left:0;right:0;bottom:0;height:70px;background:#444;z-index:1');
      // 别的插件的浮动按钮，正好放在小图标默认的位置上
      mk('other-fab', `position:fixed;left:${innerWidth - 66}px;top:${innerHeight - 166}px;width:50px;height:50px;border-radius:25px;background:#a3f;z-index:1`);
    });
    await p.keyboard.press('Alt+P'); await p.waitForTimeout(300);
    const rect = sel => p.locator(sel).boundingBox();
    const ov = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const l1 = await rect('#stphone-launcher');
    R.avoidFab = !ov(l1, await rect('#other-fab'));
    R.avoidForm = !ov(l1, await rect('#send_form'));
    // 拖到输入栏上：放下后自己让开，记下的位置还是你放的地方
    await p.mouse.move(l1.x + 20, l1.y + 20); await p.mouse.down(); await p.mouse.move(700, 860, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(200);
    const l2 = await rect('#stphone-launcher');
    R.dropOnForm = !ov(l2, await rect('#send_form'));
    R.savedPosY = await p.evaluate(() => window.SillyTavern.getContext().extensionSettings.stphone.launcherPos?.y);
    // 窗口变小（像手机横屏）：留在屏幕里，仍不挡输入栏
    await p.setViewportSize({ width: 740, height: 360 }); await p.waitForTimeout(300);
    const l3 = await rect('#stphone-launcher');
    R.smallInside = l3.x >= 0 && l3.y >= 0 && l3.x + l3.width <= 740 && l3.y + l3.height <= 360;
    R.smallAvoidForm = !ov(l3, await rect('#send_form'));
    await p.screenshot({ path: out + 'd1-launcher-small.png' });
    // 横幅在顶栏下面
    await p.setViewportSize({ width: 1400, height: 900 }); await p.waitForTimeout(200);
    await story([{ ref: 'u1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin, content: { text: '明天见', quote: true } }], '你拿起手机回了林澈一句。');
    const bn = await rect('#stphone-banner');
    R.bannerBelowTopBar = !!bn && bn.y >= 40;
    await p.close();
  }

  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  const want = {
    pend: R.pend === '1', banner: /待确认/.test(R.banner), openedChat: R.openedVisible && !R.locked && R.chatTitle === '林澈', lockPend: /待确认/.test(R.lockPend),
    card: /林澈/.test(R.card) && R.tone === 'ring' && R.plainBanner === 0, accept: R.cardGone && R.phase === 'connected' && R.first === '你到哪了？' && R.toneAfter === 'idle' && R.log1.join() === 'done',
    decline: /视频/.test(R.card2) && R.cardFits && R.card2Gone && R.log2.join() === 'declined' && R.stillCollapsed === 1,
    busy: R.busyTone === 'busy' && R.doneTone === 'idle' && /手机更新好了/.test(R.doneBanner) && R.emptyBanner === 0, decorBusy: /正在从正文更新/.test(R.decorBusy) && R.decorBusyAfter === 0,
    place: R.avoidFab && R.avoidForm && R.dropOnForm && R.smallInside && R.smallAvoidForm && R.bannerBelowTopBar, errs: !R.errs.length,
  };
  const bad = Object.entries(want).filter(([, v]) => !v).map(([k]) => k);
  console.log(bad.length ? `V53 FAIL: ${bad.join(', ')}` : 'V53 OK');
  await b.close();
})();
