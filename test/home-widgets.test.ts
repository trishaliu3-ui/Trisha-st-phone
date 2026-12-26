// 4b.5 主屏幕小组件：最近的消息、倒数日
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { calendarItems, userAddCalendar } from '../src/core/calendar.ts';
import { toMinutes } from '../src/core/clock.ts';
import { countdownBig, countdownOf, countdowns, countdownSay, countdownSub, nextYearly, recentChats } from '../src/core/home-widgets.ts';
import type { ConvSummary } from '../src/core/views.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const day = (s: string) => toMinutes(s, '15:30')!;

test('每年一次的日子：今年过了算明年，今天就是 0', () => {
  assert.deepEqual(nextYearly('12-30', day('2026-12-26')), { inDays: 4, next: '2026-12-30' });
  assert.deepEqual(nextYearly('12-26', day('2026-12-26')), { inDays: 0, next: '2026-12-26' });
  assert.deepEqual(nextYearly('01-02', day('2026-12-26')), { inDays: 7, next: '2027-01-02' });
  assert.deepEqual(nextYearly('2020-03-01', day('2026-12-26')), { inDays: 65, next: '2027-03-01' });
  // 2 月 29 日：平年按 28 日
  assert.deepEqual(nextYearly('02-29', day('2026-12-26')), { inDays: 64, next: '2027-02-28' });
  assert.equal(nextYearly('13-01', day('2026-12-26')), null);
  assert.equal(nextYearly('随便写的', day('2026-12-26')), null);
});

test('纪念日写了年份：第几周年、第几天；将来的日子按倒数', () => {
  const c = countdownOf('x', '在一起', 'anniversary', '2025-12-28', day('2026-12-26'))!;
  assert.equal(c.inDays, 2);
  assert.equal(c.years, 1);
  assert.equal(c.since, 364);
  assert.equal(countdownBig(c), '2 天');
  assert.equal(countdownSub(c), '将满 1 周年 · 今天是第 364 天');
  assert.match(countdownSay(c), /在一起，还有 2 天，1 周年/);
  // 当天：第一天
  const first = countdownOf('y', '第一次见面', 'anniversary', '2026-12-26', day('2026-12-26'))!;
  assert.equal(first.inDays, 0);
  assert.equal(first.since, 1);
  assert.equal(first.years, undefined);
  assert.equal(countdownBig(first), '就是今天');
  // 还没到的日子
  const f = countdownOf('z', '毕业', 'anniversary', '2027-06-20', day('2026-12-26'))!;
  assert.equal(f.inDays, 176);
  assert.equal(f.since, undefined);
  assert.equal(countdownSub(f), '6月20日');
  // 生日不写周年
  const b = countdownOf('b', '林澈的生日', 'birthday', '01-01', day('2026-12-31'))!;
  assert.equal(countdownBig(b), '明天');
  assert.equal(countdownSub(b), '1月1日');
});

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx = (): ApplyContext => ({ chat, source: op, limits: DEFAULT_LIMITS, now: 1 });

test('倒数日：日历里的纪念日、通讯录里的人和我的生日；节日和没加好友的人不放；按天数排', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  a.people[lin.id]!.birthday = '01-05';
  a.people[toby.id]!.birthday = '12-27'; // 不在通讯录
  a.me = { ...(a.me ?? {}), birthday: '03-03' } as never;
  assert.ok(userAddCalendar(a, ctx(), 'k1', { title: '在一起', date: '2025-12-28', kind: 'anniversary', repeat: 'yearly' }).ok);
  assert.ok(userAddCalendar(a, ctx(), 'k2', { title: '看电影', date: '2026-12-27', kind: 'plan' }).ok);
  const list = countdowns(a, chat, day('2026-12-26'));
  assert.deepEqual(list.map(c => c.title), ['在一起', '林澈的生日', '我的生日']);
  // 每年重复的纪念日 date 只留月日，当初那天记在 start 里，所以能算周年和第几天
  const it = calendarItems(a, chat).find(x => x.title === '在一起')!;
  assert.equal(it.date, '12-28');
  assert.equal(it.start, '2025-12-28');
  assert.equal(list[0]!.years, 1);
  assert.equal(list[0]!.since, 364);
  assert.equal(list[1]!.inDays, 10);
  assert.equal(countdowns(a, chat, day('2026-12-26'), 1).length, 1);
  // 备注名优先
  a.contacts[lin.id]!.remark = '阿澈';
  assert.equal(countdowns(a, chat, day('2026-12-26'))[1]!.title, '阿澈的生日');
  // 拉黑了不放
  a.contacts[lin.id]!.blocked = true;
  assert.deepEqual(countdowns(a, chat, day('2026-12-26')).map(c => c.title), ['在一起', '我的生日']);
});

const conv = (key: string, seq: number, extra: Partial<ConvSummary> = {}): ConvSummary =>
  ({ conv: { id: `c_${key}`, kind: 'dm', personId: key, readSeq: 0 }, key, title: key, unread: 0, pinned: false, last: { eventId: `e${seq}`, seq, mine: false, actor: key, text: `第${seq}条`, kind: 'text', status: 'committed' }, ...extra }) as ConvSummary;

test('最近的消息：按最后一条的先后，置顶不插队；免打扰的群不数未读，@ 我的才数', () => {
  const list = [
    conv('a', 3, { pinned: true }),
    conv('b', 9, { unread: 2 }),
    conv('c', 5, { group: {} as never, unread: 4, muted: true }),
    conv('d', 7, { group: {} as never, unread: 1, muted: true, atMe: true }),
    conv('e', 1, { last: undefined }),
  ];
  const r = recentChats(list);
  assert.deepEqual(r.map(x => x.key), ['b', 'd', 'c']);
  assert.equal(r[0]!.unread, 2);
  assert.equal(r[1]!.unread, 1);
  assert.equal(r[1]!.atMe, true);
  assert.equal(r[2]!.unread, 0);
  assert.equal(r[2]!.group, true);
  assert.equal(recentChats(list, 1).length, 1);
  // 私聊里我发的最后一句前面加“我：”；换行压成一个空格
  const mine = conv('f', 10);
  mine.last = { ...mine.last!, mine: true, text: '明天\n见' };
  assert.equal(recentChats([mine])[0]!.text, '我：明天 见');
});
