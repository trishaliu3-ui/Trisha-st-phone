// 0.25：音乐（上传、歌词同步、分享歌词、一起听）、约会（匿名资料、刷卡、配对、聊天）（开发用）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const fs = require('fs');
const path = require('path');
const out = process.argv[2] || './shots/';
function wav(sec, rate = 8000) {
  const n = sec * rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const beat = i % (rate / 2) < 400; buf.writeInt16LE(Math.round((beat ? 0.7 : 0.05) * Math.sin(i / 3) * 32767), 44 + i * 2); }
  return buf;
}
(async () => {
  const dir = fs.mkdtempSync('/tmp/claude-0/s/406549402649/scratchpad/mu-');
  fs.chmodSync(dir, 0o755);
  fs.writeFileSync(path.join(dir, 'Tester - Sunny Practice.wav'), wav(12));
  fs.writeFileSync(path.join(dir, 'Tester - Sunny Practice.lrc'), '[ti:晴天练习]\n[00:00.50]第一句歌词\n[00:02.00]第二句歌词\n[00:04.00]第三句歌词\n[00:06.00]第四句歌词\n[00:08.00]最后一句');
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  const R = {};
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  
  p.on('console', m => m.type() === 'error' && !/music\.163|spotify/.test(m.text()) && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => { window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true; });
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const queue = t => p.evaluate(x => window.genQueue.push(x), t);
  const state = () => p.evaluate(() => window.mock.chatMetadata.stphone);
  const homeBtn = async () => { await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar'); await p.waitForTimeout(200); };
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  await p.click(L('[data-app="messages"]'));
  await p.click(L('.sp-tab:nth-child(2)'));
  await p.click(L('.sp-cell >> text=从角色卡和世界书导入'));
  await queue(JSON.stringify([{ name: '林澈', summary: '同桌，好胜，爱听摇滚', speechStyle: '短句' }]));
  await p.click(L('.sp-btn-primary >> text=开始读取')); await p.waitForTimeout(600);
  await p.click(L('.sp-btn-primary >> text=添加所选')); await p.waitForTimeout(300);
  await homeBtn();
  R.dock = await p.evaluate(sel => [...document.querySelectorAll(sel + ' .sp-app')].map(x => x.dataset.app), M);

  // ---------- 音乐 ----------
  await p.click(L('[data-app="music"]')); await p.waitForTimeout(300);
  await shot('mu0-empty');
  await p.click(L('button[aria-label="添加音乐"]')); await p.waitForTimeout(200);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#stphone-root .sp-pop button:has-text("上传音频")')]);
  console.log('CHOOSER multiple', chooser.isMultiple());
  await chooser.setFiles([path.join(dir, 'Tester - Sunny Practice.wav'), path.join(dir, 'Tester - Sunny Practice.lrc')]);
  await p.waitForTimeout(1800);
  console.log('IDB', await p.evaluate(() => new Promise(r => { const q = indexedDB.open('stphone-music', 1); q.onsuccess = () => { const t = q.result.transaction('meta').objectStore('meta').getAll(); t.onsuccess = () => r(JSON.stringify(t.result).slice(0, 300)); }; q.onerror = () => r('err'); })));
  console.log('TOAST', await p.locator('#stphone-root .sp-toast').innerText(), errs);
  await shot('mu1-list');
  await p.click(L('.sp-mu-row >> nth=0')); await p.waitForTimeout(3200);
  R.track = await p.evaluate(sel => ({ title: document.querySelector(sel + ' .sp-mu-title b')?.textContent, feel: document.querySelector(sel + ' .sp-mu-title small')?.textContent, on: document.querySelector(sel + ' .sp-mu-line.sp-on')?.textContent }), M);
  await shot('mu2-player');
  // 选两句歌词分享给林澈
  await p.click(L('.sp-mu-acts button:has-text("选歌词分享")'));
  await p.click(L('.sp-mu-line >> nth=1')); await p.click(L('.sp-mu-line >> nth=2'));
  await shot('mu3-pick');
  await queue('<stphone_update>{"v":1,"proposals":[]}</stphone_update>');
  await p.click(L('.sp-mu-acts .sp-btn-primary'));
  await p.waitForTimeout(300);
  await p.click(L('.sp-row >> text=林澈')); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-sheet .sp-btn-primary >> visible=true'); await p.waitForTimeout(500);
  let st = await state();
  R.musicShare = st.events.filter(e => e.type === 'dm.send' && e.payload.share?.source === 'music').map(e => e.payload.share.desc);
  // 一起听
  await queue('<stphone_update>{"v":1,"proposals":[]}</stphone_update>');
  await p.click(L('.sp-mu-acts button:has-text("一起听")')); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-action-item >> text=林澈'); await p.waitForTimeout(600);
  st = await state();
  R.together = st.events.filter(e => e.type === 'dm.send' && e.payload.share?.title?.startsWith('一起听')).length;
  await shot('mu4-together');
  await p.waitForTimeout(8000); // 等对方的回复请求用掉队列
  await p.evaluate(() => (window.genQueue.length = 0));
  await homeBtn();
  await shot('mu5-home-widget');

  // ---------- 约会 ----------
  await p.click(L('[data-app="dating"]')); await p.waitForTimeout(300);
  await shot('dt0-setup');
  await p.fill(L('.sp-dt-setup input[placeholder^="网名"]'), '雨天');
  await p.fill(L('.sp-dt-setup input[type="number"]'), '16');
  await p.click(L('.sp-dt-setup .sp-btn-primary')); await p.waitForTimeout(200);
  R.minorToast = await p.locator('#stphone-root .sp-toast').innerText();
  await p.fill(L('.sp-dt-setup input[type="number"]'), '22');
  await p.fill(L('.sp-dt-setup textarea'), '下雨天在家看电影');
  await p.fill(L('.sp-dt-setup input[placeholder^="标签"]'), '电影、猫、夜跑');
  await p.click(L('.sp-dt-setup .sp-btn-primary')); await p.waitForTimeout(400);
  await queue(JSON.stringify({ profiles: [
    { nick: '晚风不晚', gender: 'male', age: 25, dist: 2.4, bio: '上班族，周末爬山。不聊星座。', tags: ['爬山', '咖啡'], prompts: [{ q: '最受不了的事', a: '电影院里打电话的人' }], look: '山顶上逆光的侧影，戴着鸭舌帽', voice: '回得慢，句子短', interest: 0.95, likedMe: true },
    { nick: '番茄炒蛋', gender: 'female', age: 23, dist: 5, bio: '研究生在读，论文写不完', tags: ['猫', '烘焙'], prompts: [{ q: '一个没什么用的技能', a: '能分辨二十种猫叫' }], look: '抱着一只橘猫', voice: '爱发语气词', interest: 0.1 },
  ] }));
  await p.click(L('.sp-dt-empty .sp-btn-primary')); await p.waitForTimeout(1500);
  await shot('dt1-card');
  // 拖动右滑
  const card = await p.locator(L('.sp-dt-card.sp-top .sp-dt-photo')).boundingBox();
  await p.mouse.move(card.x + card.width / 2, card.y + card.height / 2); await p.mouse.down();
  for (let i = 1; i <= 10; i++) { await p.mouse.move(card.x + card.width / 2 + i * 18, card.y + card.height / 2 + i * 2); await p.waitForTimeout(16); }
  await shot('dt2-drag');
  await p.mouse.up(); await p.waitForTimeout(900);
  R.matchPop = await p.locator('#stphone-root .sp-dt-match').count();
  await shot('dt3-match');
  await queue(JSON.stringify({ msgs: ['你好', '下雨天看什么电影'], unmatch: false }));
  await p.click('#stphone-root .sp-dt-match .sp-btn-primary'); await p.waitForTimeout(300);
  await p.fill(L('.sp-dt-input'), '你好呀，看到你也喜欢下雨天');
  await p.press(L('.sp-dt-input'), 'Enter');
  await p.waitForTimeout(9000);
  st = await state();
  R.dtMsgs = st.dating.matches[0].msgs.map(m => `${m.who}:${m.text}`);
  const pr = await p.evaluate(() => window.prompts.at(-1));
  R.dtPromptAnon = !pr.includes('小雨') && pr.includes('网名：雨天');
  await shot('dt4-chat');
  // 隐私：私聊更新的提示里不会出现约会和听歌
  R.errs = errs;
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})();
