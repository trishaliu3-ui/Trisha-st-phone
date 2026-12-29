/**
 * 5.2b 短上下文：认出“提示太长”的报错；删资料时先删不要紧的，要紧的几段一个字不动。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateTokens, isContextOverflow, shrinkPrompt } from '../src/core/prompt-fit.ts';
import { explainFailure } from '../src/core/api-route.ts';
import { humanSummary, type GenEntry } from '../src/core/genlog.ts';

test('认出各家“超过上下文长度”的说法；额度、频率、密钥的报错不算', () => {
  for (const t of [
    "This model's maximum context length is 8192 tokens. However, your messages resulted in 9500 tokens.",
    'context_length_exceeded',
    'prompt is too long: 210000 tokens > 200000 maximum',
    'The input token count (40000) exceeds the maximum number of tokens allowed (32768).',
    'Input is too long for requested model.',
    '请求的上下文长度超过模型上限',
    '输入过长，请缩短后重试',
    '提示太长，超过了模型能读的长度（上下文）',
  ]) assert.ok(isContextOverflow(t), t);
  for (const t of ['Rate limit reached for requests: 40000 tokens per minute', 'insufficient_quota', 'Incorrect API key provided', '', 'Bad Gateway']) assert.ok(!isContextOverflow(t), t);
});

test('其他 API 回“超过上下文”时说清楚，给出能做的', () => {
  const f = explainFailure({ stage: 'http', via: 'tavern', format: 'openai', status: 400, text: "This model's maximum context length is 8192 tokens." });
  assert.equal(f.kind, 'context');
  assert.match(f.message, /提示太长.*上下文.*换一个上下文更长的模型/);
  // 原来的分类不受影响
  assert.equal(explainFailure({ stage: 'http', via: 'tavern', format: 'openai', status: 429, text: 'Rate limit reached: tokens per minute' }).kind, 'quota');
  assert.equal(explainFailure({ stage: 'http', via: 'direct', format: 'openai', status: 400, text: 'bad request' }).kind, 'format');
});

test('粗算 token：中文一个字一个，英文大约 3.5 个字符一个', () => {
  assert.equal(estimateTokens('林澈到家了'), 5);
  assert.equal(estimateTokens('abcdefg'), 2);
});

const line = (s: string, n: number) => Array.from({ length: n }, (_, i) => `${s}${i + 1}：${'字'.repeat(20)}`).join('\n');

const PROMPT = [
  '下面是这一轮要处理的资料。',
  `【隐私】只能用自己知道的。`,
  `【当前剧情时间】\n第 3 天 21:30`,
  `【角色与世界设定摘录】\n${line('设定', 60)}`,
  `【长期记忆（来自其他插件，供判断人物现在的状态和关系）】\n${line('记忆', 60)}`,
  `【人物列表】\n- p1｜林澈｜同学`,
  `【私聊记录（最近）】\n${line('私聊', 40)}`,
  `【朋友圈（最近）】\n${line('动态', 40)}`,
  `【最近剧情】\n${line('剧情', 40)}`,
  `【本轮正文回复】\n${line('正文', 30)}`,
].join('\n\n');

test('删资料：先删长期记忆和设定，再删剧情和记录的老的那头；要紧的几段不动', () => {
  assert.deepEqual(shrinkPrompt(PROMPT, PROMPT.length + 10), { text: PROMPT, trimmed: [] });
  const target = Math.floor(PROMPT.length * 0.6);
  const r = shrinkPrompt(PROMPT, target);
  assert.ok(r.text.length <= target + 60, `${r.text.length} > ${target}`);
  assert.deepEqual(r.trimmed.slice(0, 2), ['长期记忆', '角色与世界设定摘录']);
  // 开头说明、隐私、剧情时间、人物列表、本轮正文一个字不少
  for (const keep of ['下面是这一轮要处理的资料。', '【隐私】只能用自己知道的。', '【当前剧情时间】\n第 3 天 21:30', '【人物列表】\n- p1｜林澈｜同学', `【本轮正文回复】\n${line('正文', 30)}`]) assert.ok(r.text.includes(keep), keep);
  // 设定留开头、记忆留开头；各段都还在、注明删过
  assert.match(r.text, /设定1：/);
  assert.match(r.text, /记忆1：/);
  assert.ok(!/记忆60：/.test(r.text));
  assert.match(r.text, /太长，后面删掉了一些/);
});

test('删到最狠时记录留最近的那头，每段至少留一点', () => {
  const r = shrinkPrompt(PROMPT, 500);
  assert.deepEqual(r.trimmed, ['长期记忆', '角色与世界设定摘录', '最近剧情', '朋友圈', '私聊记录']);
  assert.match(r.text, /剧情40：/);
  assert.ok(!/剧情1：/.test(r.text));
  assert.match(r.text, /动态40：/);
  assert.match(r.text, /私聊40：/);
  assert.match(r.text, /（太长，前面删掉了一些）\n私聊/);
  // 删不到 500 也不硬删要紧的
  assert.ok(r.text.includes(`【本轮正文回复】\n${line('正文', 30)}`));
});

test('生成记录：提示太长的报错说人话；删减重试过的记一句', () => {
  const base = { id: 1, feature: 'update', at: 0, ms: 0, system: '', user: '', raw: '' } as GenEntry;
  assert.match(humanSummary({ ...base, error: "maximum context length is 4096 tokens" }), /提示太长.*上下文/);
  assert.match(humanSummary({ ...base, raw: 'x', status: '完成', results: [], note: '提示太长，删减了 长期记忆 后重试' }), /不想回）。（提示太长，删减了 长期记忆 后重试）$/);
});
