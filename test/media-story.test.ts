// 任务 2.6：正文里写到的歌、书、小游戏收进手机
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import { gameKindOf, mediaMentioned, storyGames } from '../src/core/story-media.ts';
import type { Archive, EventSource, Person, ShareContent } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }, { mid: 'm1', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const swiped: ChatView = { messages: [chat.messages[0]!, { ...chat.messages[1]!, swipe: 1 }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm1', swipe: 0 } };
const ctx = (source: EventSource = op, now = 1): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now });

function setup(): { a: Archive; lin: Person } {
  const a = createArchive('media');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  return { a, lin };
}

const shareOf = (a: Archive, id: string) => a.events.find(e => e.id === id)!.payload.share as ShareContent;

test('正文里人物发来的歌和书：卡片保持歌、书的样子（不变成普通链接），没有实物也能看介绍', () => {
  const { a, lin } = setup();
  const r = applyProposals(
    a,
    [
      { type: 'dm.send', origin: 'extracted', actor: lin.id, to: 'user', content: { share: { source: 'music', title: '海边的风', author: '晚潮乐队', desc: '他说副歌像下雨' } } },
      { type: 'dm.send', origin: 'extracted', actor: lin.id, to: 'user', content: { share: { source: 'book', title: '《雾港旧事》', desc: '第三章那段' } } },
      { type: 'dm.send', origin: 'extracted', actor: lin.id, to: 'user', content: { share: { source: 'music', ref: 'track_not_here', title: '不存在的歌' } } },
    ] as never,
    ctx(reply),
  );
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed', 'committed']);
  const song = shareOf(a, r[0]!.eventId!);
  assert.equal(song.source, 'music');
  assert.equal(song.title, '《海边的风》 - 晚潮乐队');
  assert.equal(song.author, '晚潮乐队');
  assert.equal(song.ref, undefined, '没有实物就没有 ref，点开看介绍');
  const book = shareOf(a, r[1]!.eventId!);
  assert.equal(book.source, 'book');
  assert.equal(book.title, '《雾港旧事》', '已经有书名号就不再加');
  const miss = shareOf(a, r[2]!.eventId!);
  assert.equal(miss.source, 'music');
  assert.equal(miss.ref, undefined, '找不到的 ref 不留着（免得点开去放一首不存在的歌）');
});

test('游戏名认得游园会里的就用那个游戏，认不得的留名字', () => {
  assert.equal(gameKindOf('五子棋'), 'gomoku');
  assert.equal(gameKindOf('飞花令'), 'chain');
  assert.equal(gameKindOf('真心话'), 'truth');
  assert.equal(gameKindOf('gomoku'), 'gomoku');
  assert.equal(gameKindOf('王国保卫战'), undefined);
});

test('正文里的对局结果：记进游园会（标正文里），同一局只记一次，换个回复就没了；不再当新事给正文', () => {
  const { a, lin } = setup();
  const p = { type: 'game.result', origin: 'extracted', with: lin.id, game: '五子棋', result: '{{user}}赢了', highlight: '最后一步堵住了他的活四' };
  assert.equal(applyProposals(a, [p] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [{ ...p, result: '你赢了他' }] as never, ctx(reply, 2))[0]!.outcome, 'noop', '同一局只记一次');
  const g = storyGames(a, chat);
  assert.equal(g.length, 1);
  assert.equal(g[0]!.name, '五子棋');
  assert.equal(g[0]!.with, lin.id);
  assert.equal(g[0]!.highlight, '最后一步堵住了他的活四');
  const ev = a.events.find(e => e.type === 'game.result')!;
  assert.equal(ev.payload.kind, 'gomoku');
  // 另一个游戏是另一局
  assert.equal(applyProposals(a, [{ ...p, game: '王国保卫战', result: '一起通关了' }] as never, ctx(reply, 3))[0]!.outcome, 'committed');
  assert.equal(storyGames(a, chat)[0]!.name, '王国保卫战');
  // 正文里本来就写了，不当成“新发生的互动”再给正文一遍
  assert.doesNotMatch(buildInjection(a, chat).text, /玩了五子棋/);
  // 换了个回复：都不算了
  assert.equal(storyGames(a, swiped).length, 0);
});

test('game.result 只收正文里写明的；不认识的人、没写结果的要补', () => {
  const { a, lin } = setup();
  assert.equal(applyProposals(a, [{ type: 'game.result', origin: 'npc_initiative', with: lin.id, game: '五子棋', result: '赢了' }] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ type: 'game.result', origin: 'extracted', with: lin.id, game: '五子棋', result: '赢了' }] as never, ctx(op))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ type: 'game.result', origin: 'extracted', with: 'p_nobody', game: '五子棋', result: '赢了' }] as never, ctx(reply))[0]!.outcome, 'needs_info');
  assert.equal(applyProposals(a, [{ type: 'game.result', origin: 'extracted', with: lin.id, game: '五子棋' }] as never, ctx(reply))[0]!.outcome, 'needs_info');
});

test('正文后更新的提示词：正文提到歌、书名、游戏时才带 game.result 那条', () => {
  const { a } = setup();
  const input = { mode: 'reply' as const, charName: 'c', userName: '小雨', lore: '', recentStory: [], userInput: '', replyText: '他把耳机递过来。' };
  assert.doesNotMatch(buildUpdatePrompt(a, chat, input).system, /game\.result/);
  assert.match(buildUpdatePrompt(a, chat, { ...input, replyText: '他在手机上和你下了一盘五子棋。' }).system, /game\.result/);
  assert.match(buildUpdatePrompt(a, chat, { ...input, replyText: '他发来一首《海边的风》。' }).system, /source 写 music 或 book/);
  assert.doesNotMatch(buildUpdatePrompt(a, chat, { ...input, mode: 'refresh', replyText: '五子棋' }).system, /game\.result/);
  assert.ok(mediaMentioned('开黑'));
  assert.ok(!mediaMentioned('今天下雨了'));
});
