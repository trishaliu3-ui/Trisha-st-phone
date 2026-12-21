import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { userAddCalendar } from '../src/core/calendar.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { atMe, cleanNick, countedUnread, insertMention, noticeText } from '../src/core/group-extra.ts';
import { awayLine, groupPace } from '../src/core/rhythm.ts';
import { groupConvId, groupStates, userCreateGroup, userSetGroupNotice } from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { convList, convMessages, setUserNames, totalUnread } from '../src/core/views.ts';

const chat: ChatView = { messages: [['m0', 0], ['m1', 0], ['m2', 0]].map(([mid, swipe], i) => ({ mid: mid as string, swipe: swipe as number, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const replySrc: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource = opSrc, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

function setup(): { a: Archive; gid: string; lin: Person; xu: Person; tb: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '篮球队的' }) as Person;
  const xu = userCreatePerson(a, { name: '许宁安', summary: '同班' }) as Person;
  const tb = userCreatePerson(a, { name: '托比·莫兰', summary: '班长' }) as Person;
  for (const [i, p] of [lin, xu, tb].entries()) userAddContact(a, ctx(), `c${i}`, p.id);
  userCreateGroup(a, ctx(), 'g', '高二（3）班', [lin.id, xu.id, tb.id]);
  const gid = String(a.events.find(e => e.type === 'group.create')!.payload.group);
  return { a, gid, lin, xu, tb };
}

test('认出群公告的写法、整理群昵称、@ 到我', () => {
  assert.equal(noticeText('群公告：周五交班费'), '周五交班费');
  assert.equal(noticeText('@所有人 【群公告】明天八点集合'), '明天八点集合');
  assert.equal(noticeText('[群公告] 别忘了带伞'), '别忘了带伞');
  assert.equal(noticeText('看群公告了吗'), null);
  assert.equal(noticeText('群公告：'), null);
  assert.equal(cleanNick('  三班\n小雨  '), '三班 小雨');
  assert.equal(cleanNick('一二三四五六七八九十一二三四五六七八'), '一二三四五六七八九十一二三四五六');
  assert.ok(atMe('@所有人 收作业', []));
  assert.ok(atMe('@小雨 你来吗', ['小雨']));
  assert.ok(atMe('＠小雨 你来吗', ['', '小雨']));
  assert.ok(!atMe('小雨你来吗', ['小雨']));
});

test('打 @ 选人：接在打出来的 @ 后面，没打就补一个；名字后面一个空格', () => {
  assert.deepEqual(insertMention('周六去吗@', 5, '林澈'), { value: '周六去吗@林澈 ', caret: 8 });
  assert.deepEqual(insertMention('你来吗', 0, '林澈'), { value: '@林澈 你来吗', caret: 4 });
  assert.deepEqual(insertMention('a@ b', 2, 'X'), { value: 'a@X b', caret: 4 });
});

test('免打扰的未读：不算进总数，有人 @ 我只算一条', () => {
  assert.equal(countedUnread(5, false, false), 5);
  assert.equal(countedUnread(5, true, false), 0);
  assert.equal(countedUnread(5, true, true), 1);
  assert.equal(countedUnread(0, true, true), 0);
});

test('群公告：群主改、清空；不是群主改不了；聊天里一行提示', () => {
  const { a, gid } = setup();
  assert.ok(userSetGroupNotice(a, ctx(), 'n1', gid, '周五前交班费').ok);
  assert.equal(groupStates(a, chat).get(gid)!.notice?.text, '周五前交班费');
  assert.equal(userSetGroupNotice(a, ctx(), 'n2', gid, '周五前交班费').ok, false);
  const msgs = convMessages(a, chat, groupConvId(gid));
  assert.ok(msgs.some(m => m.kind === 'system' && /你修改了群公告：周五前交班费/.test(m.text)));
  assert.ok(userSetGroupNotice(a, ctx(), 'n3', gid, '').ok);
  assert.equal(groupStates(a, chat).get(gid)!.notice, undefined);
  // 别人的群（正文里建的、群主是人物）
  const b = setup();
  b.a.events.find(e => e.type === 'group.create')!.actor = 'system';
  b.a.events.find(e => e.type === 'group.create')!.payload.owner = b.tb.id;
  const r = userSetGroupNotice(b.a, ctx(), 'n4', b.gid, '我来改');
  assert.equal(r.ok, false);
});

test('人物在群里发“群公告：……”：群主发的改掉群公告，别人发的只是一句话；不重复出系统提示', () => {
  const { a, gid, tb, lin } = setup();
  a.events.find(e => e.type === 'group.create')!.actor = 'system';
  a.events.find(e => e.type === 'group.create')!.payload.owner = tb.id;
  const r = applyProposals(
    a,
    [
      { ref: 'a', type: 'group.send', origin: 'npc_initiative' as const, group: gid, actor: lin.id, content: { text: '群公告：今晚开黑' } },
      { ref: 'b', type: 'group.send', origin: 'npc_initiative' as const, group: gid, actor: tb.id, content: { text: '@所有人 群公告：明早七点半到校' } },
    ],
    ctx(replySrc),
  );
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed']);
  assert.equal(groupStates(a, chat).get(gid)!.notice?.text, '明早七点半到校');
  assert.equal(groupStates(a, chat).get(gid)!.notice?.by, tb.id);
  const msgs = convMessages(a, chat, groupConvId(gid));
  assert.ok(!msgs.some(m => m.kind === 'system' && /群公告/.test(m.text)));
});

test('提示词：群公告、群主、我的群昵称写进群那一行', () => {
  const { a, gid } = setup();
  userSetGroupNotice(a, ctx(), 'n1', gid, '周五前交班费');
  a.groupNicks = { [gid]: '三班小雨' };
  const p = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'C', userName: 'U', lore: '', recentStory: [] });
  assert.match(p.user, /群主：U｜/);
  assert.match(p.user, /群昵称是「三班小雨」/);
  assert.match(p.user, /群公告：周五前交班费/);
});

