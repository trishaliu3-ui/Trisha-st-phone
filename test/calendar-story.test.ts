// 任务 2.5a：正文里约好的事收进日历：同一件事只记一次、正文改时间就跟着改、取消了就划掉；你自己的日程不动
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { calendarItems, userAddCalendar, userRemoveCalendar } from '../src/core/calendar.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource = op): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });

function setup(): { a: Archive; lin: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  return { a, lin };
}

const plan = (extra: Record<string, unknown> = {}) => ({ type: 'calendar.add', origin: 'extracted', title: '看电影', date: '2026-12-19', time: '19:00', ...extra });

test('正文换个说法再提同一个约定：只记一次', () => {
  const { a, lin } = setup();
  assert.equal(applyProposals(a, [plan({ members: [lin.id] })] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [plan({ title: '和林澈看电影！' })] as never, ctx(reply))[0]!.outcome, 'noop');
  // 同一天同一时间、同一个人：标题不一样也算同一件事
  assert.equal(applyProposals(a, [plan({ title: '周六晚上见面', members: [lin.id] })] as never, ctx(reply))[0]!.outcome, 'noop');
  // 别的日子是另一件事
  assert.equal(applyProposals(a, [plan({ date: '2026-12-26' })] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(calendarItems(a, chat).length, 2);
});

test('你从日历里删掉的约定，正文再提也不加回来', () => {
  const { a } = setup();
  applyProposals(a, [plan()] as never, ctx(reply));
  const id = calendarItems(a, chat)[0]!.id;
  assert.ok(userRemoveCalendar(a, ctx(), 'rm', id).ok);
  assert.equal(applyProposals(a, [plan()] as never, ctx(reply))[0]!.outcome, 'noop');
  assert.equal(calendarItems(a, chat).length, 0);
});

test('正文里约定改了时间：日历上那条跟着改；取消了就划掉', () => {
  const { a } = setup();
  applyProposals(a, [plan({ place: '万达影城' })] as never, ctx(reply));
  const id = calendarItems(a, chat)[0]!.id;
  assert.equal(applyProposals(a, [{ type: 'calendar.add', origin: 'extracted', item: id, date: '2026-12-20', time: '14:00' }] as never, ctx(reply))[0]!.outcome, 'committed');
  const it = calendarItems(a, chat);
  assert.equal(it.length, 1);
  assert.equal(it[0]!.date, '2026-12-20');
  assert.equal(it[0]!.time, '14:00');
  assert.equal(it[0]!.title, '看电影');
  assert.equal(it[0]!.place, '万达影城');
  assert.equal(it[0]!.from, 'story');
  // 再说一遍同样的时间：没有变化
  assert.equal(applyProposals(a, [{ type: 'calendar.add', origin: 'extracted', item: id, date: '2026-12-20' }] as never, ctx(reply))[0]!.outcome, 'noop');
  // 人物主动不能划掉约定
  assert.equal(applyProposals(a, [{ type: 'calendar.remove', origin: 'npc_initiative', item: id }] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ type: 'calendar.remove', origin: 'extracted', item: id }] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(calendarItems(a, chat).length, 0);
  // 取消以后正文又重新约了：可以再记
  assert.equal(applyProposals(a, [plan()] as never, ctx(reply))[0]!.outcome, 'committed');
});

test('你自己记的日程：正文提取不能改、不能删', () => {
  const { a } = setup();
  assert.ok(userAddCalendar(a, ctx(), 'u1', { title: '交论文', date: '2026-12-18' }).ok);
  const id = calendarItems(a, chat)[0]!.id;
  assert.equal(applyProposals(a, [{ type: 'calendar.add', origin: 'extracted', item: id, date: '2026-12-25' }] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ type: 'calendar.remove', origin: 'extracted', item: id }] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(calendarItems(a, chat)[0]!.date, '2026-12-18');
  // 正文里提到同一件事：算已经记了
  assert.equal(applyProposals(a, [{ type: 'calendar.add', origin: 'extracted', title: '交论文', date: '2026-12-18' }] as never, ctx(reply))[0]!.outcome, 'noop');
});
