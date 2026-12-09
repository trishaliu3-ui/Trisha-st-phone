import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { toMinutes } from '../src/core/clock.ts';
import { buildDatingChatPrompt, buildProfilesPrompt, cleanProfiles, datingMeetBlock, datingOf, datingPool, datingSummary, pickCandidate, swipe } from '../src/core/dating.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const src: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx = (): ApplyContext => ({ chat, source: src, limits: DEFAULT_LIMITS, now: 1 });
const names = { user: '小雨', char: 'c' };

function setup() {
  const a = createArchive('v38');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌，话少' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  const d = datingOf(a);
  d.me = { nick: '雨天', age: 22, gender: 'female', want: 'male', bio: '', tags: [], looking: '约会' };
  return { a, lin, d };
}
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]!; };

test('剧情里的人出现：程序决定，大部分刷新不考虑；单人卡更少；设了“不会”或出现过就不再考虑', () => {
  const { a, lin, d } = setup();
  assert.equal(pickCandidate(a, () => 0), null, '没打开就不考虑');
  d.known = true;
  assert.equal(pickCandidate(a, seq(0.5)), null, '只有一个人时 12%');
  assert.equal(pickCandidate(a, seq(0.1, 0)), lin.id);
  let hits = 0;
  for (let i = 0; i < 1000; i++) if (pickCandidate(a)) hits++;
  assert.ok(hits > 60 && hits < 200, `大约 12%：${hits}`);
  lin.online = { dating: 'no' };
  assert.deepEqual(datingPool(a), []);
  lin.online = {};
  d.profiles.push(...cleanProfiles(a, { profiles: [{ nick: '晚风', gender: 'male', age: 24, person: lin.id }] }, 1, lin.id));
  assert.deepEqual(datingPool(a), [], '出现过就不再出现');
});

test('候选人的提示：认识的匿名、不认识的是网友，都要先按人设判断', () => {
  const { a, lin } = setup();
  const known = buildProfilesPrompt(a, chat, names, '', lin.id).user;
  assert.match(known, /TA 和小雨认识/);
  assert.match(known, /先判断：按 TA 的性格/);
  assert.match(known, /"candidate"/);
  const su = userCreatePerson(a, { name: '苏念', summary: '转学生' }) as Person;
  const stranger = buildProfilesPrompt(a, chat, names, '', su.id, '明天转学生会来班里').user;
  assert.match(stranger, /现在还不认识/);
  assert.match(stranger, /抢掉剧情安排好的相遇/);
  assert.match(stranger, /明天转学生会来班里/);
});

test('约会聊天：熟人不带私聊记忆；摘要不剧透身份；快到时间才提醒正文，到点才说到场的是谁', () => {
  const { a, lin, d } = setup();
  a.memos = { [lin.id]: { text: '和小雨约了周六看海', upToSeq: 0, at: 1 } };
  d.profiles.push(...cleanProfiles(a, { profiles: [{ nick: '晚风', gender: 'male', age: 24, person: lin.id, photos: ['戴帽子的侧脸'] }] }, 1, lin.id));
  const p = d.profiles[0]!;
  p.likedMe = true;
  swipe(d, p.id, 'like', 0);
  const m = d.matches[0]!;
  m.msgs.push({ who: 'me', text: '你好', at: 1 });
  const pr = buildDatingChatPrompt(a, chat, p.id, names)!.user;
  assert.doesNotMatch(pr, /看海/);
  assert.match(pr, /不要提只有你们俩才知道的事/);
  const t = toMinutes('2026-03-10', '19:00')!;
  m.meet = { when: '明晚七点', where: '车站', at: 1, t };
  assert.doesNotMatch(datingSummary(a, id => a.people[id]!.name, t - 600).join('\n'), /林澈/);
  assert.deepEqual(datingMeetBlock(a, id => a.people[id]!.name, t - 600), [], '太早不提醒');
  const before = datingMeetBlock(a, id => a.people[id]!.name, t - 120).join('\n');
  assert.match(before, /今天的约会/);
  assert.match(before, /戴帽子的侧脸/);
  assert.doesNotMatch(before, /林澈/, '还没到点，不说是谁');
  const at = datingMeetBlock(a, id => a.people[id]!.name, t).join('\n');
  assert.match(at, /到场的人其实是 林澈/);
  assert.match(at, /不要替\{\{user\}\}去或者不去/);
});
