// 0.71：兼容检查（任务 5.0c）。世界书里有 EJS 模板、酒馆宏、MVU 变量条目；正文里有思维链和一个陌生标签；
// 扩展注入里有酒馆自带总结、作者注释和一个不认识的键；装了酒馆助手。
// 打开 设置 → 数据与存储 → 兼容检查，看每项的状态；导出问题报告，看里面带着检查表。
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v71.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const fs = require('fs');
const out = process.argv[2] || './shots/';
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  await p.addInitScript(() => {
    window.TavernHelper = { getVariables: () => ({}) };
    let st;
    Object.defineProperty(window, 'SillyTavern', {
      configurable: true,
      get: () => st,
      set: v => {
        const g = v.getContext;
        v.getContext = () => {
          const c = g();
          const orig = c.loadWorldInfo.bind(c);
          c.loadWorldInfo = async name => {
            const d = await orig(name);
            if (d) {
              d.entries[0] = { comment: '林澈', key: ['林澈'], content: '<% if (getvar("x") > 1) { %>林澈对{{user}}很亲近。<% } else { %>林澈话少。<% } %>' };
              d.entries[8] = { comment: '[initvar]变量初始化', key: [], constant: true, content: '林澈:\n  好感度: 12' };
            }
            return d;
          };
          c.extensionPrompts = {
            '1_memory': { value: '[Summary: 两人刚认识]' },
            '2_floating_prompt': { value: '作者注释：今天下雨' },
            'qq_mystery_plugin': { value: '某个插件的注入' },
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
  await p.evaluate(() => {
    window.SillyTavern.getContext().extensionSettings.stphone.guideDone = true;
    window.mock.chat[2].mes = '<thinking>计划一下</thinking>林澈收起伞。<scenenote>教室 · 傍晚</scenenote>';
  });
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.waitForTimeout(600);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const R = {};
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(400);
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(300);
  await p.click(L('.sp-set-cat[data-cat="data"]')); await p.waitForTimeout(300);
  R.entryNote = (await p.locator(L('.sp-compat-entry small')).textContent())?.trim();
  await p.click(L('.sp-compat-entry')); await p.waitForTimeout(400);
  const rows = await p.$$eval(`${M} .sp-compat-row`, els => els.map(e => [e.querySelector('.sp-set-label')?.childNodes[0]?.textContent?.trim(), e.querySelector('.sp-compat-tag')?.textContent?.trim()]));
  R.rows = rows;
  const get = label => rows.find(r => r[0] && r[0].startsWith(label))?.[1];
  R.helper = get('酒馆助手') === '已适配';
  R.summary = get('酒馆自带总结') === '已适配';
  R.ejs = get('EJS') === '部分适配';
  R.mvuLore = get('MVU 变量写在世界书') === '已适配';
  R.thinking = get('思维链') === '已适配';
  R.unknownTag = get('<scenenote>') === '没认出';
  R.unknownKey = get('「qq_mystery_plugin」') === '没认出';
  R.authorNote = get('作者注释') === '已适配';
  R.sum = (await p.locator(L('.sp-compat-sum b')).textContent())?.trim();
  await p.locator('#stphone-root').screenshot({ path: out + 'v71-compat.png' });
  // 重新检查：结果一样
  await p.click(L('.sp-set-link:has-text("重新检查")')); await p.waitForTimeout(800);
  R.recheck = (await p.$$(`${M} .sp-compat-row`)).length === rows.length;
  // 页面不超出
  R.overflow = await p.evaluate(sel => { const v = document.querySelector(sel); return v ? v.scrollWidth > v.clientWidth + 1 : null; }, M);
  // 导出问题报告：带着检查表
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click(L('.sp-set-link:has-text("导出问题报告")'))]);
  const file = out + 'v71-report.json';
  await dl.saveAs(file);
  const rep = JSON.parse(fs.readFileSync(file, 'utf8'));
  R.report = !!rep.兼容检查 && rep.兼容检查.明细.some(x => x.startsWith('没认出｜预设｜<scenenote>'));
  // 窄屏手机竖着看一眼
  await p.setViewportSize({ width: 375, height: 740 }); await p.waitForTimeout(400);
  R.overflowNarrow = await p.evaluate(sel => { const v = document.querySelector(sel); return v ? v.scrollWidth > v.clientWidth + 1 : null; }, M);
  await p.locator('#stphone-root').screenshot({ path: out + 'v71-compat-narrow.png' });
  R.errs = errs;
  const ok = R.helper && R.summary && R.ejs && R.mvuLore && R.thinking && R.unknownTag && R.unknownKey && R.authorNote && R.recheck && R.report && !R.overflow && !R.overflowNarrow && !errs.length;
  console.log(JSON.stringify(R, null, 1));
  console.log(ok ? 'ALL OK' : 'SOMETHING FAILED');
  await b.close();
})();
