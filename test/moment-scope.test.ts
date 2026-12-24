// 任务 4.8：朋友圈谁可以看（部分可见、不给谁看）、提醒谁看、朋友查看范围（三天可见）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { memoEvents } from '../src/core/memo.ts';
import { cleanScope, inRange, readScope, scopeLabel, scopeNote, SCOPE_RULE } from '../src/core/moment-scope.ts';
import { momentSeenBy, momentStates, momentViewers, userPostMoment } from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: ['m0', 'm1', 'm2'].map((mid, i) => ({ mid, swipe: 0, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const repSrc: EventSource = { kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm1' } };
const ctx = (source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });
const at = (d: string, t: string) => toMinutes(d, t)!;
const RULE = SCOPE_RULE.replaceAll('{{user}}', '小雨');

function setup(): { a: Archive; lin: Person; su: Person; zhou: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const su = userCreatePerson(a, { name: '苏晚', summary: '' }) as Person;
  const zhou = userCreatePerson(a, { name: '周屿', summary: '' }) as Person;
  for (const [i, p] of [lin, su, zhou].entries()) userAddContact(a, ctx(), `c${i}`, p.id);
  return { a, lin, su, zhou };
}
const prompt = (a: Archive) => {
  const p = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: '小雨', lore: '', recentStory: [] });
  return `${p.system}\n${p.user}`;
};
const like = (pid: string, post: string) => ({ type: 'moment.like', origin: 'npc_initiative' as const, actor: pid, post });

test('纯逻辑：整理范围、读老存档、标注、查看范围', () => {
  const isC = (p: string) => p !== 'x';
  assert.deepEqual(cleanScope('only', [], ['a'], isC), { vis: 'private', people: [], remind: [] });
  assert.deepEqual(cleanScope('except', ['x'], [], isC), { vis: 'all', people: [], remind: [] });
  // 提醒的人只留看得到的
  assert.deepEqual(cleanScope('only', ['a', 'b', 'x'], ['a', 'c'], isC), { vis: 'only', people: ['a', 'b'], remind: ['a'] });
  assert.deepEqual(cleanScope('except', ['a'], ['a', 'b'], isC).remind, ['b']);
  assert.deepEqual(readScope({ visibility: 'private', remind: ['a'] }), { vis: 'private', people: [], remind: [] });
  assert.deepEqual(readScope({}), { vis: 'all', people: [], remind: [] });
  const nm = (p: string) => ({ a: '林澈', b: '苏晚' })[p] ?? p;
  assert.equal(scopeLabel({ vis: 'only', people: ['a', 'b'], remind: ['a'] }, nm), '部分可见：林澈、苏晚 · 提醒了 林澈');
  assert.equal(scopeNote({ vis: 'except', people: ['b'], remind: [] }, nm), '（苏晚 看不到这条）');
  assert.equal(scopeNote({ vis: 'all', people: [], remind: [] }, nm), '');
  const d = at('2026-03-09', '10:00');
  assert.equal(inRange(d, d + 3 * 1440, '3d'), true);
  assert.equal(inRange(d, d + 3 * 1440 + 1, '3d'), false);
  assert.equal(inRange(d, d + 400 * 1440, 'all'), true);
});

test('部分可见：只有选中的人能点赞评论，提示词里写清楚，规则这时才带', () => {
  const { a, lin, su, zhou } = setup();
  assert.ok(!prompt(a).includes(RULE), '没有分组动态时不带规则');
  const r = userPostMoment(a, ctx(), 'p1', '今天的晚霞', '', 'only', [lin.id, su.id], [lin.id, zhou.id]);
  assert.ok(r.ok);
  const m = momentStates(a, chat)[0]!;
  assert.equal(m.visibility, 'only');
  assert.deepEqual(m.scope.remind, [lin.id], '提醒的人只留看得到的');
  assert.equal(momentSeenBy(a, chat, m, zhou.id), false);
  const res = applyProposals(a, [like(lin.id, m.id), like(zhou.id, m.id)], ctx(repSrc));
  assert.equal(res[0]!.outcome, 'committed');
  assert.equal(res[1]!.outcome, 'rejected');
  const p = prompt(a);
  assert.ok(p.includes('只有 林澈、苏晚 看得到'));
  assert.ok(p.includes('小雨提醒了 林澈 来看'));
  assert.ok(p.includes(RULE));
  // 记忆摘要：周屿不知道这条
  assert.ok(!memoEvents(a, chat, zhou.id).some(e => e.type === 'moment.post'));
  assert.ok(memoEvents(a, chat, su.id).some(e => e.type === 'moment.post'));
});

test('不给谁看：被挡的人看不到、不会出现在“看过”里', () => {
  const { a, lin, su, zhou } = setup();
  for (const p of [lin, zhou]) a.people[p.id]!.online = { social: 'lurk' } as never;
  const r = userPostMoment(a, ctx(), 'p1', '加班到现在', '', 'except', [zhou.id]);
  assert.ok(r.ok);
  const m = momentStates(a, chat)[0]!;
  assert.equal(applyProposals(a, [{ type: 'moment.comment', origin: 'npc_initiative' as const, actor: zhou.id, post: m.id, content: { text: '辛苦' } } as never], ctx(repSrc))[0]!.outcome, 'rejected');
  const ok = applyProposals(a, [{ type: 'moment.comment', origin: 'npc_initiative' as const, actor: su.id, post: m.id, content: { text: '辛苦' } } as never], ctx(repSrc))[0]!;
  assert.equal(ok.outcome, 'committed', ok.reason ?? '');
  const viewers = momentViewers(a, m, 0, 1000);
  assert.ok(!viewers.includes(zhou.id));
  assert.deepEqual(viewers, momentViewers(a, { ...m, scope: { vis: 'all', people: [], remind: [] } }, 0, 1000).filter(x => x !== zhou.id));
  assert.ok(prompt(a).includes('周屿 看不到这条'));
});

test('朋友查看范围“最近三天”：按剧情时间，过了三天人物就看不到了', () => {
  const { a, lin } = setup();
  setClock(a, ctx(), { minutes: at('2026-03-09', '10:00'), source: 'story' });
  const r = userPostMoment(a, ctx(), 'p1', '周末去爬山', '', 'all');
  assert.ok(r.ok);
  a.me = { momentRange: '3d' };
  let m = momentStates(a, chat)[0]!;
  assert.equal(momentSeenBy(a, chat, m, lin.id), true);
  setClock(a, ctx(), { minutes: at('2026-03-13', '10:00'), source: 'story' });
  m = momentStates(a, chat)[0]!;
  assert.equal(momentSeenBy(a, chat, m, lin.id), false);
  assert.equal(applyProposals(a, [like(lin.id, m.id)], ctx(repSrc))[0]!.outcome, 'rejected');
  assert.ok(prompt(a).includes('超过小雨设的朋友查看范围'));
  // 改回“全部”又看得到
  a.me = {};
  assert.equal(applyProposals(a, [like(lin.id, m.id)], ctx(repSrc))[0]!.outcome, 'committed');
});
