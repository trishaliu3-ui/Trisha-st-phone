// 任务 2.2：正文里写到的广场（帖子、热搜、私信）收进手机
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { squareState } from '../src/core/square.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const gen: EventSource = { kind: 'refresh', requestId: 'g', anchor: { mid: 'm0', swipe: 0 } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

function seed() {
  const a = createArchive('i');
  a.sqMe = { name: '夜猫子', handle: 'night_owl' };
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  applyProposals(a, [
    { ref: 'a1', type: 'sq.account', account: { handle: 'linche', name: 'LC', person: lin.id } } as any,
    { ref: 't', type: 'sq.trend', topics: [{ tag: '月考', heat: 5000, desc: '全省月考' }, { tag: '降温', heat: 3000, desc: '' }] } as any,
  ], ctx(gen));
  const acc = [...squareState(a, chat).accounts.values()][0]!.id;
  return { a, lin, acc };
}

test('正文里写到的热搜：并进现在的榜单、标“正文里”；再写一遍不重复', () => {
  const { a } = seed();
  const t = { type: 'sq.trend', origin: 'extracted', topics: [{ tag: '青川高中停电', desc: '晚自习全校停电' }] } as any;
  assert.equal(applyProposals(a, [t], ctx(reply))[0]!.outcome, 'committed');
  let st = squareState(a, chat);
  assert.deepEqual(st.trends.map(x => x.tag), ['青川高中停电', '月考', '降温'], '原来的榜单还在，正文里的排在最上面');
  assert.equal(st.trends[0]!.fromStory, true);
  assert.equal(st.trends[0]!.story, true);
  assert.equal(applyProposals(a, [t], ctx(reply))[0]!.outcome, 'noop');
  // 正文写到榜上已有的词：更新说明，不多出一条
  assert.equal(applyProposals(a, [{ type: 'sq.trend', origin: 'extracted', topics: [{ tag: '#月考#', desc: '月考出分了' }] } as any], ctx(reply))[0]!.outcome, 'committed');
  st = squareState(a, chat);
  assert.equal(st.trends.length, 3);
  assert.equal(st.trends.find(x => x.tag === '月考')!.desc, '月考出分了');
  // 之后刷新热搜：换成新榜单
  applyProposals(a, [{ type: 'sq.trend', topics: [{ tag: '新榜', heat: 1 }] } as any], ctx(gen));
  assert.deepEqual(squareState(a, chat).trends.map(x => x.tag), ['新榜']);
});

test('正文里写到的帖子：标“正文里”；同一个账号同一句只收一次（标点不同也算）', () => {
  const { a, acc } = seed();
  const p = (text: string) => ({ type: 'sq.post', origin: 'extracted' as const, actor: acc, content: { text } });
  assert.equal(applyProposals(a, [p('停电了，作业写不了（笑）')], ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [p('停电了 作业写不了(笑)')], ctx(reply))[0]!.outcome, 'noop');
  const posts = [...squareState(a, chat).posts.values()];
  assert.equal(posts.length, 1);
  assert.equal(posts[0]!.fromStory, true);
  const u = (text: string) => ({ type: 'sq.post', origin: 'extracted' as const, actor: 'user', content: { text } });
  assert.equal(applyProposals(a, [u('有人知道为什么停电吗？')], ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [u('有人知道为什么停电吗')], ctx(reply))[0]!.outcome, 'noop');
});

test('正文里你发的广场私信：原话找得到才记；对方的私信正文再写一遍只收一次', () => {
  const { a, acc } = seed();
  const d = (text: string) => ({ type: 'sq.dm', origin: 'extracted' as const, actor: 'user', to: acc, content: { text } }) as any;
  assert.equal(applyProposals(a, [d('你也在线？')], ctx(reply, { storyText: '她给 LC 发了条私信：“你也在线？”' }))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [d('出来聊聊')], ctx(reply, { storyText: '她又给他发了点什么。' }))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [d('你也在线')], ctx(reply, { storyText: '“你也在线？”' }))[0]!.outcome, 'noop');
  const back = { type: 'sq.dm', origin: 'extracted' as const, actor: acc, content: { text: '嗯，睡不着' } } as any;
  assert.equal(applyProposals(a, [back], ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [back], ctx(reply))[0]!.outcome, 'noop');
  assert.equal(squareState(a, chat).dms.get(acc)!.length, 2);
});
