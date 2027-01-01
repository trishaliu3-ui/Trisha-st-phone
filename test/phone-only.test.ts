// 6.5 只玩手机：让时间过去的选项、跳时间、谁会主动找你、回复方式换算
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, userSetBlocked, type ApplyContext } from '../src/core/apply.ts';
import { setClock, storyNow, timeline, toMinutes } from '../src/core/clock.ts';
import { effectiveReplyMode, playModeOf, reachCap, reachNudge, reachOut, skipClock, skipOptions, skipTarget, spanText } from '../src/core/phone-only.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx = (): ApplyContext => ({ chat, source: opSrc, limits: DEFAULT_LIMITS, now: 1 });
const T = (d: string, t: string) => toMinutes(d, t)!;

function setup(at = T('2026-05-01', '14:00')): { a: Archive; lin: Person; toby: Person; su: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '话少的同桌' }) as Person;
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '隔壁班的转学生' }) as Person;
  const su = userCreatePerson(a, { name: '苏眠', summary: '社团学姐' }) as Person;
  for (const p of [lin, toby, su]) userAddContact(a, ctx(), `c-${p.id}`, p.id);
  setClock(a, { ...ctx(), source: { kind: 'reply', requestId: 'k', anchor: { mid: 'm0', swipe: 0 } } }, { minutes: at, source: 'story', place: '学校', city: '杭州' });
  return { a, lin, toby, su };
}

test('模式和回复方式：没设过算联动正文；只玩手机时“跟正文一起”按自动回复', () => {
  assert.equal(playModeOf(undefined), 'story');
  assert.equal(playModeOf('乱写'), 'story');
  assert.equal(playModeOf('phone'), 'phone');
  assert.equal(effectiveReplyMode('story', 'phone'), 'auto');
  assert.equal(effectiveReplyMode('manual', 'phone'), 'manual');
  assert.equal(effectiveReplyMode('story', 'story'), 'story');
});

test('让时间过去：跳到几点、选项、说法', () => {
  const now = T('2026-05-01', '14:10');
  assert.equal(skipTarget(now, 'm15'), now + 15);
  assert.equal(skipTarget(now, 'h3'), now + 180);
  assert.equal(skipTarget(now, 'evening'), T('2026-05-01', '20:00'));
  assert.equal(skipTarget(now, 'morning'), T('2026-05-02', '08:00'));
  // 过了 19:30 不出现“到晚上”；凌晨点“到明早”是当天 8 点
  assert.equal(skipTarget(T('2026-05-01', '19:45'), 'evening'), null);
  assert.equal(skipTarget(T('2026-05-01', '02:00'), 'morning'), T('2026-05-01', '08:00'));
  const late = skipOptions(T('2026-05-01', '22:30'));
  assert.deepEqual(late.map(o => o.kind), ['m15', 'h1', 'h3', 'morning']);
  assert.equal(late.find(o => o.kind === 'h3')!.sub, '明天 01:30');
  assert.equal(late.find(o => o.kind === 'morning')!.sub, '明天 08:00');
  assert.equal(skipOptions(now).find(o => o.kind === 'evening')!.sub, '20:00');
  assert.equal(spanText(15), '15 分钟');
  assert.equal(spanText(200), '3 小时 20 分钟');
  assert.equal(spanText(180), '3 小时');
  assert.equal(spanText(1440 + 30), '一天');
  assert.equal(spanText(1440 * 3), '3 天');
  assert.deepEqual([0, 30, 59, 60, 359, 360, 1000].map(reachCap), [0, 1, 1, 2, 2, 3, 3]);
});

test('跳时间：记成手动时间、不挂楼层、地点城市不变、只能往后、重复点不重记', () => {
  const { a } = setup();
  const before = storyNow(a, chat);
  const r = skipClock(a, ctx(), 'sk1', before.minutes + 180);
  assert.ok(r.ok);
  assert.equal(r.from, before.minutes);
  const e = a.events.find(x => x.id === r.eventId)!;
  assert.equal(e.type, 'clock.set');
  assert.equal(e.source.anchor, null);
  assert.equal(e.payload.skip, before.minutes);
  const now = storyNow(a, chat);
  assert.equal(now.minutes, before.minutes + 180);
  assert.equal(now.place, '学校');
  assert.equal(now.city, '杭州');
  assert.equal(now.source, 'user');
  const again = skipClock(a, ctx(), 'sk1', before.minutes + 999);
  assert.ok(again.ok && again.duplicate);
  assert.equal(storyNow(a, chat).minutes, before.minutes + 180);
  assert.equal(skipClock(a, ctx(), 'sk2', before.minutes).ok, false);
  // 还没有剧情时间时：从现实时间往后跳，从此有了剧情时间
  const b = createArchive('j');
  const real = timeline(b, chat).now;
  assert.equal(real.source, 'real');
  assert.ok(skipClock(b, ctx(), 'sk3', real.minutes + 60).ok);
  assert.equal(storyNow(b, chat).source, 'user');
});

test('谁会主动找你：醒着、不拉黑、没排着、勿扰时没人；按主动程度排、有上限；给模型的理由', () => {
  const { a, lin, toby, su } = setup();
  lin.online = { initiative: 'often' };
  toby.online = { initiative: 'never' };
  su.online = { initiative: 'sometimes', sleep: '23:00-07:00' };
  const from = T('2026-05-01', '14:00');
  const always = () => 0;
  // 3 小时：两个人（几乎不主动的不挑），常主动的排前面
  assert.deepEqual(reachOut(a, chat, from, from + 180, { rnd: always }).map(x => x.personId), [lin.id, su.id]);
  // 15 分钟：最多一个
  assert.deepEqual(reachOut(a, chat, from, from + 15, { rnd: always }).map(x => x.personId), [lin.id]);
  // 跳到半夜：苏眠在睡觉
  assert.deepEqual(reachOut(a, chat, from, T('2026-05-02', '01:00'), { rnd: always }).map(x => x.personId), [lin.id]);
  // 勿扰、排着晚点回、拉黑
  assert.deepEqual(reachOut(a, chat, from, from + 180, { rnd: always, dnd: true }), []);
  assert.deepEqual(reachOut(a, chat, from, from + 180, { rnd: always, waiting: [lin.id] }).map(x => x.personId), [su.id]);
  userSetBlocked(a, ctx(), 'b1', su.id, true);
  assert.deepEqual(reachOut(a, chat, from, from + 180, { rnd: always }).map(x => x.personId), [lin.id]);
  // 机会：骰子大了谁都不来；刚聊过的机会减半
  assert.deepEqual(reachOut(a, chat, from, from + 180, { rnd: () => 0.95 }), []);
  userSendDm(a, ctx(), 'd1', lin.id, '在干嘛');
  const t = storyNow(a, chat).minutes;
  assert.deepEqual(reachOut(a, chat, t, t + 180, { rnd: () => 0.6 }), []);
  const pick = reachOut(a, chat, t, t + 180, { rnd: () => 0.4 });
  assert.equal(pick[0]!.personId, lin.id);
  assert.equal(pick[0]!.since, 180);
  const n = reachNudge('林澈', t + 180, 180, 180);
  assert.match(n, /3 小时过去了/);
  assert.match(n, /上次和 TA 在手机上说话过去了 3 小时/);
  assert.match(reachNudge('林澈', t, null, 60), /还没在手机上和 \{\{user\}\} 说过话/);
});
