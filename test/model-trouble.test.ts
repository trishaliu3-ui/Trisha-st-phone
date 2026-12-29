/**
 * 5.2 模型方面：弱模型的格式小毛病能收；空白、断掉、没按格式、太多条时不坏，并说清楚出了什么事。
 * 人名都是自己编的（林澈）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson } from '../src/core/apply.ts';
import { Coordinator, type Generator } from '../src/core/coordinator.ts';
import { parseUpdate } from '../src/core/protocol.ts';
import { diagnoseReply, repairFor, troubleMessage, troubleText } from '../src/core/model-trouble.ts';
import { Store } from '../src/core/store.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };

function setup() {
  const a = createArchive('t52');
  const lin = userCreatePerson(a, { name: '林澈', summary: 'x' }) as Person;
  userAddContact(a, { chat, source: op, limits: DEFAULT_LIMITS, now: 1 }, 'c1', lin.id);
  return { a, lin };
}

const MSG = (to: string) => `{"ref":"m1","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"${to}","to":"user","content":{"text":"到家了"}}`;

test('弱模型的格式小毛病：版本号写成字符串、漏写版本号、块里直接是数组、忘了写标签，都能收', () => {
  assert.equal(parseUpdate('<stphone_update>{"v":"1","proposals":[]}</stphone_update>').ok, true);
  assert.equal(parseUpdate('<stphone_update>{"proposals":[{"type":"dm.send"}]}</stphone_update>').ok, true);
  const arr = parseUpdate('<stphone_update>[{"type":"dm.send"},{"type":"moment.like"}]</stphone_update>');
  assert.ok(arr.ok && arr.data.proposals.length === 2);
  // 没有标签：代码块里的 JSON、裸 JSON、前后夹着说明
  const fenced = parseUpdate('好的，下面是更新：\n```json\n{"v":1,"proposals":[{"type":"dm.send"}]}\n```');
  assert.ok(fenced.ok && fenced.data.proposals.length === 1);
  const bare = parseUpdate('{"v":1,"proposals":[]}\n以上。');
  assert.equal(bare.ok, true);
  // 写了别的版本号不收（以后格式变了要靠它）
  assert.equal(parseUpdate('<stphone_update>{"v":2,"proposals":[]}</stphone_update>').ok, false);
  // 没有 proposals 的 JSON、纯正文都不算
  assert.equal(parseUpdate('{"msgs":["你好"]}').ok, false);
  assert.equal(parseUpdate('林澈推开门，看了一眼手机。').ok, false);
});

test('分清是哪种毛病', () => {
  const why = (raw: string) => {
    const r = parseUpdate(raw);
    assert.equal(r.ok, false, raw);
    return diagnoseReply(raw, r.ok ? '' : r.error);
  };
  assert.equal(why(''), 'empty');
  assert.equal(why('   \n '), 'empty');
  assert.equal(why('<stphone_update>{"v":1,"proposals":[{"type":"dm.send","content":{"text":"写到一'), 'truncated');
  assert.equal(why('```json\n{"v":1,"proposals":[{"type":"dm.send","content":{"text":"写到'), 'truncated');
  assert.equal(why('林澈推开门，看了一眼手机。'), 'no_block');
  assert.equal(why('<stphone_update>{v:1, proposals: [}</stphone_update>'), 'bad_json');
  assert.equal(why('<stphone_update>{"v":1,"proposals":{"a":1}}</stphone_update>'), 'bad_shape');
  const many = `<stphone_update>{"v":1,"proposals":[${Array.from({ length: 61 }, () => '{"type":"pat"}').join(',')}]}</stphone_update>`;
  assert.equal(why(many), 'too_many');
});

test('修复请求对症说一句；给人看的话写清楚手机上怎么样了、下一步怎么试', () => {
  assert.match(repairFor('truncated', 'x'), /断了.*不超过 8 条.*<\/stphone_update>/);
  assert.match(repairFor('empty', 'x'), /空的/);
  assert.match(repairFor('no_block', 'x'), /没有 <stphone_update> 块/);
  assert.match(repairFor('bad_json', 'JSON 解析失败：坏了'), /JSON 解析失败：坏了/);
  for (const k of ['empty', 'truncated', 'no_block', 'bad_json', 'bad_shape', 'too_many'] as const) {
    const t = troubleText(k);
    assert.match(t, /这次没有更新/, k);
    assert.match(t, /试|换/, k);
    assert.ok(!/已经自动重试/.test(t));
    assert.match(troubleText(k, { retried: true }), /已经自动重试过一次/);
  }
  assert.match(troubleText('truncated'), /回复长度/);
  // 原始报错附在括号里给排查用；空白没有可附的
  assert.match(troubleMessage('bad_json', 'JSON 解析失败：Unexpected token'), /（JSON 解析失败：Unexpected token）$/);
  assert.ok(!/（/.test(troubleMessage('empty', '没有找到 <stphone_update> 块').replace(/（可能.*?）/, '')));
});

test('协调器：写到一半断了，修复请求让模型少写几条；重来成功就照常收下', async () => {
  const { a, lin } = setup();
  const store = new Store('chat-1', a, { save: async () => {} });
  const asks: string[] = [];
  const replies = [`<stphone_update>{"v":1,"proposals":[${MSG(lin.id)},{"ref":"m2","type":"dm.send","content":{"text":"明天`, `<stphone_update>{"v":1,"proposals":[${MSG(lin.id)}]}</stphone_update>`];
  const gen: Generator = { async generate(req) { asks.push(req.user); return replies.shift() ?? ''; } };
  const co = new Coordinator(store, gen, () => chat, { refreshCooldownMs: 0 });
  const r = await co.submit({ input: { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [], scopePersonId: lin.id }, source: { kind: 'refresh', requestId: 'q', anchor: { mid: 'm0' } } });
  assert.equal(asks.length, 2);
  assert.match(asks[1]!, /写到一半断了/);
  assert.equal(r.status, 'done');
});

test('协调器：一直是空白，最后说清楚出了什么事，手机不动', async () => {
  const { a, lin } = setup();
  const store = new Store('chat-1', a, { save: async () => {} });
  const before = a.events.length;
  let calls = 0;
  const gen: Generator = { async generate() { calls++; return ''; } };
  const co = new Coordinator(store, gen, () => chat, { refreshCooldownMs: 0 });
  const r = await co.submit({ input: { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [], scopePersonId: lin.id }, source: { kind: 'refresh', requestId: 'q', anchor: { mid: 'm0' } } });
  assert.equal(calls, 2);
  assert.equal(r.status, 'failed');
  if (r.status === 'failed') {
    assert.match(r.error, /空白/);
    assert.match(r.error, /已经自动重试过一次/);
  }
  assert.equal((store.state as typeof a).events.length, before);
});

test('协调器：没按格式写（一直在写正文），说清楚并指到能改的地方', async () => {
  const { a, lin } = setup();
  const store = new Store('chat-1', a, { save: async () => {} });
  const gen: Generator = { async generate() { return '林澈推开门，看了一眼手机，没有回。'; } };
  const co = new Coordinator(store, gen, () => chat, { refreshCooldownMs: 0 });
  const r = await co.submit({ input: { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [], scopePersonId: lin.id }, source: { kind: 'refresh', requestId: 'q', anchor: { mid: 'm0' } } });
  assert.equal(r.status, 'failed');
  if (r.status === 'failed') assert.match(r.error, /没有按小手机要的格式.*模型与用量/);
});
