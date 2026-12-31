// 6.2d 情侣空间接上剧情：TA 答题、TA 提愿望、剧情里做到了；提示词按需带
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, projectArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { coupleLines, coupleSpaceOf, coupleToday } from '../src/core/couple-story.ts';
import { qaView, questionFor } from '../src/core/couple.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const replySrc: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (extra: Partial<ApplyContext> = {}, source: EventSource = replySrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, couple: 'modern', ...extra });

function setup(manual = true): { a: Archive; lin: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '话少的同桌' }) as Person;
  userAddContact(a, ctx({}, opSrc), 'c', lin.id);
  setClock(a, ctx({}, { kind: 'reply', requestId: 'k', anchor: { mid: 'm0', swipe: 0 } }), { minutes: toMinutes('2026-05-01', '20:00')!, source: 'story' });
  if (manual) a.couple = { spaces: { [lin.id]: { manual: true, qa: [], wishes: [] } } };
  return { a, lin };
}

test('TA 答今天的题：设置关着、空间没开都不收；开着收一次，跟着楼层走', () => {
  const { a, lin } = setup(false);
  const ans = { ref: 'a', type: 'couple.answer', origin: 'npc_initiative' as const, actor: lin.id, content: { text: '想你的时候在刷题' } };
  assert.equal(applyProposals(a, [ans], ctx())[0]!.outcome, 'rejected'); // 空间没开
  a.couple = { spaces: { [lin.id]: { manual: true, qa: [], wishes: [] } } };
  assert.equal(applyProposals(a, [ans], ctx({ couple: undefined }))[0]!.outcome, 'rejected'); // 设置关着
  const r = applyProposals(a, [ans, { ...ans, ref: 'b' }], ctx());
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'noop']);
  const today = coupleToday(a, chat).key;
  assert.equal(today, '2026-05-01');
  const sp = coupleSpaceOf(a, chat, lin.id);
  const entry = sp.qa.find(x => x.day === today)!;
  assert.equal(entry.theirs, '想你的时候在刷题');
  assert.equal(entry.qid, questionFor(today, lin.id, [], 'modern').id);
  // 你还没答：看不到 TA 的
  assert.deepEqual(qaView(entry), { state: 'waitingMine', theirsHidden: true });
  // 再答一次：今天已经答过
  assert.equal(applyProposals(a, [{ ...ans, ref: 'c' }], ctx())[0]!.outcome, 'noop');
  // 换一个回复（swipe）：TA 的回答作废
  const swiped = chatOf(['m0', 0], ['m1', 0], ['m2', 1]);
  assert.equal(coupleSpaceOf(a, swiped, lin.id).qa.find(x => x.day === today)?.theirs, undefined);
  // 原始存档里只存你的东西
  assert.equal(a.couple!.spaces[lin.id]!.qa.length, 0);
});

test('TA 提想一起做的事：不重复、一批一条；你删掉后不再出现', () => {
  const { a, lin } = setup();
  a.couple!.spaces[lin.id]!.wishes.push({ id: 'w1', text: '一起去看海', by: 'user' });
  const wish = (text: string, ref = 'w') => ({ ref, type: 'couple.wish', origin: 'npc_initiative' as const, actor: lin.id, content: { text } });
  const r = applyProposals(a, [wish('一起去看海！'), wish('去吃那家火锅', 'x'), wish('看一场午夜电影', 'y')], ctx());
  assert.deepEqual(r.map(x => x.outcome), ['noop', 'committed', 'rejected']);
  const sp = coupleSpaceOf(a, chat, lin.id);
  assert.deepEqual(sp.wishes.map(w => [w.text, w.by]), [['一起去看海', 'user'], ['去吃那家火锅', lin.id]]);
  a.couple!.spaces[lin.id]!.dismissed = [sp.wishes[1]!.id];
  assert.equal(coupleSpaceOf(a, chat, lin.id).wishes.length, 1);
});

