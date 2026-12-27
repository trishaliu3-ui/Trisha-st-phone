// 5.0 其他 API：接口格式、经过酒馆转发、自定义请求头、出错说明
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiRoot,
  directModelsRequest,
  directRequest,
  explainFailure,
  formatOf,
  guessFormat,
  parseHeaders,
  readModels,
  readReply,
  setupProblem,
  tavernGenerateBody,
  tavernStatusBody,
  viaOf,
} from '../src/core/api-route.ts';

const req = { system: '你是林澈', user: '在吗' };

test('老配置：没写格式就是 OpenAI 兼容、没写走法就是浏览器直连', () => {
  assert.equal(formatOf({}), 'openai');
  assert.equal(formatOf({ format: 'claude' }), 'claude');
  assert.equal(viaOf({}), 'direct');
  assert.equal(viaOf({ via: 'tavern' }), 'tavern');
});

test('从官方地址猜格式', () => {
  assert.equal(guessFormat('https://api.anthropic.com/v1/messages'), 'claude');
  assert.equal(guessFormat('https://generativelanguage.googleapis.com/v1beta'), 'gemini');
  assert.equal(guessFormat('https://my-proxy.example.com/v1'), null);
  assert.equal(guessFormat(''), null);
});

test('地址整理：贴整条接口地址、带不带版本号都行', () => {
  assert.equal(apiRoot('openai', 'https://x.com/v1/chat/completions/'), 'https://x.com/v1');
  assert.equal(apiRoot('openai', 'https://x.com'), 'https://x.com/v1');
  assert.equal(apiRoot('openai', 'https://x.com/api/v3'), 'https://x.com/api/v3');
  assert.equal(apiRoot('openai', 'https://x.com/v1/models'), 'https://x.com/v1');
  assert.equal(apiRoot('claude', 'https://api.anthropic.com/v1/messages'), 'https://api.anthropic.com/v1');
  assert.equal(apiRoot('claude', 'https://proxy.example.com'), 'https://proxy.example.com/v1');
  assert.equal(apiRoot('claude', 'https://proxy.example.com/v1/chat/completions'), 'https://proxy.example.com/v1');
  assert.equal(apiRoot('openai', 'https://proxy.example.com/v1/messages'), 'https://proxy.example.com/v1');
  assert.equal(apiRoot('gemini', 'https://generativelanguage.googleapis.com/v1beta/'), 'https://generativelanguage.googleapis.com');
  assert.equal(apiRoot('gemini', 'https://g.example.com/v1beta/models/gemini-x:generateContent'), 'https://g.example.com');
});

test('自定义请求头：一行一个，写错的行挑出来', () => {
  const r = parseHeaders('X-Group: vip\n\n# 注释\nHTTP-Referer: https://a.b/c:1\n这行不对\n: 空名字');
  assert.deepEqual(r.headers, { 'X-Group': 'vip', 'HTTP-Referer': 'https://a.b/c:1' });
  assert.deepEqual(r.bad, ['这行不对', ': 空名字']);
  assert.deepEqual(parseHeaders(undefined), { headers: {}, bad: [] });
});

