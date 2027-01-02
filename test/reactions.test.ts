// 6.6 消息表情回应：认表情、谁能点、你点 / 换 / 取消、人物点、撤回、回退、提示词、数据瘦身
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext, type OpResult } from '../src/core/apply.ts';
import { applyCompact } from '../src/core/compact.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { reactBlocker, reactionChips, reactionKey, reactionNote, reactionsMap, REACTS_PER_BATCH, userReact } from '../src/core/reactions.ts';
import { userCreateGroup, userGroupSend } from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { userRecall } from '../src/core/wechat.ts';

const chatOf = (n: number): ChatView => ({ messages: Array.from({ length: n }, (_, i) => ({ mid: `m${i}`, swipe: 0, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(3);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const repSrc: EventSource = { kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (extra: Partial<ApplyContext> = {}, source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1000, ...extra });
const idOf = (r: OpResult): string => (r.ok ? r.eventId : '');
const on = (extra: Partial<ApplyContext> = {}) => ctx({ reactions: true, ...extra }, repSrc);

function setup(): { a: Archive; lin: Person; zhou: Person; gid: string; mine: string; his: string } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const zhou = userCreatePerson(a, { name: '周屿', summary: '' }) as Person;
  for (const [i, p] of [lin, zhou].entries()) userAddContact(a, ctx(), `c${i}`, p.id);
  userCreateGroup(a, ctx(), 'g', '三班', [lin.id, zhou.id]);
  const gid = String(a.events.find(e => e.type === 'group.create')!.payload.group);
  const mine = idOf(userSendDm(a, ctx(), 's1', lin.id, '我到家了'));
  const r = applyProposals(a, [{ ref: 'x', type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '今天被老板夸了' } }], ctx({}, repSrc));
  return { a, lin, zhou, gid, mine, his: r[0]!.eventId! };
}

test('认表情：键、叫法、表情本身、常见别名；认不出是 null', () => {
  assert.equal(reactionKey('heart'), 'heart');
  assert.equal(reactionKey('爱心'), 'heart');
  assert.equal(reactionKey('❤️'), 'heart');
  assert.equal(reactionKey('❤'), 'heart');
  assert.equal(reactionKey('哈哈'), 'haha');
  assert.equal(reactionKey('😂'), 'haha');
  assert.equal(reactionKey('？'), 'what');
  assert.equal(reactionKey('LOL'), 'haha');
  assert.equal(reactionKey(' 惊讶 '), 'wow');
  assert.equal(reactionKey('🍉'), null);
  assert.equal(reactionKey(''), null);
  assert.equal(reactionKey(undefined), null);
});

test('你点：点 → 换 → 再点同一个取消；不能点自己的；能防重复操作', () => {
  const { a, lin, mine, his } = setup();
  assert.equal(userReact(a, ctx(), 'r0', mine, '爱心').ok, false); // 自己发的
  assert.equal(userReact(a, ctx(), 'r1', his, '表情表里没有的').ok, false);
  assert.ok(userReact(a, ctx(), 'r2', his, 'heart').ok);
  assert.equal(reactionsMap(a, chat).get(his)?.get('user'), 'heart');
  assert.deepEqual(userReact(a, ctx(), 'r2', his, 'heart'), { ok: true, eventId: a.ops['r2'], duplicate: true });
  assert.ok(userReact(a, ctx(), 'r3', his, '哈哈').ok);
  assert.equal(reactionsMap(a, chat).get(his)?.get('user'), 'haha');
  assert.ok(userReact(a, ctx(), 'r4', his, '😂').ok);
  assert.equal(reactionsMap(a, chat).has(his), false);
  // 拉黑后不能点
  userReact(a, ctx(), 'r5', his, 'like');
  a.contacts[lin.id]!.blocked = true;
  assert.equal(reactBlocker(a, chat, a.events.find(e => e.id === his), 'user'), '对方已被拉黑');
});

test('人物点：开着才收、只能点对话里别人的消息、一批有上限、同样的不重复记；睡着的不点', () => {
  const { a, lin, zhou, gid, mine, his } = setup();
  const p = (actor: string, refers: string, emoji = '哈哈') => ({ ref: `e${Math.random()}`, type: 'msg.react', origin: 'npc_initiative' as const, actor, refers, emoji });
  assert.equal(applyProposals(a, [p(lin.id, mine)], ctx({}, repSrc))[0]!.outcome, 'rejected'); // 没开
  assert.equal(applyProposals(a, [p(lin.id, his)], on())[0]!.outcome, 'rejected'); // 自己发的
  assert.equal(applyProposals(a, [p(zhou.id, mine)], on())[0]!.outcome, 'rejected'); // 不是这段私聊里的人
  assert.equal(applyProposals(a, [p(lin.id, mine, '🍉')], on())[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ ...p(lin.id, mine), origin: 'extracted' as const }], on())[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [p(lin.id, mine, '爱心')], on({ extractOnly: true }))[0]!.outcome, 'rejected');
  const ok = applyProposals(a, [p(lin.id, mine, '爱心')], on());
  assert.equal(ok[0]!.outcome, 'committed');
  assert.equal(reactionsMap(a, chat).get(mine)?.get(lin.id), 'heart');
  assert.equal(applyProposals(a, [p(lin.id, mine, '❤️')], on())[0]!.outcome, 'rejected'); // 已经点过
  // 群里：成员可以点别人的消息；一批最多 REACTS_PER_BATCH 个
  const gm = [1, 2, 3, 4].map(i => idOf(userGroupSend(a, ctx(), `g${i}`, gid, `第${i}句`)));
  const rs = applyProposals(a, gm.map(id => p(zhou.id, id)), on());
  assert.equal(rs.filter(r => r.outcome === 'committed').length, REACTS_PER_BATCH);
  const chips = reactionChips(reactionsMap(a, chat).get(gm[0]!));
  assert.deepEqual(chips.map(c => [c.emoji, c.count, c.mine]), [['😂', 1, false]]);
  userReact(a, ctx(), 'gu', gm[0]!, '哈哈'); // 自己的消息不能点
  applyProposals(a, [p(lin.id, gm[0]!)], on());
  assert.deepEqual(reactionChips(reactionsMap(a, chat).get(gm[0]!)).map(c => [c.emoji, c.count, c.who]), [['😂', 2, [zhou.id, lin.id]]]);
});

test('撤回的消息不显示回应；回退剧情后回应跟着没了', () => {
  const { a, lin, mine, his } = setup();
  applyProposals(a, [{ ref: 'e', type: 'msg.react', origin: 'npc_initiative', actor: lin.id, refers: mine, emoji: '赞' }], on());
  assert.ok(reactionsMap(a, chat).has(mine));
  userRecall(a, ctx(), 'rc', mine);
  assert.equal(reactionsMap(a, chat).has(mine), false);
  assert.equal(userReact(a, ctx(), 'x', mine, '赞').ok, false);
  // 人物的回应挂在 m2 上：剧情退回到只有 m0、m1 时就没了；你的操作挂在 m1 上，还在
  userReact(a, ctx(), 'u', his, '爱心');
  const short = chatOf(2);
  assert.equal(reactionsMap(a, short).get(his)?.get('user'), undefined); // his 本身也挂在 m2 上
});

test('提示词：开着才带规则和标注；关着一字不变；只看不动、只有朋友圈时不带规则', () => {
  const { a, lin, his, gid } = setup();
  const base = { mode: 'phone_reply' as const, charName: 'c', userName: '小雨', lore: '', recentStory: [], scopePersonId: lin.id };
  const off1 = buildUpdatePrompt(a, chat, base);
  userReact(a, ctx(), 'u1', his, '爱心');
  const off2 = buildUpdatePrompt(a, chat, base);
  assert.equal(off1.system, off2.system);
  assert.equal(off2.user.includes('回应：'), false); // 关着时不标
  assert.equal(off1.system.includes('msg.react'), false);
  const onP = buildUpdatePrompt(a, chat, { ...base, reactions: true });
  assert.ok(onP.system.includes('表情回应') && onP.system.includes('msg.react'));
  assert.ok(onP.user.includes('（回应：小雨 ❤️）'), onP.user);
  assert.equal(buildUpdatePrompt(a, chat, { ...base, reactions: true, extractOnly: true }).system.includes('msg.react'), false);
  assert.equal(buildUpdatePrompt(a, chat, { ...base, scopePersonId: undefined, scopeMoments: true, reactions: true }).system.includes('msg.react'), false);
  // 群消息也标
  const gm = idOf(userGroupSend(a, ctx(), 'gs', gid, '周末去爬山？'));
  applyProposals(a, [{ ref: 'e', type: 'msg.react', origin: 'npc_initiative', actor: lin.id, refers: gm, emoji: '赞' }], on());
  const g = buildUpdatePrompt(a, chat, { mode: 'phone_reply', charName: 'c', userName: '小雨', lore: '', recentStory: [], scopeGroupId: gid, reactions: true });
  assert.ok(g.user.includes('周末去爬山？（回应：林澈 👍）'), g.user);
  assert.equal(reactionNote(undefined, x => x), '');
});

test('数据瘦身：消息删掉时回应一起删', () => {
  const { a, his } = setup();
  userReact(a, ctx(), 'u1', his, '爱心');
  applyCompact(a, { ids: new Set([his]), byConv: {} } as Parameters<typeof applyCompact>[1]);
  assert.equal(a.events.some(e => e.type === 'msg.react'), false);
});
