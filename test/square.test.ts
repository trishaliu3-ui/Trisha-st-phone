import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { buildInjection } from '../src/core/context.ts';
import { buildSquarePrompt } from '../src/core/square-prompt.ts';
import { likeCount, squareState, tagsOf, userSqDm, userSqFollow, userSqPost, userSqToggle } from '../src/core/square.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const genSrc: EventSource = { kind: 'refresh', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource = opSrc, c: ChatView = chat): ApplyContext => ({ chat: c, source, limits: DEFAULT_LIMITS, now: 1 });

function seed() {
  const a = createArchive('i');
  a.sqMe = { name: '夜猫子', handle: 'night_owl' };
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  const res = applyProposals(
    a,
    [
      { ref: 'a1', type: 'sq.account', account: { handle: 'sleepy_k', name: '困困', bio: '高三在逃', lang: 'zh', followers: 230 } } as any,
      { ref: 'a2', type: 'sq.account', account: { handle: 'emmalol', name: 'emma', lang: 'en', region: '美国', followers: 1200 } } as any,
      { ref: 'a3', type: 'sq.account', account: { handle: 'linche', name: 'LC', lang: 'zh', person: lin.id, open: false } } as any,
      { ref: 'p1', type: 'sq.post', actor: '$a1', content: { text: '#月考# 数学好难' }, ago: 30, likes: 5 },
      { ref: 'p2', type: 'sq.post', actor: '$a2', content: { text: 'ngl this is wild lol', trans: '说真的这也太离谱了哈哈' }, lang: 'en', quote: '$p1' } as any,
      { ref: 'p3', type: 'sq.post', actor: '$a1', content: { text: '楼上是谁' }, replyTo: '$p1' },
      { ref: 'x', type: 'sq.post', actor: 'user', content: { text: '替你发' } },
      { ref: 't', type: 'sq.trend', topics: [{ tag: '月考', heat: 12345, desc: '全省月考', story: true }] } as any,
    ],
    ctx(genSrc),
  );
  return { a, lin, res };
}

test('广场：账号、帖子、回复、引用、翻译、热搜；模型不能替玩家发帖', () => {
  const { a, lin, res } = seed();
  assert.deepEqual(res.map(r => r.outcome), ['committed', 'committed', 'committed', 'committed', 'committed', 'committed', 'rejected', 'committed']);
  const st = squareState(a, chat);
  assert.equal(st.accounts.size, 3);
  const lc = [...st.accounts.values()].find(x => x.handle === 'linche')!;
  assert.equal(lc.person, lin.id);
  const [p1] = [...st.posts.values()];
  assert.equal(p1!.replies.length, 1);
  assert.equal(p1!.quotes.length, 1);
  assert.deepEqual(p1!.tags, ['月考']);
  assert.equal(likeCount(p1!), 5);
  const p2 = [...st.posts.values()].find(p => p.lang === 'en')!;
  assert.equal(p2.trans, '说真的这也太离谱了哈哈');
  assert.equal(st.feed.length, 2); // 回复不进时间线
  assert.equal(st.trends[0]!.tag, '月考');
  // 同一个人不能有两个账号；用户名重复视为同一账号
  const again = applyProposals(a, [{ ref: 'b', type: 'sq.account', account: { handle: 'LINCHE', name: 'x' } } as any, { ref: 'c', type: 'sq.account', account: { handle: 'other', name: 'y', person: lin.id } } as any], ctx(genSrc));
  assert.deepEqual(again.map(r => r.outcome), ['noop', 'rejected']);
});

test('广场：玩家发帖、点赞、转发、关注、私信与通知', () => {
  const { a } = seed();
  let st = squareState(a, chat);
  const k = [...st.accounts.values()].find(x => x.handle === 'sleepy_k')!.id;
  const p1 = [...st.posts.keys()][0]!;
  const mine = userSqPost(a, ctx(), 'o1', { text: '今天的 #月考# 我裂开了' });
  assert.ok(mine.ok);
  assert.ok(userSqToggle(a, ctx(), 'o2', 'like', p1).ok);
  assert.ok(userSqToggle(a, ctx(), 'o3', 'repost', p1).ok);
  assert.ok(userSqFollow(a, ctx(), 'o4', k, true).ok);
  assert.equal(userSqFollow(a, ctx(), 'o5', k, true).ok, false);
  assert.ok(userSqDm(a, ctx(), 'o6', k, '你也高三？').ok);
  st = squareState(a, chat);
  assert.equal(likeCount(st.posts.get(p1)!), 6);
  assert.ok(st.following.has(k));
  assert.equal(st.feed[0]!.by, 'user');
  // 路人回应玩家
  const mid = mine.ok ? mine.eventId : '';
  applyProposals(
    a,
    [
      { type: 'sq.like', actor: k, post: mid },
      { type: 'sq.post', actor: k, content: { text: '同裂' }, replyTo: mid },
      { type: 'sq.follow', actor: k, target: 'user' } as any,
      { type: 'sq.dm', actor: k, content: { text: '对啊 你哪个学校' } },
    ],
    ctx({ kind: 'phone_reply', requestId: 'q', anchor: { mid: 'm2', swipe: 0 } }),
  );
  st = squareState(a, chat);
  assert.deepEqual(st.notices.map(n => n.kind).sort(), ['dm', 'follow', 'like', 'reply']);
  assert.equal(st.dms.get(k)!.length, 2);
  assert.ok(st.followers.has(k));
  // 取消点赞
  userSqToggle(a, ctx(), 'o7', 'like', p1);
  assert.equal(likeCount(squareState(a, chat).posts.get(p1)!), 5);
  // 没有账号不能发帖
  const b = createArchive('j');
  assert.equal(userSqPost(b, ctx(), 'x', { text: 'hi' }).ok, false);
});

