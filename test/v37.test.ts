import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { timeline, toMinutes, userSetClock } from '../src/core/clock.ts';
import { GUARD_BUDGET, personGuard, setPersonLoreSource } from '../src/core/style.ts';
import { buildSquarePrompt } from '../src/core/square-prompt.ts';
import { buildShopPrompt } from '../src/core/shop-prompt.ts';
import { personStatus } from '../src/core/rhythm.ts';
import { humanReason, humanSummary, type GenEntry } from '../src/core/genlog.ts';
import { checkArchive, repairArchive } from '../src/core/check.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const src: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx = (): ApplyContext => ({ chat, source: src, limits: DEFAULT_LIMITS, now: 1 });

function setup() {
  const a = createArchive('v37');
  const lin = userCreatePerson(a, { name: '林澈', summary: 'x' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  return { a, lin };
}

test('人物资料有预算：放不下先截世界书原文；广场不带私聊记忆', () => {
  const { a, lin } = setup();
  setPersonLoreSource(() => '世界书里很长的介绍。'.repeat(60));
  a.memos = { [lin.id]: { text: '和小雨约了周六看电影。', upToSeq: 0, at: 1 } };
  lin.donts = ['不会撒娇'];
  const big = personGuard(a, chat, lin, { budget: GUARD_BUDGET.focus });
  const small = personGuard(a, chat, lin, { budget: GUARD_BUDGET.crowd });
  assert.ok(big.length <= GUARD_BUDGET.focus && small.length <= GUARD_BUDGET.crowd);
  assert.match(small, /不会撒娇/, '注意事项最重要，一定留着');
  assert.match(small, /约了周六/);
  assert.match(big, /世界书里很长的介绍/);
  assert.doesNotMatch(personGuard(a, chat, lin, { budget: 900, publicOnly: true }), /约了周六/);
  setPersonLoreSource(() => '');
});

test('广场私信、好物非送礼：规则更短', () => {
  const { a } = setup();
  const base = { charName: 'c', userName: '小雨', lore: '', recentStory: [] };
  const feed = buildSquarePrompt(a, chat, { ...base, mode: 'feed' }).system;
  const dm = buildSquarePrompt(a, chat, { ...base, mode: 'dm', account: 'x' }).system;
  assert.ok(dm.length < feed.length);
  assert.doesNotMatch(dm, /热搜：/);
  const home = buildShopPrompt(a, chat, { ...base, mode: 'home' } as never).system;
  const gift = buildShopPrompt(a, chat, { ...base, mode: 'gift' } as never).system;
  assert.doesNotMatch(home, /送礼推荐/);
  assert.match(gift, /送礼推荐/);
});

test('聊天顶上的状态', () => {
  const { a, lin } = setup();
  lin.online = { sleep: '23:30-07:30' };
  const t = toMinutes('2026-03-09', '02:00')!;
  assert.equal(personStatus(a, chat, lin.id, t, null), '在睡觉 · 07:30 醒');
  assert.equal(personStatus(a, chat, lin.id, t + 9 * 60, t + 9 * 60 - 3), '在线');
  assert.equal(personStatus(a, chat, lin.id, t + 9 * 60, null), '');
  assert.equal(personStatus(a, chat, lin.id, null, null), '');
});

test('生成记录说人话', () => {
  assert.match(humanReason('风格检查：有动作描写'), /小说旁白/);
  const e = { id: 1, feature: 'update', at: 0, ms: 0, system: '', user: '', raw: '', results: [{ type: 'dm.send', outcome: 'committed' }, { type: 'dm.send', outcome: 'rejected', reason: '林澈这会儿在睡觉（23:30-07:30）' }] } as GenEntry;
  assert.equal(humanSummary(e), '采用了 1 条私聊消息，拦下 1 条：林澈这会儿在睡觉，不会主动发东西');
  assert.match(humanSummary({ ...e, results: [] }), /决定什么都不发/);
  assert.match(humanSummary({ ...e, results: undefined, error: 'HTTP 429 Too Many Requests' }), /太频繁/);
});

test('时间线缓存：有新记录就重新算', () => {
  const { a, lin } = setup();
  userSetClock(a, ctx(), 'k', { minutes: toMinutes('2026-03-09', '10:00')! });
  const t1 = timeline(a, chat);
  assert.equal(timeline(a, chat), t1, '没变就用缓存');
  userSendDm(a, ctx(), 'd', lin.id, '在吗');
  const t2 = timeline(a, chat);
  assert.notEqual(t2, t1);
  assert.equal(t2.now.minutes, t1.now.minutes + 1);
});

test('检查存档：找出零碎坏记录并修好', () => {
  const { a, lin } = setup();
  a.memos = { ghost: { text: 'x', upToSeq: 0, at: 1 } };
  a.deletedEvents.push('ev_none');
  a.convs['dm_gone'] = { id: 'dm_gone', app: 'messages', kind: 'dm', personId: 'gone', readSeq: 0, clearedSeq: 0, hidden: false } as never;
  const items = checkArchive(a, chat);
  assert.equal(items.filter(i => i.level === 'fix').length, 3);
  assert.equal(repairArchive(a, chat), 3);
  assert.equal(checkArchive(a, chat)[0]!.text, '没发现要修的问题');
  assert.ok(a.contacts[lin.id], '正常的不动');
});
