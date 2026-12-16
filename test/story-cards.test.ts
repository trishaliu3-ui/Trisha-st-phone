// 任务 2.7：正文里的手机内容显示成卡片（广场帖子、热搜、私信、通话……）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { squareState } from '../src/core/square.ts';
import { leftoverLen, placeCards, storyCards } from '../src/core/story-cards.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }, { mid: 'm1', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const swiped: ChatView = { messages: [chat.messages[0]!, { ...chat.messages[1]!, swipe: 1 }] };
const gen: EventSource = { kind: 'refresh', requestId: 'g', anchor: { mid: 'm0', swipe: 0 } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm1', swipe: 0 } };
const ctx = (source: EventSource, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });
const m1 = { mid: 'm1', swipe: 0 };

function seed() {
  const a = createArchive('cards');
  a.sqMe = { name: '夜猫子', handle: 'night_owl' };
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  applyProposals(a, [
    { ref: 'a1', type: 'sq.account', account: { handle: 'linche', name: 'LC', person: lin.id } } as any,
    { ref: 't', type: 'sq.trend', topics: [{ tag: '月考', heat: 5000, desc: '全省月考' }, { tag: '降温', heat: 3000, desc: '' }] } as any,
  ], ctx(gen));
  const acc = [...squareState(a, chat).accounts.values()][0]!.id;
  return { a, lin, acc };
}

test('这一楼收进来的广场帖子、热搜、私信做成卡片：热搜带上在榜上的名次，只给正文里写到的那几条', () => {
  const { a, acc } = seed();
  applyProposals(a, [
    { type: 'sq.trend', origin: 'extracted', topics: [{ tag: '青川高中停电', desc: '晚自习全校停电' }] },
    { type: 'sq.post', origin: 'extracted', actor: acc, content: { text: '停电了，作业写不了（笑）' } },
    { type: 'sq.dm', origin: 'extracted', actor: acc, content: { text: '你那边也停了？' } },
  ] as never, ctx(reply));
  const cards = storyCards(a, chat, m1);
  assert.deepEqual(cards.map(c => c.kind), ['sq.trend', 'sq.post', 'sq.dm']);
  const t = cards[0] as Extract<(typeof cards)[number], { kind: 'sq.trend' }>;
  assert.deepEqual(t.items.map(i => [i.rank, i.tag]), [[1, '青川高中停电']], '刷新出来的“月考”“降温”不是正文里的，不进卡片');
  const p = cards[1] as Extract<(typeof cards)[number], { kind: 'sq.post' }>;
  assert.equal(p.name, 'LC');
  assert.equal(p.handle, 'linche');
  assert.deepEqual(p.match, ['停电了，作业写不了（笑）']);
  // 别的楼没有；换个回复（swipe）后这一楼的卡片也没有了
  assert.equal(storyCards(a, chat, { mid: 'm0', swipe: 0 }).length, 0);
  assert.equal(storyCards(a, swiped, { mid: 'm1', swipe: 1 }).length, 0);
});

test('撤掉、从手机里删掉的不显示卡片', () => {
  const { a, acc } = seed();
  const r = applyProposals(a, [{ type: 'sq.post', origin: 'extracted', actor: acc, content: { text: '有没有人一起刷题' } }] as never, ctx(reply));
  assert.equal(storyCards(a, chat, m1).length, 1);
  a.deletedEvents.push(r[0]!.eventId!);
  assert.equal(storyCards(a, chat, m1).length, 0);
});

test('卡片放在正文里原来那一段：一段基本就是帖子原文时换成卡片，前后有别的叙述时放在那一段后面', () => {
  const runs = ['晚自习突然停电了。', '她刷到林澈刚发的广场：', '“停电了，作业写不了（笑）”', '', '她笑出了声，顺手点了个赞。'];
  const places = placeCards(runs, [{ match: ['停电了，作业写不了（笑）'] }]);
  assert.deepEqual(places, [{ card: 0, start: 2, end: 2, replace: true }]);
  const mixed = ['她刷到林澈刚发的广场说“停电了，作业写不了（笑）”，忍不住笑出了声，顺手点了个赞，又往下翻了好久。'];
  assert.deepEqual(placeCards(mixed, [{ match: ['停电了，作业写不了（笑）'] }]), [{ card: 0, start: 0, end: 0, replace: false }]);
  // 找不到原文：不放（界面放在这一楼末尾）
  assert.deepEqual(placeCards(runs, [{ match: ['完全没出现的话'] }]), []);
});

test('热搜列表：连着几行（中间夹着“热搜榜：”和空行）合成一块换成一张榜；随口提到的同一个词不算', () => {
  const runs = ['她点开热搜。', '热搜榜：', '1. #青川高中停电# 爆', '', '2. #全省降温# 新', '同桌说青川高中停电这事已经传遍了，大家都在讨论明天会不会照常上课。'];
  const places = placeCards(runs, [{ match: ['青川高中停电', '全省降温'] }]);
  assert.deepEqual(places, [{ card: 0, start: 2, end: 4, replace: true }]);
  assert.ok(leftoverLen(runs[5]!, '青川高中停电') > 16);
  // 一段只归一张卡
  const two = placeCards(['“同一句话”', '“同一句话”'], [{ match: ['同一句话'] }, { match: ['同一句话'] }]);
  assert.deepEqual(two.map(p => p.start), [0, 1]);
});

test('通话、信、小游戏也做成卡片；刷新出来的、手机上的操作不算（只看这一楼正文后收进来的）', () => {
  const { a, lin } = seed();
  applyProposals(a, [
    { type: 'call.log', origin: 'extracted', actor: lin.id, with: 'user', call: 'voice', result: 'missed', summary: '下课前打来两次', voicemail: '看到回我' },
    { type: 'game.result', origin: 'extracted', with: lin.id, game: '五子棋', result: '你赢了' },
  ] as never, ctx(reply));
  const kinds = storyCards(a, chat, m1).map(c => c.kind);
  assert.ok(kinds.includes('call'), `应有通话卡片：${kinds.join(',')}`);
  const call = storyCards(a, chat, m1).find(c => c.kind === 'call') as Extract<ReturnType<typeof storyCards>[number], { kind: 'call' }>;
  assert.equal(call.name, '林澈');
  assert.equal(call.result, '未接');
  assert.equal(call.outgoing, false);
  assert.equal(call.voicemail, '看到回我');
  const game = storyCards(a, chat, m1).find(c => c.kind === 'game') as Extract<ReturnType<typeof storyCards>[number], { kind: 'game' }>;
  assert.equal(game.name, '五子棋');
  assert.equal(game.with, '林澈');
});

test('正文里一次写了好几条热搜、没写热度：按正文里的先后排（第一条最热）', () => {
  const { a } = seed();
  applyProposals(a, [{ type: 'sq.trend', origin: 'extracted', topics: [{ tag: '青川高中停电' }, { tag: '全省降温' }] }] as never, ctx(reply));
  assert.deepEqual(squareState(a, chat).trends.map(t => t.tag), ['青川高中停电', '全省降温', '月考', '降温']);
  const t = storyCards(a, chat, m1)[0] as Extract<ReturnType<typeof storyCards>[number], { kind: 'sq.trend' }>;
  assert.deepEqual(t.items.map(i => [i.rank, i.tag]), [[1, '青川高中停电'], [2, '全省降温']]);
});
