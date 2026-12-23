import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildUpdatePrompt, updateSystem } from '../src/core/context.ts';
import { visibleMoments } from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { convMessages } from '../src/core/views.ts';
import { userRecall } from '../src/core/wechat.ts';
import { ackText, nextSlot, placeName, wallIdeas, wallPostText, WALL_RULE } from '../src/core/wall.ts';
import { dueWall, myWalls, nextWallIn, publishWall, submissions, userWallSubmit } from '../src/core/wall-due.ts';

const RULE = WALL_RULE.replaceAll('{{user}}', '小雨');
const chat: ChatView = { messages: ['m0', 'm1', 'm2'].map((mid, i) => ({ mid, swipe: 0, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const repSrc: EventSource = { kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm1' } };
const ctx = (source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });
const at = (d: string, t: string) => toMinutes(d, t)!;

function setup(time = '10:00'): { a: Archive; lin: Person; su: Person; wall: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const su = userCreatePerson(a, { name: '苏晚', summary: '' }) as Person;
  const idea = wallIdeas('school-cn', '南江一中的学生')[0]!;
  const wall = userCreatePerson(a, { name: idea.name, summary: idea.summary, wall: { kind: idea.kind } }) as Person;
  for (const [i, p] of [lin, su, wall].entries()) userAddContact(a, ctx(), `c${i}`, p.id);
  setClock(a, ctx(), { minutes: at('2026-03-09', time), source: 'story' });
  return { a, lin, su, wall };
}

test('纯逻辑：认学校名、建议的墙、发墙时间、文字', () => {
  assert.equal(placeName('林澈在南江一中读高二，南江一中的食堂很难吃', 'school-cn'), '南江一中');
  assert.equal(placeName('Toby goes to Hawthorne Academy. Hawthorne Academy is old.', 'school-west'), 'Hawthorne Academy');
  assert.equal(placeName('这所大学很大', 'college-cn'), null);
  assert.deepEqual(wallIdeas('school-cn', '南江一中').map(x => x.name), ['南江一中表白墙', '南江一中二手墙', '南江一中失物招领']);
  assert.deepEqual(wallIdeas('school-west', 'Hawthorne Academy').map(x => x.name), ['Hawthorne Academy Confessions', 'Hawthorne Academy Buy & Sell', 'Hawthorne Academy Lost & Found']);
  assert.equal(wallIdeas('ancient', '').length, 0);
  assert.equal(wallIdeas('plain', '')[0]!.name, '同城表白墙');
  const d = at('2026-03-09', '00:00');
  assert.equal(nextSlot(d + 600), d + 720); // 10:00 → 12:00
  assert.equal(nextSlot(d + 710), d + 1260); // 11:50 不够 20 分钟 → 21:00
  assert.equal(nextSlot(d + 1250), d + 1440 + 720); // 20:50 → 明天 12:00
  assert.equal(wallPostText('confess', ' 喜欢三班靠窗的那个男生 ', true, '小雨'), '【匿名投稿】喜欢三班靠窗的那个男生');
  assert.equal(wallPostText('confess', '谢谢那天借我伞的人', false, '小雨'), '【投稿】谢谢那天借我伞的人\n——小雨');
  assert.equal(wallPostText('lost', '捡到一张饭卡', true, ''), '【失物招领】捡到一张饭卡');
  assert.equal(ackText('confess', d + 1260, d + 1250, true), '收到～匿名投稿已排进今天 21:00 那一批，不会透露投稿人');
  assert.match(ackText('market', d + 1440 + 720, d + 1250, true), /明天 12:00/);
});

test('投稿：墙自动回复，到点发朋友圈，只发一次；撤回的不发', () => {
  const { a, wall } = setup('10:00');
  const r = userWallSubmit(a, ctx(), 'w1', wall.id, '喜欢三班靠窗的那个男生', true, '小雨');
  assert.ok(r.ok);
  const msgs = convMessages(a, chat, `dm_${wall.id}`);
  assert.deepEqual(msgs.map(m => m.text), ['喜欢三班靠窗的那个男生', '收到～匿名投稿已排进今天 12:00 那一批，不会透露投稿人']);
  assert.equal(submissions(a, chat).length, 1);
  assert.equal(nextWallIn(a, chat), 119); // 你发的消息让剧情时间走了 1 分钟
  assert.equal(dueWall(a, chat).length, 0);
  assert.equal(publishWall(a, ctx()).length, 0);
  // 第二条：投完就撤回
  const r2 = userWallSubmit(a, ctx(), 'w2', wall.id, '算了不说了', true, '小雨');
  assert.ok(r2.ok);
  assert.ok(userRecall(a, ctx(), 'rc', r2.ok ? r2.eventId : '').ok);
  setClock(a, ctx(), { minutes: at('2026-03-09', '12:01'), source: 'story' });
  const made = publishWall(a, ctx());
  assert.equal(made.length, 1);
  assert.equal(made[0]!.actor, wall.id);
  assert.equal(made[0]!.payload.text, '【匿名投稿】喜欢三班靠窗的那个男生');
  assert.equal(publishWall(a, ctx()).length, 0);
  assert.equal(nextWallIn(a, chat), null);
  // 朋友圈里看得到，墙发的
  assert.ok(visibleMoments(a, chat).some(m => m.actor === wall.id && m.text.includes('三班靠窗')));
  // 重复的 opId 不再投一次
  assert.ok(userWallSubmit(a, ctx(), 'w1', wall.id, '喜欢三班靠窗的那个男生', true, '小雨').ok);
  assert.equal(submissions(a, chat).length, 2);
});

test('给模型的：墙标成公共账号，投稿人只有你知道，私聊不给模型，有墙才带规则', () => {
  const { a, wall } = setup('10:00');
  const none = createArchive('x');
  const p0 = buildUpdatePrompt(none, chat, { mode: 'refresh', charName: 'c', userName: '小雨', lore: '', recentStory: [] });
  assert.ok(!p0.system.includes(RULE));
  userWallSubmit(a, ctx(), 'w1', wall.id, '喜欢三班靠窗的那个男生', true, '小雨');
  userWallSubmit(a, ctx(), 'w2', wall.id, '谢谢借我伞的人', false, '小雨');
  setClock(a, ctx(), { minutes: at('2026-03-09', '12:30'), source: 'story' });
  publishWall(a, ctx());
  const pr = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: '小雨', lore: '', recentStory: [] });
  assert.ok(pr.system.includes(RULE));
  assert.match(pr.user, new RegExp(`${wall.id}｜南江一中表白墙｜公共账号（表白墙，不是人物`));
  assert.match(pr.user, /【匿名投稿】喜欢三班靠窗的那个男生（小雨的匿名投稿：只有小雨自己知道/);
  assert.match(pr.user, /谢谢借我伞的人\n——小雨（小雨的署名投稿/);
  assert.ok(!pr.user.includes(`与 南江一中表白墙`));
  assert.ok(!pr.user.includes('不会透露投稿人'));
  // 只看私聊时（不带朋友圈）不带墙的规则
  const narrow = buildUpdatePrompt(a, chat, { mode: 'phone_reply', charName: 'c', userName: '小雨', lore: '', recentStory: [], scopePersonId: wall.id });
  assert.ok(!narrow.system.includes(RULE));
  assert.ok(updateSystem(new Set(['wall'])).includes('公共账号'));
  assert.equal(myWalls(a).length, 1);
});

test('模型那边：墙只能发墙上的动态、一批一条；人物可以在下面评论', () => {
  const { a, lin, wall } = setup('19:00');
  const r = applyProposals(a, [
    { ref: 'd1', type: 'dm.send', origin: 'npc_initiative', actor: wall.id, to: 'user', content: { text: '在吗' } },
    { ref: 'p1', type: 'moment.post', origin: 'npc_initiative', actor: wall.id, content: { text: '【匿名投稿】高二的篮球队长能不能别在走廊打球了' } },
    { ref: 'p2', type: 'moment.post', origin: 'npc_initiative', actor: wall.id, content: { text: '【闲置】九成新自行车' } },
  ], ctx(repSrc));
  assert.deepEqual(r.map(x => x.outcome), ['rejected', 'committed', 'rejected']);
  const post = r[1]!.eventId!;
  const c = applyProposals(a, [{ ref: 'c1', type: 'moment.comment', origin: 'npc_initiative', actor: lin.id, post, content: { text: '这说的不就是周屿' } }], ctx(repSrc));
  assert.equal(c[0]!.outcome, 'committed');
  const pr = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: '小雨', lore: '', recentStory: [] });
  assert.match(pr.user, /走廊打球了（墙上的投稿，投稿人是谁没人知道/);
});
