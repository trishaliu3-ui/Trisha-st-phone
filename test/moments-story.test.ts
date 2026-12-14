// 任务 2.1：正文里写到的朋友圈（发动态、点赞、评论，你的和人物的）收进手机
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userConfirmPending, userCreatePerson, userDiscardPending, type ApplyContext } from '../src/core/apply.ts';
import { momentStates, pendingMoments, userPostMoment } from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource = op, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

function setup(): { a: Archive; lin: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  return { a, lin };
}

test('人物在正文里发的动态：收下、标“正文里”；正文再写一遍（标点不同）只算一条', () => {
  const { a, lin } = setup();
  const p = (text: string) => ({ type: 'moment.post', origin: 'extracted' as const, actor: lin.id, content: { text } });
  assert.equal(applyProposals(a, [p('今天的猫（又）胖了！')], ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [p('今天的猫(又)胖了')], ctx(reply))[0]!.outcome, 'noop');
  const ms = momentStates(a, chat);
  assert.equal(ms.length, 1);
  assert.equal(ms[0]!.fromStory, true);
  // 人物自己在手机上发的不标
  applyProposals(a, [{ type: 'moment.post', origin: 'npc_initiative' as const, actor: lin.id, content: { text: '下班了' } }], ctx(reply));
  assert.equal(momentStates(a, chat).find(m => m.text === '下班了')!.fromStory, undefined);
});

test('人物在正文里的评论：同一条下面同一句只收一次', () => {
  const { a, lin } = setup();
  const r = userPostMoment(a, ctx(), 'p1', '新买的伞', '', 'all');
  assert.ok(r.ok);
  const c = { type: 'moment.comment', origin: 'extracted' as const, actor: lin.id, post: r.eventId, content: { text: '好看，哪买的？' } };
  assert.equal(applyProposals(a, [c as never], ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [{ ...c, content: { text: '好看 哪买的' } } as never], ctx(reply))[0]!.outcome, 'noop');
  const m = momentStates(a, chat)[0]!;
  assert.equal(m.comments.length, 1);
  assert.equal(m.comments[0]!.fromStory, true);
});

test('你在正文里发的朋友圈：原文找得到就收；找不到进“待确认”，确认或不记', () => {
  const { a } = setup();
  const p = (text: string) => ({ type: 'moment.post', origin: 'extracted' as const, actor: 'user', content: { text } });
  const story = { storyText: '她想了想，发了条朋友圈：“终于考完了！！”' };
  assert.equal(applyProposals(a, [p('终于考完了')], ctx(reply, story))[0]!.outcome, 'committed');
  // 模型改写过的句子：先问
  const r = applyProposals(a, [p('考试结束啦，开心')], ctx(reply, story))[0]!;
  assert.equal(r.outcome, 'needs_info');
  assert.equal(momentStates(a, chat).length, 1, '待确认的不出现在朋友圈里');
  const pend = pendingMoments(a, chat);
  assert.equal(pend.length, 1);
  assert.equal(pend[0]!.kind, 'post');
  // 确认时可以改成正文里的原话
  assert.ok(userConfirmPending(a, r.eventId!, '考完啦').ok);
  assert.equal(pendingMoments(a, chat).length, 0);
  assert.ok(momentStates(a, chat).some(m => m.text === '考完啦' && m.fromStory));
  // 再提取一次同一句：不再问
  assert.equal(applyProposals(a, [p('考试结束啦，开心')], ctx(reply, story))[0]!.outcome, 'noop');
  // 说了“不记”的也不再冒出来
  const r2 = applyProposals(a, [p('今晚吃火锅')], ctx(reply, story))[0]!;
  assert.equal(r2.outcome, 'needs_info');
  assert.ok(userDiscardPending(a, r2.eventId!));
  assert.equal(pendingMoments(a, chat).length, 0);
  assert.equal(applyProposals(a, [p('今晚吃火锅！')], ctx(reply, story))[0]!.outcome, 'noop');
});

test('你在正文里的评论：玩家输入里有原话也算；对不上的先问', () => {
  const { a, lin } = setup();
  const post = applyProposals(a, [{ type: 'moment.post', origin: 'npc_initiative' as const, actor: lin.id, content: { text: '加班中' } }], ctx(reply))[0]!;
  const c = (text: string) => ({ type: 'moment.comment', origin: 'extracted' as const, actor: 'user', post: post.eventId, content: { text } }) as never;
  assert.equal(applyProposals(a, [c('辛苦啦')], ctx(reply, { userInput: '我在他朋友圈下面评论“辛苦啦”' }))[0]!.outcome, 'committed');
  const r = applyProposals(a, [c('早点回家')], ctx(reply, { storyText: '她留言让他早些回去。' }))[0]!;
  assert.equal(r.outcome, 'needs_info');
  const pend = pendingMoments(a, chat);
  assert.equal(pend[0]!.kind, 'comment');
  assert.equal(pend[0]!.postBy, lin.id);
  assert.ok(userConfirmPending(a, r.eventId!).ok);
  assert.equal(momentStates(a, chat)[0]!.comments.length, 2);
});

test('正文里写的点赞、评论不受本轮“主动互动”上限挤掉', () => {
  const { a, lin } = setup();
  const r = userPostMoment(a, ctx(), 'p1', '晚安', '', 'all');
  const limits = { ...DEFAULT_LIMITS, maxInteractions: 0 };
  const like = { type: 'moment.like', origin: 'extracted' as const, actor: lin.id, post: r.ok ? r.eventId : '' } as never;
  assert.equal(applyProposals(a, [like], { ...ctx(reply), limits })[0]!.outcome, 'committed');
  const own = { type: 'moment.comment', origin: 'npc_initiative' as const, actor: lin.id, post: r.ok ? r.eventId : '', content: { text: '晚安呀' } } as never;
  assert.equal(applyProposals(a, [own], { ...ctx(reply), limits })[0]!.outcome, 'rejected');
});
