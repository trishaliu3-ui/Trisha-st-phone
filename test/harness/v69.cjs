// 0.69：其他 API（任务 5.0）——接口格式（OpenAI 兼容 / Claude / Gemini）、怎么连（经过酒馆转发 / 浏览器直连）、自定义请求头；
// 测试连接说清楚是地址、密钥、模型名，还是浏览器直连被拦
// 用法：NODE_PATH=/opt/npm-tools/node_modules node test/harness/v69.cjs <截图目录>/
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');
const out = process.argv[2] || './shots/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 420, height: 860 } });
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
  p.on('dialog', d => d.accept());
  await serve(p);
  // 酒馆后台的转发接口：记下请求体，按情况回答
  const sent = [];
  let tavernMode = 'ok';
  await p.route('http://127.0.0.1:8765/api/backends/chat-completions/**', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    sent.push({ url: route.request().url(), body });
    if (route.request().url().endsWith('/status')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ id: 'mini-b' }, { id: 'mini-a' }] }) });
    if (tavernMode === 'badkey') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Unauthorized' } }) });
    if (tavernMode === 'claude500') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: true }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: '收到' } }] }) });
  });
  // 浏览器直连的地址：模拟跨域被拦（请求直接失败）
  await p.route('https://blocked.example.com/**', route => route.abort('failed'));
  const direct = [];
  await p.route('https://open.example.com/**', route => {
    direct.push({ url: route.request().url(), headers: route.request().headers() });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ choices: [{ message: { content: '直连收到' } }] }) });
  });

  await p.goto('http://127.0.0.1:8765/test/harness/index.html');
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(300);
  const M = '#stphone-root .sp-pane[data-slot="main"] .sp-view:not(.sp-behind)';
  const L = s => `${M} ${s}`;
  const shot = n => p.locator('#stphone-root').screenshot({ path: out + n + '.png' });
  const R = {};
  await p.evaluate(() => window.SillyTavern.getContext().eventSource.emit('chat_id_changed'));
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.guideDone = true; });
  await p.keyboard.press('Alt+P'); await p.waitForTimeout(200);
  await p.click('#stphone-root .sp-lock-hint', { force: true }); await p.waitForTimeout(300);
  await p.click(L('.sp-dock [data-app="settings"]')); await p.waitForTimeout(300);
  await p.click(M + ' >> text=模型与用量'); await p.waitForTimeout(300);
  await p.click(M + ' >> text=＋ 新建 API 配置'); await p.waitForTimeout(300);
  const sels = p.locator(L('.sp-api-edit > label.sp-label > select'));
  R.selCount = await sels.count();
  R.defaults = { format: await sels.nth(0).inputValue(), via: await sels.nth(1).inputValue() };
  const inputs = p.locator(L('.sp-api-edit input.sp-field'));
  // 贴 Claude 官方地址：格式自动变成 Claude
  await inputs.nth(1).fill('https://api.anthropic.com/v1/messages');
  R.guessed = await sels.nth(0).inputValue();
  // 改回 OpenAI 兼容（手动选过以后不再猜）
  await sels.nth(0).selectOption('openai');
  await inputs.nth(1).fill('https://proxy.example.com/v1/chat/completions');
  await inputs.nth(1).fill('https://generativelanguage.googleapis.com');
  R.afterPick = await sels.nth(0).inputValue();
  await inputs.nth(1).fill('https://proxy.example.com/v1/chat/completions');
  await inputs.nth(2).fill('sk-test');
  await p.click(L('.sp-api-more > summary'));
  await p.fill(L('.sp-api-headers'), 'X-Group: vip');
  // 获取模型列表（经过酒馆）
  await p.click(L('button:has-text("获取模型列表")')); await p.waitForTimeout(300);
  R.models = await p.locator(L('.sp-api-models select option')).allTextContents();
  await p.locator(L('.sp-api-models select')).selectOption('mini-a');
  // 测试连接（经过酒馆）
  await p.click(L('button:has-text("测试连接")')); await p.waitForTimeout(400);
  R.okStatus = await p.textContent(L('.sp-api-status'));
  const gen = sent.find(x => x.url.endsWith('/generate'));
  R.genBody = gen && { src: gen.body.chat_completion_source, url: gen.body.custom_url, headers: JSON.parse(gen.body.custom_include_headers), model: gen.body.model };
  await shot('v69-1-edit');
  // 密钥不对
  tavernMode = 'badkey';
  await p.click(L('button:has-text("测试连接")')); await p.waitForTimeout(400);
  R.badKey = await p.textContent(L('.sp-api-status'));
  // Claude 经过酒馆，酒馆不说原因
  tavernMode = 'claude500';
  await sels.nth(0).selectOption('claude');
  await p.click(L('button:has-text("测试连接")')); await p.waitForTimeout(400);
  R.claude500 = await p.textContent(L('.sp-api-status'));
  const cl = sent.filter(x => x.url.endsWith('/generate')).pop();
  R.claudeBody = { src: cl.body.chat_completion_source, proxy: cl.body.reverse_proxy, pw: cl.body.proxy_password };
  tavernMode = 'ok';
  await sels.nth(0).selectOption('openai');
  // 浏览器直连被拦
  await sels.nth(1).selectOption('direct');
  await inputs.nth(1).fill('https://blocked.example.com/v1');
  await p.click(L('button:has-text("测试连接")')); await p.waitForTimeout(400);
  R.cors = await p.textContent(L('.sp-api-status'));
  await shot('v69-2-cors');
  // 浏览器直连能连上的：自定义请求头带上了
  await inputs.nth(1).fill('https://open.example.com/v1');
  await p.click(L('button:has-text("测试连接")')); await p.waitForTimeout(400);
  R.directOk = await p.textContent(L('.sp-api-status'));
  R.directHeaders = direct[0] && { auth: direct[0].headers.authorization, group: direct[0].headers['x-group'] };
  // 保存、回到列表，列表上写着格式和走法
  await p.click(L('.sp-btn-primary:has-text("保存")')); await p.waitForTimeout(300);
  R.saved = await p.evaluate(() => { const a = window.SillyTavern.getContext().extensionSettings.stphone.api.profiles[0]; return { format: a.format, via: a.via, headers: a.headers, model: a.model }; });
  await p.click(L('.sp-nav > button:first-child')); await p.waitForTimeout(300);
  R.listRow = (await p.textContent(L('.sp-set-link small'))).trim();
  await shot('v69-3-list');
  // 老配置（没写格式和走法）：编辑页显示 OpenAI 兼容 + 浏览器直连
  await p.evaluate(() => { const s = window.SillyTavern.getContext().extensionSettings.stphone; s.api.profiles.push({ id: 'p_old', name: '老的', url: 'https://open.example.com/v1', key: 'k', model: 'm', models: [] }); });
  await p.click(L('.sp-nav > button:first-child')); await p.waitForTimeout(300);
  await p.click(M + ' >> text=模型与用量'); await p.waitForTimeout(300);
  await p.click(L('.sp-set-link >> text=老的')); await p.waitForTimeout(300);
  R.oldDefaults = { format: await sels.nth(0).inputValue(), via: await sels.nth(1).inputValue() };
  // 横屏 / 窄屏不溢出
  R.overflow = await p.evaluate(sel => { const el = document.querySelector(sel + ' .sp-api-edit'); return el ? el.scrollWidth > el.clientWidth + 1 : null; }, M);

  console.log(JSON.stringify(R, null, 1));
  const fails = [];
  const want = (c, m) => { if (!c) fails.push(m); };
  want(R.selCount === 2, '编辑页有接口格式和怎么连两个选项');
  want(R.defaults.format === 'openai' && R.defaults.via === 'tavern', '新建默认 OpenAI 兼容 + 经过酒馆转发');
  want(R.guessed === 'claude', '贴 Claude 官方地址自动选 Claude');
  want(R.afterPick === 'openai', '手动选过格式后不再自动猜');
  want(R.models.some(x => x === 'mini-a') && R.models.some(x => x === 'mini-b'), '经过酒馆拿到模型列表');
  want(/连接成功（经过酒馆转发）/.test(R.okStatus), '经过酒馆测试连接成功');
  want(R.genBody && R.genBody.src === 'custom' && R.genBody.url === 'https://proxy.example.com/v1' && R.genBody.headers.Authorization === 'Bearer sk-test' && R.genBody.headers['X-Group'] === 'vip' && R.genBody.model === 'mini-a', '转发请求体对');
  want(/密钥/.test(R.badKey), '密钥不对说清楚');
  want(/酒馆后台的窗口/.test(R.claude500), 'Claude 经过酒馆出错时提示看酒馆后台');
  want(R.claudeBody.src === 'claude' && R.claudeBody.proxy === 'https://proxy.example.com/v1' && R.claudeBody.pw === 'sk-test', 'Claude 转发用反代地址和密码');
  want(/浏览器直连被拦/.test(R.cors) && /经过酒馆转发/.test(R.cors), '直连被拦说清楚、建议改酒馆转发');
  want(/连接成功（浏览器直连）：直连收到/.test(R.directOk), '直连成功');
  want(R.directHeaders && R.directHeaders.auth === 'Bearer sk-test' && R.directHeaders.group === 'vip', '直连带上密钥和自定义请求头');
  want(R.saved.format === 'openai' && R.saved.via === 'direct' && R.saved.headers === 'X-Group: vip' && R.saved.model === 'mini-a', '保存了格式、走法、请求头');
  want(/OpenAI 兼容/.test(R.listRow) && /直连/.test(R.listRow), '列表上写着格式和走法');
  want(R.oldDefaults.format === 'openai' && R.oldDefaults.via === 'direct', '老配置显示 OpenAI 兼容 + 浏览器直连');
  want(R.overflow === false, '编辑页不溢出');
  want(!errs.length, '没有页面错误：' + errs.join(' | '));
  console.log(fails.length ? 'FAIL\n- ' + fails.join('\n- ') : 'ALL OK');
  await b.close();
  process.exit(fails.length ? 1 : 0);
})();
