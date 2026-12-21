import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { userCreateGroup, userGroupSend } from '../src/core/social.ts';
import { groupHeat, groupLifeLine, groupVoices, mentions, trimGroupBatch, voiceFromProfile, type Voice } from '../src/core/group-life.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [['m0', 0], ['m1', 0], ['m2', 0]].map(([mid, swipe], i) => ({ mid: mid as string, swipe: swipe as number, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const replySrc: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource = opSrc, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

test('资料里看得出的样子：班长是管事的、话痨话多、内向潜水、爱斗图爱发表情、较真发长段', () => {
  assert.equal(voiceFromProfile({ id: 'a', summary: '高二（3）班班长，做事利落' }), 'organizer');
  assert.equal(voiceFromProfile({ id: 'b', summary: '篮球队的，话痨，爱讲段子' }), 'chatty');
  assert.equal(voiceFromProfile({ id: 'c', summary: '转学生，内向，不爱说话' }), 'lurker');
  assert.equal(voiceFromProfile({ id: 'd', summary: '同桌', speechStyle: '最爱斗图' }), 'sticker');
  assert.equal(voiceFromProfile({ id: 'e', summary: '学霸，什么都较真' }), 'long');
  assert.equal(voiceFromProfile({ id: 'f', summary: '同班同学', online: { talk: 'chatty' } }), 'chatty');
  assert.equal(voiceFromProfile({ id: 'g', summary: '同班同学' }), null);
});

test('没线索时按比例分：大群多半潜水、至少有一个话多；同样的输入每次一样；手动定的优先', () => {
  const members = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, summary: '同学' }));
  const v1 = groupVoices({ groupId: 'g1', members });
  const v2 = groupVoices({ groupId: 'g1', members });
  assert.deepEqual([...v1], [...v2]);
  const counts = (m: Map<string, Voice>) => [...m.values()].reduce<Record<string, number>>((o, v) => ((o[v] = (o[v] ?? 0) + 1), o), {});
  const c = counts(v1);
  assert.equal(c.chatty, 3);
  assert.ok((c.lurker ?? 0) >= 3, JSON.stringify(c));
  const m = groupVoices({ groupId: 'g1', members, manual: { p0: 'organizer' } });
  assert.equal(m.get('p0'), 'organizer');
  // 最近确实说得最多的人算话多（哪怕资料写着内向）
  const quiet = [{ id: 'q', summary: '内向' }, { id: 'r', summary: '同学' }, { id: 's', summary: '同学' }];
  const v3 = groupVoices({ groupId: 'g2', members: quiet, recentSpeakers: ['q', 'q', 'q', 'q', 'r', 's'] });
  assert.equal(v3.get('q'), 'chatty');
});

test('热度：一小时 6 条以上热闹、一天没人说话冷了、其他平常', () => {
  assert.equal(groupHeat([100, 110, 120, 130, 140, 150], 155), 'hot');
  assert.equal(groupHeat([100, 150], 155), 'normal');
  assert.equal(groupHeat([100], 100 + 1500), 'cold');
  assert.equal(groupHeat([], 0), 'cold');
  const line = groupLifeLine(new Map<string, Voice>([['a', 'chatty'], ['b', 'lurker'], ['c', 'lurker']]), id => ({ a: '林澈', b: '许宁安', c: '托比' })[id]!, 'hot');
  assert.match(line, /话多（[^）]+）：林澈/);
  assert.match(line, /潜水（[^）]+）：许宁安、托比/);
  assert.match(line, /正热闹/);
});

test('@ 到：@名字、@别名、@所有人都算', () => {
  assert.ok(mentions('@所有人 明天交表', []));
  assert.ok(mentions('@林澈 你来吗', ['林澈']));
  assert.ok(mentions('＠阿澈 你来吗', ['林澈', '阿澈']));
  assert.ok(!mentions('林澈你来吗', ['托比']));
});

test('一批里潜水的人最多一条、爱发表情的两条、被 @ 到多一条', () => {
  const voices = new Map<string, Voice>([['L', 'lurker'], ['S', 'sticker'], ['C', 'chatty']]);
  const items = [
    { group: 'g', actor: 'L' },
    { group: 'g', actor: 'L' },
    { group: 'g', actor: 'S' },
    { group: 'g', actor: 'S' },
    { group: 'g', actor: 'S' },
    { group: 'g', actor: 'C' },
    { group: 'g', actor: 'C' },
    { group: 'g', actor: 'C' },
  ];
  const drop = trimGroupBatch(items, () => voices);
  assert.deepEqual([...drop.keys()], [1, 4]);
  const drop2 = trimGroupBatch(items, () => voices, (_g, a) => a === 'L');
  assert.deepEqual([...drop2.keys()], [4]);
});

function setup(): { a: Archive; gid: string; lin: Person; xu: Person; tb: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '篮球队的，话痨' }) as Person;
  const xu = userCreatePerson(a, { name: '许宁安', summary: '内向，不爱说话' }) as Person;
  const tb = userCreatePerson(a, { name: '托比·莫兰', summary: '班长，负责发通知' }) as Person;
  for (const [i, p] of [lin, xu, tb].entries()) userAddContact(a, ctx(), `c${i}`, p.id);
  userCreateGroup(a, ctx(), 'g', '高二（3）班', [lin.id, xu.id, tb.id]);
  const gid = String(a.events.find(e => e.type === 'group.create')!.payload.group);
  return { a, gid, lin, xu, tb };
}

