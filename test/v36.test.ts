import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { toMinutes, userSetClock } from '../src/core/clock.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { guessZone, setClimateText, zoneOf } from '../src/core/climate.ts';
import { groupAsleep } from '../src/core/rhythm.ts';
import { userAddCalendar, overduePlans } from '../src/core/calendar.ts';
import { personGuard } from '../src/core/style.ts';
import { userCreateGroup } from '../src/core/social.ts';
import { applyPlayStyle, DEFAULT_SETTINGS } from '../src/settings.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const src: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx = (): ApplyContext => ({ chat, source: src, limits: DEFAULT_LIMITS, now: 1 });
const base = { charName: 'c', userName: '小雨', lore: '', memory: '', recentStory: [] };

function setup() {
  const a = createArchive('v36');
  const lin = userCreatePerson(a, { name: '林澈', summary: 'x' }) as Person;
  const su = userCreatePerson(a, { name: '苏念', summary: 'y' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userAddContact(a, ctx(), 'c2', su.id);
  return { a, lin, su };
}

test('提示词按需：私聊回复不带正文才用的规则；分享了歌才带听歌的规则', () => {
  const { a, lin } = setup();
  const dm = buildUpdatePrompt(a, chat, { ...base, mode: 'phone_reply', scopePersonId: lin.id } as never).system;
  const reply = buildUpdatePrompt(a, chat, { ...base, mode: 'reply', replyText: '' } as never).system;
  assert.doesNotMatch(dm, /clock\.set/);
  assert.doesNotMatch(dm, /calendar\.add/);
  assert.doesNotMatch(dm, /source 为 music/);
  assert.match(reply, /clock\.set/);
  assert.ok(dm.length < reply.length * 0.85, `${dm.length} vs ${reply.length}`);
  userSendDm(a, ctx(), 's1', lin.id, '《晴天》', 'share', { share: { source: 'music', title: '《晴天》', desc: '', ref: 't1' } });
  const dm2 = buildUpdatePrompt(a, chat, { ...base, mode: 'phone_reply', scopePersonId: lin.id } as never).system;
  assert.match(dm2, /source 为 music/);
  assert.doesNotMatch(dm2, /source 为 dating/);
});

test('一键方案', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  applyPlayStyle(s, 'watch');
  assert.equal(s.airplane, false);
  assert.equal(s.autoUpdate, 'extract');
  applyPlayStyle(s, 'immerse');
  assert.equal(s.airplane, false);
  assert.equal(s.autoUpdate, 'always');
  assert.equal(s.weatherToStory, true);
  applyPlayStyle(s, 'save');
  assert.equal(s.autoMemo, false);
});

test('群里的人都睡了才等；有人醒着就照常', () => {
  const { a, lin, su } = setup();
  userCreateGroup(a, ctx(), 'g', '三人组', [lin.id, su.id]);
  const gid = Object.values(a.convs).find(c => c.kind === 'group')!.personId;
  lin.online = { sleep: '23:00-07:00' };
  su.online = { sleep: '00:00-08:00' };
  const night = toMinutes('2026-03-09', '02:00')!;
  assert.equal(groupAsleep(a, chat, gid, night), night + 5 * 60);
  su.online = {};
  assert.equal(groupAsleep(a, chat, gid, night), null);
});

test('架空世界的气候按世界书里的描写猜', () => {
  assert.equal(guessZone('大漠孤烟，戈壁上的驿站'), 'desert');
  setClimateText('故事发生在烟雨江南的小镇，梅雨时节');
  assert.deepEqual(zoneOf('青石镇'), { zone: 'subtropical', guessed: true, why: '按世界书里的描写推测' });
  setClimateText('');
});

test('刚过时间的约定、多久没联系', () => {
  const { a, lin } = setup();
  userSetClock(a, ctx(), 'k1', { minutes: toMinutes('2026-03-08', '10:00')! });
  userSendDm(a, ctx(), 'd', lin.id, '明晚看电影');
  userAddCalendar(a, ctx(), 'k', { title: '和林澈看电影', date: '2026-03-08', time: '19:00', kind: 'plan', people: [lin.id] } as never);
  userSetClock(a, ctx(), 'k2', { minutes: toMinutes('2026-03-12', '10:00')! });
  assert.equal(overduePlans(a, chat, toMinutes('2026-03-09', '10:00')!).length, 1);
  assert.equal(overduePlans(a, chat, toMinutes('2026-03-12', '10:00')!).length, 0, '太久以前的不算');
  assert.match(personGuard(a, chat, lin), /已经 3 天没联系了/);
  userSetClock(a, ctx(), 'k3', { minutes: toMinutes('2026-03-09', '09:00')! });
  const pr = buildUpdatePrompt(a, chat, { ...base, mode: 'refresh' } as never).user;
  assert.match(pr, /【刚过时间的约定】\n- .*和林澈看电影/);
});