test('剧情里做到了：依据要在正文里找得到；打勾带原句；取消后不再算', () => {
  const { a, lin } = setup();
  a.couple!.spaces[lin.id]!.wishes.push({ id: 'w1', text: '一起去看海', by: 'user' });
  const done = (basis: string, wish = 'w1') => ({ ref: 'd', type: 'couple.done', origin: 'extracted' as const, actor: lin.id, wish, basis });
  const story = '傍晚两人终于站在了海边，林澈把外套披在你肩上。';
  assert.equal(applyProposals(a, [done('两人一起看了日出')], ctx({ storyText: story }))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [done('站在了海边', 'nope')], ctx({ storyText: story }))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [done('站在了海边')], ctx({}))[0]!.outcome, 'rejected'); // 没有正文、聊天里也没有
  const r = applyProposals(a, [done('两人终于站在了海边')], ctx({ storyText: story }));
  assert.equal(r[0]!.outcome, 'committed');
  const w = coupleSpaceOf(a, chat, lin.id).wishes[0]!;
  assert.equal(w.done?.quote, '两人终于站在了海边');
  assert.ok(w.done?.eventId);
  assert.equal(applyProposals(a, [done('两人终于站在了海边')], ctx({ storyText: story }))[0]!.outcome, 'noop');
  a.couple!.spaces[lin.id]!.dismissed = [w.done!.eventId!];
  assert.equal(coupleSpaceOf(a, chat, lin.id).wishes[0]!.done, undefined);
  // 你手动给 TA 提的愿望打勾：存在 marks 里
  applyProposals(a, [{ ref: 'w', type: 'couple.wish', origin: 'npc_initiative', actor: lin.id, content: { text: '一起养只猫' } }], ctx());
  const cat = coupleSpaceOf(a, chat, lin.id).wishes.find(x => x.text === '一起养只猫')!;
  a.couple!.spaces[lin.id]!.marks = { [cat.id]: 123 };
  assert.equal(coupleSpaceOf(a, chat, lin.id).wishes.find(x => x.id === cat.id)!.done?.at, 123);
});

test('提示词：开着、空间打开、在和 TA 聊时才带【情侣空间】和规则；你今天的回答在 TA 答之前不给看', () => {
  const { a, lin } = setup();
  const today = coupleToday(a, chat).key;
  const q = questionFor(today, lin.id, [], 'modern');
  a.couple!.spaces[lin.id]!.qa.push({ day: today, qid: q.id, mine: '我的秘密回答' }, { day: '2026-04-30', qid: 'd1', mine: '想你', theirs: '我也是' });
  a.couple!.spaces[lin.id]!.wishes.push({ id: 'w1', text: '一起去看海', by: 'user' });
  const base = { mode: 'refresh' as const, charName: '', userName: '小雨', lore: '', recentStory: [], scopePersonId: lin.id };
  const off = buildUpdatePrompt(projectArchive(a, chat), chat, base);
  assert.doesNotMatch(off.user, /情侣空间/);
  assert.doesNotMatch(off.system, /couple\.answer/);
  const on = buildUpdatePrompt(projectArchive(a, chat), chat, { ...base, couple: 'modern' });
  assert.match(on.user, /【情侣空间】/);
  assert.ok(on.user.includes(q.text));
  assert.match(on.user, /\[w1\] 一起去看海/);
  assert.match(on.user, /2026-04-30 两人答过：小雨「想你」；TA「我也是」/);
  assert.doesNotMatch(on.user, /我的秘密回答/);
  assert.match(on.system, /couple\.answer/);
  assert.match(on.system, /couple\.done/);
  // 群聊里不带
  const grp = buildUpdatePrompt(projectArchive(a, chat), chat, { ...base, scopePersonId: undefined, scopeGroupId: 'g1', couple: 'modern' });
  assert.doesNotMatch(grp.user, /情侣空间/);
  // TA 答了以后：不再带今天的题
  applyProposals(a, [{ ref: 'a', type: 'couple.answer', origin: 'npc_initiative', actor: lin.id, content: { text: '嗯' } }], ctx());
  const lines = coupleLines(a, chat, lin.id, 'modern', '林澈').join('\n');
  assert.ok(!lines.includes(q.text));
});
