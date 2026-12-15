// 任务 2.5b：正文里写到的心动上的事：约见面、改时间、取消、见到面；跟着剧情走，App 里的数据不动
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { calendarItems, userAddCalendar, userRemoveCalendar } from '../src/core/calendar.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { buildDatingChatPrompt, cleanProfiles, datingMeetBlock, datingOf, datingSummary, swipe } from '../src/core/dating.ts';
import { matchMeet, matchRevealed, meetDue } from '../src/core/dating-story.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }, { mid: 'm1', swipe: 0, isUser: false, isSystem: false, text: '' }] };
/** 第二楼换了一个回复（swipe） */
const swiped: ChatView = { messages: [chat.messages[0]!, { ...chat.messages[1]!, swipe: 1 }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm1', swipe: 0 } };
const ctx = (source: EventSource = op, now = 1): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now });
const T0 = toMinutes('2026-12-17', '15:00')!;

function setup(person = false): { a: Archive; lin: Person; id: string } {
  const a = createArchive('ds');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  setClock(a, { chat, source: { kind: 'reply', requestId: 'c', anchor: { mid: 'm0', swipe: 0 } }, limits: DEFAULT_LIMITS, now: 1 }, { minutes: T0, source: 'story' });
  const d = datingOf(a);
  d.me = { nick: '雨天', age: 22, gender: 'female', want: 'male', bio: '', tags: [], looking: '约会' };
  d.profiles.push(...cleanProfiles(a, { profiles: [{ nick: '晚风', gender: 'male', age: 24, ...(person ? { person: lin.id } : {}) }] }, 1, person ? lin.id : undefined));
  const p = d.profiles[0]!;
  p.likedMe = true;
  swipe(d, p.id, 'like', 0);
  d.matches[0]!.msgs.push({ who: 'me', text: '你好', at: 1 });
  return { a, lin, id: p.id };
}

const meet = (match: string, extra: Record<string, unknown> = {}) => ({ type: 'dating.story', origin: 'extracted', match, what: 'meet', when: '周六晚上七点', date: '2026-12-19', time: '19:00', where: '江边', ...extra });

test('正文里约了见面：记进心动和日历；同样的约再说一遍不重复；网名也认得', () => {
  const { a, id } = setup();
  assert.equal(applyProposals(a, [meet(id)] as never, ctx(reply))[0]!.outcome, 'committed');
  const m = datingOf(a).matches[0]!;
  assert.equal(m.meet, undefined, 'App 里的数据不动');
  const mm = matchMeet(a, chat, m)!;
  assert.equal(mm.where, '江边');
  assert.equal(mm.t, toMinutes('2026-12-19', '19:00'));
  const cal = calendarItems(a, chat);
  assert.equal(cal.length, 1);
  assert.equal(cal[0]!.title, '和「晚风」见面');
  assert.equal(cal[0]!.kind, 'date');
  assert.equal(cal[0]!.from, 'story');
  assert.equal(applyProposals(a, [meet('「晚风」')] as never, ctx(reply))[0]!.outcome, 'noop');
  assert.equal(calendarItems(a, chat).length, 1);
});

test('正文改时间：日历上那一条跟着改；取消了就划掉；换一个回复全部回到原样', () => {
  const { a, id } = setup();
  applyProposals(a, [meet(id)] as never, ctx(reply));
  assert.equal(applyProposals(a, [meet(id, { when: '周日下午两点', date: '2026-12-20', time: '14:00', where: undefined })] as never, ctx(reply, 2))[0]!.outcome, 'committed');
  const m = datingOf(a).matches[0]!;
  assert.equal(matchMeet(a, chat, m)!.where, '江边', '没说地点就沿用原来的');
  const cal = calendarItems(a, chat);
  assert.equal(cal.length, 1);
  assert.equal(cal[0]!.date, '2026-12-20');
  assert.equal(cal[0]!.time, '14:00');
  assert.equal(applyProposals(a, [{ type: 'dating.story', origin: 'extracted', match: id, what: 'cancel' }] as never, ctx(reply, 3))[0]!.outcome, 'committed');
  assert.equal(matchMeet(a, chat, m), undefined);
  assert.equal(calendarItems(a, chat).length, 0);
  assert.equal(applyProposals(a, [{ type: 'dating.story', origin: 'extracted', match: id, what: 'cancel' }] as never, ctx(reply, 4))[0]!.outcome, 'noop', '本来就没约');
  // 第二楼换了个回复：正文里的约都不算了
  assert.equal(matchMeet(a, swiped, m), undefined);
  assert.equal(calendarItems(a, swiped).length, 0);
});

test('App 里约好的，正文改了时间：用正文的；正文退回去以后恢复 App 里的；之后 App 里再约，用 App 的', () => {
  const { a, id } = setup();
  const m = datingOf(a).matches[0]!;
  m.meet = { when: '周六晚上七点', where: '江边', at: 5, t: toMinutes('2026-12-19', '19:00')! };
  // App 里约好时自动记的日历（你的日程，不挂楼层）
  userAddCalendar(a, ctx(), 'cal1', { title: '和「晚风」见面', date: '2026-12-19', time: '19:00', place: '江边', note: '心动上约的（只有你知道）', kind: 'date' });
  assert.equal(applyProposals(a, [meet(id, { when: '周六晚上九点', time: '21:00', where: '江边酒吧' })] as never, ctx(reply, 10))[0]!.outcome, 'committed');
  assert.equal(matchMeet(a, chat, m)!.where, '江边酒吧');
  assert.equal(calendarItems(a, chat).length, 1, '改的是 App 记的那一条');
  assert.equal(calendarItems(a, chat)[0]!.time, '21:00');
  assert.equal(matchMeet(a, swiped, m)!.where, '江边');
  assert.equal(calendarItems(a, swiped)[0]!.time, '19:00');
  m.meet = { when: '周日', where: '书店', at: 20, t: toMinutes('2026-12-20', '14:00')! };
  assert.equal(matchMeet(a, chat, m)!.where, '书店');
});