test('广场：跟着分支走；只把和玩家有关的交给正文', () => {
  const { a } = seed();
  const st = squareState(a, chat);
  const k = [...st.accounts.values()].find(x => x.handle === 'sleepy_k')!.id;
  const lc = [...st.accounts.values()].find(x => x.handle === 'linche')!.id;
  userSqPost(a, ctx(), 'o1', { text: '晚安' });
  applyProposals(a, [{ type: 'sq.post', actor: lc, content: { text: '有人记得带伞吗' } }], ctx(genSrc));
  const inj = buildInjection(a, chat).text;
  assert.match(inj, /夜猫子/); // 玩家自己的帖子
  assert.match(inj, /林澈 的小号/); // 熟人的帖子
  assert.match(inj, /#月考#/); // 剧情相关热搜
  assert.doesNotMatch(inj, /ngl this is wild/); // 路人帖子不注入
  assert.doesNotMatch(inj, /数学好难/);
  // 换掉生成内容所在的那条回复：路人账号和帖子都消失
  const swiped = chatOf(['m0', 0], ['m1', 0], ['m2', 1]);
  const st2 = squareState(a, swiped);
  assert.equal(st2.accounts.has(k), false);
  assert.equal([...st2.posts.values()].length, 1);
  const prompt = buildSquarePrompt(a, chat, { mode: 'feed', charName: '林澈', userName: '小雨', lore: '', recentStory: [] });
  assert.match(prompt.system, /content\.trans/);
  assert.match(prompt.user, /夜猫子/);
  assert.match(prompt.user, /小号账号/);
  assert.deepEqual(tagsOf('#上海下雪了# 和 #snow 好冷'), ['上海下雪了', 'snow']);
});

test('广场隐私：屏蔽、保护帖子、私信权限、静音词', async () => {
  const { hiddenFor } = await import('../src/core/square.ts');
  const { a } = seed();
  let st = squareState(a, chat);
  const k = [...st.accounts.values()].find(x => x.handle === 'sleepy_k')!.id;
  const em = [...st.accounts.values()].find(x => x.handle === 'emmalol')!.id;
  const mine = userSqPost(a, ctx(), 'o1', { text: '晚安' });
  const mid = mine.ok ? mine.eventId : '';
  const rctx = ctx({ kind: 'phone_reply', requestId: 'q', anchor: { mid: 'm2', swipe: 0 } });
  // 屏蔽：不能互动、私信
  a.sqMe!.blocked = [k];
  let r = applyProposals(a, [{ type: 'sq.like', actor: k, post: mid }, { type: 'sq.dm', actor: k, content: { text: 'hi' } }, { type: 'sq.follow', actor: k, target: 'user' } as any], rctx);
  assert.deepEqual(r.map(x => x.outcome), ['rejected', 'rejected', 'rejected']);
  // 保护帖子：非关注者不能互动；关注者能赞不能转
  a.sqMe!.blocked = [];
  a.sqMe!.locked = true;
  r = applyProposals(a, [{ type: 'sq.like', actor: em, post: mid }], rctx);
  assert.equal(r[0]!.outcome, 'rejected');
  applyProposals(a, [{ type: 'sq.follow', actor: em, target: 'user' } as any], rctx);
  r = applyProposals(a, [{ type: 'sq.like', actor: em, post: mid }, { type: 'sq.repost', actor: em, post: mid }], rctx);
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'rejected']);
  // 私信：只收我关注的人
  a.sqMe!.dmFrom = 'following';
  r = applyProposals(a, [{ type: 'sq.dm', actor: em, content: { text: 'hey' } }], rctx);
  assert.equal(r[0]!.outcome, 'rejected');
  userSqFollow(a, ctx(), 'f1', em, true);
  r = applyProposals(a, [{ type: 'sq.dm', actor: em, content: { text: 'hey' } }], rctx);
  assert.equal(r[0]!.outcome, 'committed');
  // 静音词 / 静音账号
  st = squareState(a, chat);
  const p1 = [...st.posts.values()].find(p => p.text.includes('数学'))!;
  assert.equal(hiddenFor(a, p1), false);
  a.sqMe!.mutedWords = ['数学'];
  assert.equal(hiddenFor(a, p1), true);
  a.sqMe!.mutedWords = [];
  a.sqMe!.muted = [p1.author];
  assert.equal(hiddenFor(a, p1), true);
  // 玩家可以删除自己的帖子
  const { userDeleteMessage } = await import('../src/core/apply.ts');
  assert.ok(userDeleteMessage(a, mid));
  assert.equal(squareState(a, chat).posts.has(mid), false);
  // 提示词带上隐私和比例
  const pr = buildSquarePrompt(a, chat, { mode: 'feed', charName: 'c', userName: 'u', lore: '', recentStory: [], foreign: 'many', batch: 'small' });
  assert.match(pr.user, /帖子受保护/);
  assert.match(pr.user, /外国用户比较多/);
  assert.match(pr.user, /5~8/);
});