test('浏览器直连：三种格式各自的地址、密钥位置和请求体', () => {
  const o = directRequest({ url: 'https://x.com', key: 'k1', model: 'm', headers: 'X-A: 1' }, req);
  assert.equal(o.url, 'https://x.com/v1/chat/completions');
  assert.equal(o.init.headers.Authorization, 'Bearer k1');
  assert.equal(o.init.headers['X-A'], '1');
  assert.deepEqual(JSON.parse(o.init.body!).messages, [{ role: 'system', content: '你是林澈' }, { role: 'user', content: '在吗' }]);

  const c = directRequest({ url: 'https://api.anthropic.com/v1/messages', key: 'k2', model: 'claude-x', format: 'claude' }, req);
  assert.equal(c.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(c.init.headers['x-api-key'], 'k2');
  assert.equal(c.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(c.init.headers.Authorization, undefined);
  const cb = JSON.parse(c.init.body!);
  assert.equal(cb.system, '你是林澈');
  assert.deepEqual(cb.messages, [{ role: 'user', content: '在吗' }]);
  assert.ok(cb.max_tokens > 0);

  const g = directRequest({ url: 'https://generativelanguage.googleapis.com', key: 'k3', model: 'models/gemini-x', format: 'gemini' }, req);
  assert.equal(g.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent');
  assert.equal(g.init.headers['x-goog-api-key'], 'k3');
  assert.ok(!g.url.includes('k3'), '密钥不进地址');
  const gb = JSON.parse(g.init.body!);
  assert.equal(gb.systemInstruction.parts[0].text, '你是林澈');
  assert.equal(gb.contents[0].parts[0].text, '在吗');

  // 没填密钥就不带密钥那一行
  assert.equal(directRequest({ url: 'https://x.com', key: ' ', model: 'm' }, req).init.headers.Authorization, undefined);
  assert.equal(directModelsRequest({ url: 'https://x.com/v1', key: 'k', model: '' }).url, 'https://x.com/v1/models');
  assert.equal(directModelsRequest({ url: 'https://g.com', key: 'k', model: '', format: 'gemini' }).url, 'https://g.com/v1beta/models');
});

test('经过酒馆转发：OpenAI 兼容走“自定义”，总是自己写密钥（不借用主连接的）', () => {
  const b = tavernGenerateBody({ url: 'https://x.com/v1/', key: 'k1', model: 'm', headers: 'X-A: 1' }, req);
  assert.equal(b.chat_completion_source, 'custom');
  assert.equal(b.custom_url, 'https://x.com/v1');
  assert.equal(b.stream, false);
  assert.deepEqual(JSON.parse(b.custom_include_headers as string), { Authorization: 'Bearer k1', 'X-A': '1' });
  // 没填密钥：写空的 Authorization，盖掉酒馆自己保存的“自定义”密钥
  const nokey = tavernGenerateBody({ url: 'https://x.com', key: '', model: 'm' }, req);
  assert.deepEqual(JSON.parse(nokey.custom_include_headers as string), { Authorization: '' });
  // 自己在请求头里写了 Authorization 就用自己的
  const own = tavernGenerateBody({ url: 'https://x.com', key: 'k', model: 'm', headers: 'authorization: Token abc' }, req);
  assert.deepEqual(JSON.parse(own.custom_include_headers as string), { authorization: 'Token abc' });
  assert.deepEqual(tavernStatusBody({ url: 'https://x.com', key: 'k', model: '' }), { chat_completion_source: 'custom', custom_url: 'https://x.com/v1', custom_include_headers: JSON.stringify({ Authorization: 'Bearer k' }) });
});

test('经过酒馆转发：Claude 和 Gemini 用反代地址和密码', () => {
  const c = tavernGenerateBody({ url: 'https://p.com/v1/messages', key: 'k2', model: 'claude-x', format: 'claude' }, req);
  assert.equal(c.chat_completion_source, 'claude');
  assert.equal(c.reverse_proxy, 'https://p.com/v1');
  assert.equal(c.proxy_password, 'k2');
  assert.equal(c.use_sysprompt, true);
  assert.ok((c.max_tokens as number) > 0);
  assert.equal(c.additional_parameters, undefined);
  const g = tavernGenerateBody({ url: 'https://g.com/v1beta', key: 'k3', model: 'models/gemini-x', format: 'gemini', headers: 'X-B: 2' }, req);
  assert.equal(g.chat_completion_source, 'makersuite');
  assert.equal(g.reverse_proxy, 'https://g.com');
  assert.equal(g.model, 'gemini-x');
  assert.deepEqual(g.additional_parameters, { include_headers: JSON.stringify({ 'X-B': '2' }) });
  assert.equal(tavernStatusBody({ url: 'https://p.com', key: 'k', model: '', format: 'claude' }), null);
  assert.equal(tavernStatusBody({ url: 'https://g.com', key: 'k', model: '', format: 'gemini' })?.chat_completion_source, 'makersuite');
});

test('读回复：OpenAI、Claude、Gemini、酒馆包过的、报错', () => {
  assert.deepEqual(readReply({ choices: [{ message: { content: '收到' } }] }), { text: '收到' });
  assert.deepEqual(readReply({ choices: [{ message: { content: [{ type: 'text', text: '收' }, { type: 'text', text: '到' }] } }] }), { text: '收到' });
  assert.deepEqual(readReply({ type: 'message', content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: '收到' }] }), { text: '收到' });
  assert.deepEqual(readReply({ candidates: [{ content: { parts: [{ text: '想', thought: true }, { text: '收到' }] } }] }), { text: '收到' });
  assert.deepEqual(readReply({ error: true }), { error: 'error' });
  assert.deepEqual(readReply({ error: { message: 'Invalid API key' } }), { error: 'Invalid API key' });
  assert.deepEqual(readReply({ promptFeedback: { blockReason: 'SAFETY' } }), { error: 'blocked SAFETY' });
  assert.deepEqual(readReply(null), { error: '' });
  assert.deepEqual(readReply({ foo: 1 }), { error: '' });
});

test('读模型列表', () => {
  assert.deepEqual(readModels({ data: [{ id: 'b' }, { id: 'a' }, { id: 'a' }] }), ['a', 'b']);
  assert.deepEqual(readModels({ models: [{ name: 'models/gemini-x' }] }), ['gemini-x']);
  assert.deepEqual(readModels(['m1']), ['m1']);
  assert.deepEqual(readModels({ error: true, data: { data: [] } }), []);
});

test('出错说明：分清地址、密钥、模型名、浏览器直连被拦、酒馆后台', () => {
  const base = { format: 'openai' as const };
  assert.equal(explainFailure({ ...base, stage: 'network', via: 'direct', text: 'Failed to fetch' }).kind, 'cors');
  assert.match(explainFailure({ ...base, stage: 'network', via: 'direct' }).message, /经过酒馆转发/);
  assert.equal(explainFailure({ ...base, stage: 'network', via: 'tavern' }).kind, 'tavern');
  assert.equal(explainFailure({ ...base, stage: 'http', via: 'direct', status: 401 }).kind, 'key');
  assert.equal(explainFailure({ ...base, stage: 'reply', via: 'tavern', text: 'Incorrect API key provided' }).kind, 'key');
  assert.equal(explainFailure({ ...base, stage: 'reply', via: 'tavern', text: 'The model `gpt-x` does not exist' }).kind, 'model');
  assert.equal(explainFailure({ ...base, stage: 'reply', via: 'tavern', text: 'request to https://x failed, reason: getaddrinfo ENOTFOUND x' }).kind, 'url');
  assert.equal(explainFailure({ ...base, stage: 'http', via: 'direct', status: 429 }).kind, 'quota');
  assert.equal(explainFailure({ ...base, stage: 'http', via: 'direct', status: 404 }).kind, 'url');
  assert.equal(explainFailure({ ...base, stage: 'http', via: 'tavern', status: 500, text: 'error' }).kind, 'tavern');
  assert.equal(explainFailure({ ...base, stage: 'http', via: 'direct', status: 502 }).kind, 'server');
  assert.equal(explainFailure({ ...base, stage: 'reply', via: 'direct' }).kind, 'format');
  assert.equal(explainFailure({ ...base, stage: 'reply', via: 'tavern', text: 'blocked SAFETY' }).kind, 'blocked');
  assert.equal(explainFailure({ ...base, stage: 'http', via: 'tavern', status: 400, text: 'Credential headers are reserved for the core key picker. CUSTOM_AUTH' }).kind, 'tavern');
  // 报错原文带上，太长截断
  assert.ok(explainFailure({ ...base, stage: 'http', via: 'direct', status: 401, text: 'x'.repeat(500) }).message.length < 260);
});

test('发请求前的检查', () => {
  assert.equal(setupProblem({ url: '', key: '', model: '' }), '先填地址');
  assert.match(setupProblem({ url: 'x.com', key: '', model: 'm' })!, /http/);
  assert.equal(setupProblem({ url: 'https://x.com', key: '', model: '' }), '先选或填一个模型');
  assert.match(setupProblem({ url: 'https://x.com', key: '', model: 'm', format: 'claude' })!, /密钥/);
  assert.match(setupProblem({ url: 'https://x.com', key: '', model: 'm', headers: '坏行' })!, /请求头/);
  assert.equal(setupProblem({ url: 'https://x.com', key: '', model: 'm' }), null);
});