test('你从日历里删过这个约，正文再约同一天也不加回来（心动里照样记）', () => {
  const { a, id } = setup();
  applyProposals(a, [meet(id)] as never, ctx(reply));
  userRemoveCalendar(a, ctx(), 'rm', calendarItems(a, chat)[0]!.id);
  applyProposals(a, [{ type: 'dating.story', origin: 'extracted', match: id, what: 'cancel' }] as never, ctx(reply, 2));
  assert.equal(applyProposals(a, [meet(id)] as never, ctx(reply, 3))[0]!.outcome, 'committed');
  assert.ok(matchMeet(a, chat, datingOf(a).matches[0]!));
  assert.equal(calendarItems(a, chat).length, 0);
});

test('只记正文里写明的：人物主动、手机上的操作、没有的配对、取消了的配对都不收', () => {
  const { a, id } = setup();
  assert.equal(applyProposals(a, [meet(id, { origin: 'npc_initiative' })] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [meet(id)] as never, ctx(op))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [meet('dt_nobody')] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [meet(id, { what: 'kiss' })] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [meet(id, { when: '', date: '', time: '' })] as never, ctx(reply))[0]!.outcome, 'needs_info');
  datingOf(a).matches[0]!.ended = 'them';
  assert.equal(applyProposals(a, [meet(id)] as never, ctx(reply))[0]!.outcome, 'rejected');
});

test('正文里见到面了：背后是剧情里的人时，从此{{user}}知道是 TA；换个回复就回到不知道', () => {
  const { a, lin, id } = setup(true);
  const m = datingOf(a).matches[0]!;
  m.meet = { when: '今晚七点', where: '车站', at: 1, t: T0 + 4 * 60 };
  const names = { user: '小雨', char: 'c' };
  assert.match(datingMeetBlock(a, x => a.people[x]!.name, T0 + 4 * 60, chat).join('\n'), /到场的人其实是 林澈/);
  assert.equal(applyProposals(a, [{ type: 'dating.story', origin: 'extracted', match: id, what: 'met' }] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [{ type: 'dating.story', origin: 'extracted', match: id, what: 'met' }] as never, ctx(reply))[0]!.outcome, 'noop');
  assert.ok(matchRevealed(a, chat, m));
  assert.equal(m.revealed, undefined, 'App 里的数据不动');
  assert.match(datingSummary(a, x => a.people[x]!.name, T0, chat).join('\n'), new RegExp(`已经知道 TA 就是 ${lin.name}`));
  assert.doesNotMatch(datingMeetBlock(a, x => a.people[x]!.name, T0 + 4 * 60, chat).join('\n'), /到场的人其实是/, '见过了就不再提示');
  assert.match(buildDatingChatPrompt(a, chat, id, names)!.user, /你们已经知道彼此是谁了/);
  assert.ok(!matchRevealed(a, swiped, m));
  assert.doesNotMatch(buildDatingChatPrompt(a, swiped, id, names)!.user, /你们已经知道彼此是谁了/);
});

test('正文后更新的提示词：有在聊的配对时才带“心动”一段和 dating.story 的写法', () => {
  const input = { mode: 'reply' as const, charName: 'c', userName: '小雨', lore: '', recentStory: [], userInput: '', replyText: '' };
  const { a, id } = setup();
  const p = buildUpdatePrompt(a, chat, input);
  assert.match(p.user, /【心动（约会软件上的配对，只有小雨知道）】/);
  assert.match(p.user, new RegExp(`${id}｜「晚风」24 岁｜还没约见面`));
  assert.match(p.system, /dating\.story/);
  const b = createArchive('none');
  const q = buildUpdatePrompt(b, chat, input);
  assert.doesNotMatch(q.system, /dating\.story/);
  assert.doesNotMatch(buildUpdatePrompt(a, chat, { ...input, mode: 'refresh' }).system, /dating\.story/);
});

test('约定就在这几个小时、还没见到：正文没提手机也要更新', () => {
  const { a, id } = setup();
  const m = datingOf(a).matches[0]!;
  assert.equal(meetDue(a, chat, T0), false, '没约');
  m.meet = { when: '今晚七点', where: '车站', at: 1, t: T0 + 4 * 60 };
  assert.equal(meetDue(a, chat, T0), true);
  assert.equal(meetDue(a, chat, T0 - 3 * 60), false, '太早');
  assert.equal(meetDue(a, chat, T0 + 8 * 60), false, '过去很久了');
  applyProposals(a, [{ type: 'dating.story', origin: 'extracted', match: id, what: 'met' }] as never, ctx(reply));
  assert.equal(meetDue(a, chat, T0), false, '见过了');
  assert.equal(meetDue(a, swiped, T0), true, '换个回复就还没见');
});
