import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, userRevokeEvents, pushEvent, type ApplyContext } from '../src/core/apply.ts';
import { asleepFor, cleanOnline, maxLen, maxPerReply, onlineText } from '../src/core/online.ts';
import { replyPlan } from '../src/core/rhythm.ts';
import { looseJson } from '../src/core/jsonfix.ts';
import { parseUpdate } from '../src/core/protocol.ts';
import { memoBacklog, memoEvents, memoPrompt } from '../src/core/memo.ts';
import { applyCompact, compactPlan, KEEP_PER_CONV } from '../src/core/compact.ts';
import { convMessages } from '../src/core/views.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const src: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx = (): ApplyContext => ({ chat, source: src, limits: DEFAULT_LIMITS, now: 1 });

function setup() {
  const a = createArchive('v33');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同班同学' }) as Person;
  const su = userCreatePerson(a, { name: '苏念', summary: '邻居' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userAddContact(a, ctx(), 'c2', su.id);
  return { a, lin, su };
}

test('手机上的样子：中文标签也认，推测项只留真的有的', () => {
  const o = cleanOnline({ talk: '话少', speed: '经常已读不回', sleep: '23:30 - 07:30', typing: '不加标点', guessed: ['sleep', 'diff', 'nope'] })!;
  assert.equal(o.talk, 'quiet');
  assert.equal(o.speed, 'ghost');
  assert.equal(o.sleep, '23:30-07:30');
  assert.deepEqual(o.guessed, ['sleep']);
  assert.equal(cleanOnline({ sleep: '晚上' }), undefined);
  const p = { name: 'x', online: o } as Person;
  assert.equal(maxPerReply(p), 2);
  assert.equal(maxLen(p), 60);
  assert.match(onlineText(p), /不加标点/);
});

test('睡觉时间跨午夜', () => {
  const o = { sleep: '23:30-07:30' };
  assert.equal(asleepFor(o, 23 * 60 + 40), 470);
  assert.equal(asleepFor(o, 3 * 60), 270);
  assert.equal(asleepFor(o, 12 * 60), 0);
});

test('回复节奏：睡觉的晚点回，已读不回的不调用模型，秒回的等得短', () => {
  const { a, lin } = setup();
  lin.online = { sleep: '23:00-07:00' };
  const day = 1440 * 10;
  const sleep = replyPlan(a, chat, lin, day + 60, 6, () => 0);
  assert.equal(sleep.kind, 'later');
  if (sleep.kind === 'later') assert.equal(sleep.at, day + 7 * 60);
  lin.online = { speed: 'ghost' };
  assert.equal(replyPlan(a, chat, lin, day + 600, 6, () => 0.1).kind, 'ghost');
  assert.equal(replyPlan(a, chat, lin, day + 600, 6, () => 0.9).kind, 'now');
  lin.online = { speed: 'instant' };
  const now = replyPlan(a, chat, lin, null, 6, () => 0.5);
  assert.ok(now.kind === 'now' && now.delayMs < 4000);
});

test('格式容错：围栏、多余逗号、中文引号、裸换行、截断', () => {
  assert.deepEqual(looseJson('```json\n{"a":1,}\n```'), { a: 1 });
  assert.deepEqual(looseJson('{“a”: “他说“好”呢”}'), { a: '他说“好”呢' });
  assert.deepEqual(looseJson('{"a":"一\n二"}'), { a: '一\n二' });
  assert.deepEqual(looseJson('[{"n":"甲"},{"n":"乙"},{"n":"丙', { allowTruncated: true }), [{ n: '甲' }, { n: '乙' }]);
  assert.equal(looseJson('[{"n":"甲"},{"n":"乙'), undefined);
  // 正文更新：忘了结束标签、多余逗号能修；被截断的仍然不提交
  assert.equal(parseUpdate('<stphone_update>{"v":1,"proposals":[],}').ok, true);
  assert.equal(parseUpdate('<stphone_update>{"v":1,"proposals":[{"a":1},').ok, false);
});

test('记忆摘要只用 TA 知道的记录', () => {
  const { a, lin, su } = setup();
  userSendDm(a, ctx(), 'd1', lin.id, '明天一起去图书馆');
  userSendDm(a, ctx(), 'd2', su.id, '林澈好烦');
  const evs = memoEvents(a, chat, lin.id);
  assert.equal(evs.length, 1);
  assert.equal(memoBacklog(a, chat, su.id), 1);
  const pr = memoPrompt(a, chat, lin.id)!;
  assert.match(pr.user, /图书馆/);
  assert.doesNotMatch(pr.user, /好烦/);
  a.memos = { [lin.id]: { text: '约了图书馆', upToSeq: pr.upToSeq, at: 1 } };
  assert.equal(memoBacklog(a, chat, lin.id), 0);
  assert.equal(memoPrompt(a, chat, lin.id), null);
});

test('数据瘦身：只压缩整理进记忆的旧消息，保留最近的，转账不动', () => {
  const { a, lin } = setup();
  const N = KEEP_PER_CONV + 30;
  for (let i = 0; i < N; i++) userSendDm(a, ctx(), `s${i}`, lin.id, `第${i}句`);
  pushEvent(a, ctx(), { type: 'transfer.send', origin: 'user', actor: 'user', payload: { to: lin.id, amount: 1000 } });
  // 没整理记忆：不能压缩
  let plan = compactPlan(a, chat);
  assert.equal(plan.ids.size, 0);
  assert.equal(plan.needMemo[lin.id], 30);
  // 整理了：压缩最早的 30 条
  a.memos = { [lin.id]: { text: '聊了很多', upToSeq: a.seq, at: 1 } };
  plan = compactPlan(a, chat);
  assert.equal(plan.ids.size, 30);
  const before = a.events.length;
  assert.equal(applyCompact(a, plan), 30);
  assert.equal(a.events.length, before - 30);
  const conv = `dm_${lin.id}`;
  assert.equal(a.compacted?.[conv]?.count, 30);
  const msgs = convMessages(a, chat, conv);
  assert.equal(msgs[0]?.text, '第30句');
  assert.ok(a.events.some(e => e.type === 'transfer.send'));
  // 作废的事件直接清掉
  const last = a.events.filter(e => e.type === 'dm.send').at(-1)!;
  userRevokeEvents(a, chat, [last.id]);
  assert.ok(compactPlan(a, chat).revoked >= 1);
});
