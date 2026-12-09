import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { toMinutes, userSetClock } from '../src/core/clock.ts';
import { buildUpdatePrompt, describeNow } from '../src/core/context.ts';
import { storyNow } from '../src/core/clock.ts';
import { condAt, condText, weatherLine, weatherOn } from '../src/core/weather.ts';
import { likedSongs, resolveShare } from '../src/core/share-ref.ts';
import { memoFor, memoStale, nextMemo } from '../src/core/memo.ts';
import { chatLines } from '../src/core/storytext.ts';
import { personGuard } from '../src/core/style.ts';
import { setShopBase } from '../src/core/shop.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat0: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx = (chat = chat0, source: EventSource = op, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });
const npc = (actor: string, extra: object = {}) => ({ ref: 'x', type: 'dm.send', kind: 'new' as const, origin: 'npc_initiative' as const, actor, to: 'user', content: { text: '在吗' }, ...extra });

function setup() {
  const a = createArchive('v35');
  const lin = userCreatePerson(a, { name: '林澈', summary: 'x' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  return { a, lin };
}

test('天气交给人物：describeNow 带手机天气；一天里会变', () => {
  const { a } = setup();
  userSetClock(a, ctx(), 'c1', { minutes: toMinutes('2026-07-10', '15:00')!, city: '上海' });
  const t = storyNow(a, chat0);
  const s = describeNow(t, a, chat0);
  assert.match(s, /天气（手机上的天气预报/);
  assert.match(s, /明天/);
  assert.match(weatherLine(a, chat0), /^上海，今天/);
  // 找一天有变化的
  let found = false;
  for (let d = 0; d < 60 && !found; d++) {
    const w = weatherOn('杭州', toMinutes('2026-07-01', '08:00')! + d * 1440, undefined, 'subtropical');
    if (w.turn) {
      found = true;
      assert.notEqual(condAt(w, 23), condAt(w, 0));
      assert.ok(condText(w).length > String(w.cond).length);
    }
  }
  assert.ok(found);
});

test('异地的人：资料里带上 TA 那边的天气', () => {
  const { a, lin } = setup();
  userSetClock(a, ctx(), 'c1', { minutes: toMinutes('2026-01-10', '10:00')!, city: '广州' });
  lin.online = { city: '哈尔滨' };
  assert.match(personGuard(a, chat0, lin), /TA 在哈尔滨（和\{\{user\}\}不在一个城市），那边：今天/);
});

test('人物分享真东西：商品按 ID 找到，找不到当链接；只能收藏你分享过的歌', () => {
  setShopBase(true);
  const { a, lin } = setup();
  const sh = resolveShare(a, chat0, { source: 'shop', ref: 'base_3' } as never)!;
  assert.equal(sh.source, 'shop');
  assert.equal(sh.ref, 'base_3');
  assert.match(sh.title, /保温杯/);
  assert.equal(resolveShare(a, chat0, { source: 'shop', ref: 'nope', title: '一个链接' } as never)!.source, 'link');
  const r = applyProposals(a, [npc(lin.id, { content: { share: { source: 'shop', ref: 'base_3' } } })], ctx(chat0, { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } }));
  assert.equal(r[0]!.outcome, 'committed');
  const ev = a.events.at(-1)!;
  assert.equal((ev.payload.share as { ref: string }).ref, 'base_3');
  // 收藏歌
  const like = { ref: 'l', type: 'music.like', kind: 'new' as const, origin: 'npc_initiative' as const, actor: lin.id };
  assert.equal(applyProposals(a, [{ ...like, ref: 'l1', track: 't1' } as never], ctx())[0]!.outcome, 'rejected');
  userSendDm(a, ctx(), 'm1', lin.id, '《晴天》', 'share', { share: { source: 'music', title: '《晴天》', desc: '', ref: 't1' } });
  assert.equal(applyProposals(a, [{ ...like, ref: 't1' } as never], ctx())[0]!.outcome, 'committed');
  assert.deepEqual(likedSongs(a, chat0, lin.id).map(x => x.ref), ['t1']);
});

test('作息：睡着的人不主动发消息；正在回你的人（被你叫醒）可以', () => {
  const { a, lin } = setup();
  lin.online = { sleep: '23:00-07:00' };
  userSetClock(a, ctx(), 'c1', { minutes: toMinutes('2026-03-09', '02:00')! });
  const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
  assert.equal(applyProposals(a, [npc(lin.id)], ctx(chat0, reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [npc(lin.id, { content: { text: '干嘛' } })], ctx(chat0, reply, { scopePerson: lin.id }))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [npc(lin.id, { origin: 'extracted', content: { text: '正文里发的' } })], ctx(chat0, reply))[0]!.outcome, 'committed');
  const pr = buildUpdatePrompt(a, chat0, { mode: 'refresh', charName: 'c', userName: '小雨', lore: '', memory: '', recentStory: [] } as never);
  assert.match(pr.user, /现在在睡觉：林澈（睡到 07:00）/);
});

test('记忆摘要跟剧情回退：最新一版记着被回退的事，就退回上一版', () => {
  const { a, lin } = setup();
  const chatA: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }, { mid: 'm1', swipe: 0, isUser: true, isSystem: false, text: '' }, { mid: 'm2', swipe: 0, isUser: false, isSystem: false, text: '' }] };
  const v1 = { text: '第一版', upToSeq: a.seq, at: 1 };
  a.memos = { [lin.id]: nextMemo(a, chatA, lin.id, v1) };
  applyProposals(a, [npc(lin.id, { content: { text: '我们明天去看海' } })], ctx(chatA, { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } }));
  const ev = a.events.at(-1)!;
  a.memos = { [lin.id]: nextMemo(a, chatA, lin.id, { text: '第二版：约了看海', upToSeq: ev.seq, at: 2, basis: [ev.id] }) };
  assert.equal(memoFor(a, chatA, lin.id)!.text, '第二版：约了看海');
  // 重新生成了 m2：看海那句不算了
  const chatB: ChatView = { messages: [...chatA.messages.slice(0, 2), { mid: 'm2', swipe: 1, isUser: false, isSystem: false, text: '' }] };
  assert.ok(memoStale(a, chatB, a.memos[lin.id]!));
  const m = memoFor(a, chatB, lin.id)!;
  assert.equal(m.text, '第一版');
  assert.equal(m.rolledBack, true);
  assert.doesNotMatch(personGuard(a, chatB, lin), /看海/);
});

test('正文聊天：一条消息里有换行、行外包着 HTML', () => {
  const l = chatLines('[文字|林澈|我|第一行\n第二行]\n<p>[语音|林澈|我|听到了吗]</p>');
  assert.equal(l.length, 2);
  assert.equal(l[0]!.content, '第一行\n第二行');
  assert.equal(l[1]!.type, 'voice');
});