test('提示词：开了才有“群里的样子”和群像规则；只看不动时不带', () => {
  const { a } = setup();
  const base = { mode: 'refresh' as const, charName: 'C', userName: 'U', lore: '', recentStory: [] };
  const off = buildUpdatePrompt(a, chat, base);
  assert.doesNotMatch(off.user, /群里的样子/);
  assert.doesNotMatch(off.system, /群像真的群/);
  const on = buildUpdatePrompt(a, chat, { ...base, groupLife: true });
  assert.match(on.user, /群里的样子：.*话多（[^）]+）：林澈/);
  assert.match(on.user, /潜水（[^）]+）：许宁安/);
  assert.match(on.user, /管事的（[^）]+）：托比/);
  assert.match(on.system, /群像真的群/);
  assert.match(on.system, /接龙/);
  const ex = buildUpdatePrompt(a, chat, { ...base, mode: 'reply', groupLife: true, extractOnly: true, userInput: '', replyText: '' });
  assert.doesNotMatch(ex.user, /群里的样子/);
  assert.doesNotMatch(ex.system, /群像真的群/);
});

test('把关：开了以后潜水的人一批里只收第一句；你 @ 了 TA 就多收一句；没开照旧', () => {
  const props = (gid: string, xu: string, lin: string) => [
    { ref: 'a', type: 'group.send', origin: 'npc_initiative' as const, group: gid, actor: xu, content: { text: '我也去' } },
    { ref: 'b', type: 'group.send', origin: 'npc_initiative' as const, group: gid, actor: xu, content: { text: '几点集合' } },
    { ref: 'c', type: 'group.send', origin: 'npc_initiative' as const, group: gid, actor: lin, content: { text: '走走走' } },
    { ref: 'd', type: 'group.send', origin: 'npc_initiative' as const, group: gid, actor: lin, content: { text: '我带球' } },
  ];
  {
    const { a, gid, lin, xu } = setup();
    const r = applyProposals(a, props(gid, xu.id, lin.id), ctx(replySrc, { groupLife: true }));
    assert.deepEqual(r.map(x => x.outcome), ['committed', 'rejected', 'committed', 'committed']);
    assert.match(r[1]!.reason ?? '', /许宁安在这个群里潜水/);
  }
  {
    const { a, gid, lin, xu } = setup();
    userGroupSend(a, ctx(), 'u1', gid, '@许宁安 你周六来不来');
    const r = applyProposals(a, props(gid, xu.id, lin.id), ctx(replySrc, { groupLife: true }));
    assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed', 'committed', 'committed']);
  }
  {
    const { a, gid, lin, xu } = setup();
    const r = applyProposals(a, props(gid, xu.id, lin.id), ctx(replySrc));
    assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed', 'committed', 'committed']);
  }
});

test('接龙：认出格式、接上自己的一行；不是接龙的普通话不算', async () => {
  const { parseChain, chainAppend } = await import('../src/core/group-life.ts');
  const c = parseChain('接龙：周六去爬山\n1. 林澈 带水\n2. 托比 带零食');
  assert.deepEqual(c, { title: '周六去爬山', lines: [{ n: 1, text: '林澈 带水' }, { n: 2, text: '托比 带零食' }] });
  assert.equal(chainAppend(c!, '小雨 带相机'), '接龙：周六去爬山\n1. 林澈 带水\n2. 托比 带零食\n3. 小雨 带相机');
  assert.deepEqual(parseChain('#接龙 交班费\n1. 许宁安'), { title: '交班费', lines: [{ n: 1, text: '许宁安' }] });
  assert.equal(parseChain('我们接龙吧'), null);
});

test('投票：认出选项、按每人最后一次计票', async () => {
  const { parsePoll, pollTally, voteOf } = await import('../src/core/group-life.ts');
  const p = parsePoll('投票：班服颜色\nA. 白色\nB. 藏青\nC、酒红');
  assert.deepEqual(p?.options.map(o => o.key), ['A', 'B', 'C']);
  assert.equal(parsePoll('投票：只有一个\nA. 好'), null);
  assert.equal(voteOf(p!, 'b'), 'B');
  assert.equal(voteOf(p!, '我选C，显白'), 'C');
  assert.equal(voteOf(p!, '藏青'), 'B');
  assert.equal(voteOf(p!, 'Also fine'), null);
  assert.equal(voteOf(p!, 'D'), null);
  const t = pollTally(p!, [{ actor: 'x', text: 'A' }, { actor: 'y', text: 'B' }, { actor: 'x', text: '算了还是B' }, { actor: 'x', text: 'b' }, { actor: 'z', text: '哈哈' }]);
  assert.deepEqual(t.get('A'), []);
  assert.deepEqual(t.get('B'), ['x', 'y']);
});
