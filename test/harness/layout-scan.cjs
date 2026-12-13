// 扫描各 App：找出被挤成竖排的文字（宽度不到两个字、却有三行以上）
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: process.argv[3] === 'm' ? { width: 390, height: 844 } : { width: 1400, height: 900 } });
  p.on('dialog', d => d.accept());
  await serve(p);
  await p.goto('http://127.0.0.1:8765/test/harness/index.html'); if (process.argv[3]==='m') 0;
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint'); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const scan = async label => {
    const bad = await p.evaluate(sel => {
      const out = [];
      const root = document.querySelector('#stphone-root .sp-pane[data-slot="main"]');
      if (!root) return out;
      const all = root.querySelectorAll('*');
      for (const el of all) {
        const t = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('');
        if (t.length < 3) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || r.bottom < 0) continue;
        const cs = getComputedStyle(el);
        const fs = parseFloat(cs.fontSize);
        const lh = parseFloat(cs.lineHeight) || fs * 1.3;
        if (r.width < fs * 2.6 && r.height > lh * 2.4) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} 「${t.slice(0, 12)}」 ${Math.round(r.width)}x${Math.round(r.height)}`);
        // 被截断的单行文字
      }
      return out.slice(0, 30);
    }, M);
    if (bad.length) console.log(`[${label}]\n  ` + bad.join('\n  '));
  };
  const apps = ['settings', 'messages', 'square', 'shop', 'calendar', 'weather', 'wallet', 'reader', 'photos', 'favorites', 'notes', 'search', 'mail', 'games', 'phone', 'music', 'dating'];
  for (const fold of ['合上', '展开']) {
    for (const a of apps) {
      await p.click('#stphone-root .sp-pane[data-slot="main"] .sp-homebar').catch(() => p.click('#stphone-root .sp-rail-home').catch(() => {}));
      await p.waitForTimeout(150);
      const ok = await p.locator(`${M} [data-app="${a}"]`).first().click({ timeout: 1500 }).then(() => true, () => false);
      if (!ok) { console.log('miss', a); continue; }
      await p.waitForTimeout(350);
      await scan(`${fold} ${a}`);
      // 设置往下滚，扫完整页
      if (a === 'settings') {
        for (let y = 600; y < 8000; y += 600) {
          await p.evaluate(([sel, y]) => { const b = document.querySelector(sel + ' .sp-settings') || document.querySelector(sel + ' .sp-app-body'); if (b) b.scrollTop = y; }, [M, y]);
          await p.waitForTimeout(80);
          await scan(`${fold} settings@${y}`);
        }
      }
    }
    if (fold === '合上') {
      await p.hover('#stphone-root .sp-case');
      await p.click('#stphone-root .sp-controls button[aria-label="展开"]'); await p.waitForTimeout(900);
    }
  }
  await b.close();
})();