test('会话列表：群免打扰不算进总数；有人 @ 我（群昵称、酒馆用户名、@所有人）照样提醒', () => {
  const { a, gid, lin } = setup();
  const send = (ref: string, text: string) => applyProposals(a, [{ ref, type: 'group.send', origin: 'npc_initiative' as const, group: gid, actor: lin.id, content: { text } }], ctx(replySrc));
  send('a', '今天好热');
  send('b', '有人吗');
  assert.equal(totalUnread(a, chat), 2);
  a.convs[groupConvId(gid)]!.muted = true;
  let row = convList(a, chat).find(c => c.group)!;
  assert.equal(row.muted, true);
  assert.equal(row.atMe, undefined);
  assert.equal(totalUnread(a, chat), 0);
  a.groupNicks = { [gid]: '三班小雨' };
  send('c', '@三班小雨 作业借我抄');
  row = convList(a, chat).find(c => c.group)!;
  assert.equal(row.atMe, true);
  assert.equal(totalUnread(a, chat), 1);
  // 酒馆用户名
  const b = setup();
  setUserNames(() => ['特蕾莎']);
  try {
    applyProposals(b.a, [{ ref: 'x', type: 'group.send', origin: 'npc_initiative' as const, group: b.gid, actor: b.lin.id, content: { text: '@特蕾莎 在吗' } }], ctx(replySrc));
    assert.equal(convList(b.a, chat).find(c => c.group)!.atMe, true);
  } finally {
    setUserNames(() => []);
  }
});

test('群回复节奏：都睡了等第一个人醒；醒着的都在上课等下课；热闹的群回得快', () => {
  const { a, gid, lin, xu, tb } = setup();
  const night = toMinutes('2026-03-09', '02:00')!;
  for (const p of [lin, xu, tb]) p.online = { sleep: '23:00-07:00' };
  tb.online = { sleep: '00:00-06:00' };
  const p1 = groupPace(a, chat, gid, night, 6);
  assert.equal(p1.kind, 'later');
  assert.equal(p1.kind === 'later' && p1.why, 'sleep');
  assert.equal(p1.kind === 'later' && p1.at, night + 4 * 60 + 5);
  // 白天：林澈、许宁安在上数学课，托比在睡（夜班）
  const day = toMinutes('2026-03-09', '09:40')!;
  for (const [i, p] of [lin, xu].entries()) assert.ok(userAddCalendar(a, ctx(), `k${i}`, { title: '数学', date: '2026-03-09', time: '09:30', end: '10:15', kind: 'class', repeat: 'weekly', owner: p.id }).ok);
  tb.online = { sleep: '08:00-16:00' };
  const p2 = groupPace(a, chat, gid, day, 6, 'normal', () => 0);
  assert.equal(p2.kind, 'later');
  assert.equal(p2.kind === 'later' && p2.why, 'busy');
  assert.equal(p2.kind === 'later' && p2.at, toMinutes('2026-03-09', '10:17')!);
  assert.match(p2.kind === 'later' ? p2.reason : '', /数学/);
  // 托比醒着：能回，另外两个人在忙
  tb.online = {};
  const p3 = groupPace(a, chat, gid, day, 10, 'normal', () => 0.5);
  assert.equal(p3.kind, 'now');
  assert.equal(p3.kind === 'now' && p3.away.length, 2);
  assert.equal(p3.kind === 'now' && p3.delayMs, 13000); // 只剩一个人能回，慢一点
  const line = awayLine(p3.kind === 'now' ? p3.away : [], id => a.people[id]!.name);
  assert.match(line, /在忙：林澈、许宁安/);
  // 都醒着：热闹快、冷清慢
  const free = toMinutes('2026-03-09', '12:00')!;
  const hot = groupPace(a, chat, gid, free, 10, 'hot', () => 0.5);
  const cold = groupPace(a, chat, gid, free, 10, 'cold', () => 0.5);
  assert.equal(hot.kind === 'now' && hot.delayMs, 6000);
  assert.equal(cold.kind === 'now' && cold.delayMs, 15000);
  // 不知道剧情时间：照常
  assert.equal(groupPace(a, chat, gid, null, 10, 'normal', () => 0.5).kind, 'now');
});

test('提示词：群像真的群开着时写“这会儿谁在忙”，关着不写', () => {
  const { a, gid, lin } = setup();
  assert.ok(userAddCalendar(a, ctx(), 'k', { title: '数学', date: '2026-03-09', time: '09:30', end: '10:15', kind: 'class', repeat: 'weekly', owner: lin.id }).ok);
  setClock(a, ctx(replySrc), { minutes: toMinutes('2026-03-09', '09:40')!, source: 'story' });
  const base = { mode: 'refresh' as const, charName: 'C', userName: 'U', lore: '', recentStory: [] };
  const on = buildUpdatePrompt(a, chat, { ...base, groupLife: true, scopeGroupId: gid });
  const off = buildUpdatePrompt(a, chat, { ...base, scopeGroupId: gid });
  assert.match(on.user, /这会儿在忙：林澈/);
  assert.doesNotMatch(off.user, /这会儿在忙/);
});
