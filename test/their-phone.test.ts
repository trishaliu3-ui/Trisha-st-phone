// 6.3 翻 TA 的手机：清洗、串台检查、只在这次请求时收、跟剧情回退、翻过后的资料行
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { userCreateGroup, userGroupSend } from '../src/core/social.ts';
import { personGuard } from '../src/core/style.ts';
import { absentTexts, buildTheirPhonePrompt, cleanTheirPhone, dropLeaks, latestSnoop, leakIndex, ownStuff, phoneOf, snoopLine, theirPhoneAllowed } from '../src/core/their-phone.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const reqSrc = (id = 'tp1'): EventSource => ({ kind: 'refresh', requestId: id, anchor: { mid: 'm2', swipe: 0 } });
const ctx = (extra: Partial<ApplyContext> = {}, source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

function setup(): { a: Archive; lin: Person; toby: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '话少的同桌' }) as Person;
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '隔壁班的转学生' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userAddContact(a, ctx(), 'c2', toby.id);
  const su = userCreatePerson(a, { name: '苏眠', summary: '社团学姐' }) as Person;
  userAddContact(a, ctx(), 'c3', su.id);
  setClock(a, ctx({}, { kind: 'reply', requestId: 'k', anchor: { mid: 'm0', swipe: 0 } }), { minutes: toMinutes('2026-05-01', '22:30')!, source: 'story' });
  userSendDm(a, ctx(), 'd1', lin.id, '明天的数学作业你写完了吗');
  userSendDm(a, ctx(), 'd2', toby.id, '周六一起去城南那家旧书店吧好不好');
  const g = userCreateGroup(a, ctx(), 'g1', '没有林澈的群', [toby.id, su.id]);
  if (g.ok) userGroupSend(a, ctx(), 'g2', a.events.find(e => e.id === g.eventId)!.payload.group as string, '这个群林澈不在里面说点秘密');
  return { a, lin, toby };
}

const phoneProp = (actor: string, phone: unknown) => ({ ref: 'p', type: 'their.phone', origin: 'npc_initiative' as const, actor, phone });

test('清洗：条数、字数、去重、分钟数', () => {
  const p = cleanTheirPhone({
    photos: ['窗外的雨', '窗外的雨！', '空教室', '1', '2', '3', '4', '5'],
    notes: [{ title: '周末', text: '洗衣服、买牛奶' }, '只有正文没有标题的备忘录'],
    searches: Array.from({ length: 12 }, (_, i) => `搜索${i}`),
    browse: 'not-array',
    cart: [{ name: '黑色帆布包' }],
    screen: [{ app: '音乐', minutes: '45分钟' }, { app: '游戏', minutes: 120 }, { app: '坏的', minutes: 0 }, { app: '超长', minutes: 99999 }],
  });
  assert.equal(p.photos.length, 6);
  assert.equal(p.photos.filter(x => x.startsWith('窗外的雨')).length, 1);
  assert.equal(p.notes[1]!.title, '只有正文没有标题的备');
  assert.equal(p.searches.length, 8);
  assert.deepEqual(p.browse, []);
  assert.deepEqual(p.cart, ['黑色帆布包']);
  assert.deepEqual(p.screen.map(s => [s.app, s.minutes]), [['超长', 1440], ['游戏', 120], ['音乐', 45]]);
});

test('串台检查：你和别人的私聊、TA 不在的群不会出现在 TA 手机上', () => {
  const { a, lin } = setup();
  const absent = absentTexts(a, chat, lin.id);
  assert.ok(absent.some(t => t.includes('旧书店')));
  assert.ok(absent.some(t => t.includes('秘密')));
  assert.ok(!absent.some(t => t.includes('数学作业'))); // 你和 TA 的私聊 TA 当然知道
  const { phone, dropped } = dropLeaks(cleanTheirPhone({ searches: ['城南那家旧书店吧', '数学作业答案', '旧书店'] }), leakIndex(absent));
  assert.equal(dropped, 1);
  assert.deepEqual(phone.searches, ['数学作业答案', '旧书店']); // 短于 8 个字的不算
});

test('只在这次请求就是翻这个人时收；串台的去掉；跟剧情回退；翻过后资料行多一句', () => {
  const { a, lin, toby } = setup();
  const good = { searches: ['怎么不动声色地关心一个人', '城南那家旧书店吧好不好'], notes: [{ title: '别看', text: '（上锁）' }], screen: [{ app: '音乐', minutes: 80 }] };
  // 平常的更新里出现：不收
  assert.equal(applyProposals(a, [phoneProp(lin.id, good)], ctx({}, reqSrc()))[0]!.outcome, 'rejected');
  // 请求翻的是林澈，模型写成托比：不收
  assert.equal(applyProposals(a, [phoneProp(toby.id, good)], ctx({ theirPhone: { person: lin.id, mode: 'secret' } }, reqSrc()))[0]!.outcome, 'rejected');
  // 都是串台：不收
  assert.equal(applyProposals(a, [phoneProp(lin.id, { searches: ['城南那家旧书店吧好不好'] })], ctx({ theirPhone: { person: lin.id, mode: 'secret' } }, reqSrc()))[0]!.outcome, 'rejected');
  const r = applyProposals(a, [phoneProp(lin.id, good), phoneProp(lin.id, good)], ctx({ theirPhone: { person: lin.id, mode: 'secret' } }, reqSrc()));
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'noop']);
  const e = latestSnoop(a, chat, lin.id)!;
  assert.equal(e.payload.day, '2026-05-01');
  assert.equal(e.payload.dropped, 1);
  assert.deepEqual(phoneOf(e).searches, ['怎么不动声色地关心一个人']);
  const sl = snoopLine(a, chat, lin.id);
  assert.match(sl, /偷偷翻过 TA 的手机/);
  assert.match(sl, /不动声色/);
  assert.match(personGuard(a, chat, lin, { budget: 1400 }), /偷偷翻过/);
  assert.doesNotMatch(personGuard(a, chat, lin, { budget: 1400, publicOnly: true }), /偷偷翻过/);
  assert.equal(snoopLine(a, chat, toby.id), '');
  // 换一个回复：这次翻手机作废
  const swiped = chatOf(['m0', 0], ['m1', 0], ['m2', 1]);
  assert.equal(latestSnoop(a, swiped, lin.id), undefined);
  // TA 给看的
  applyProposals(a, [phoneProp(lin.id, good)], ctx({ theirPhone: { person: lin.id, mode: 'shown' } }, reqSrc('tp2')));
  assert.match(snoopLine(a, chat, lin.id), /TA 给.*看过自己的手机/);
});

test('提示词：只带 TA 在场的资料；能不能翻', () => {
  const { a, lin } = setup();
  applyProposals(a, [{ ref: 'm', type: 'moment.post', origin: 'npc_initiative', actor: lin.id, content: { text: '今天的晚霞像橘子汽水' } }], ctx({}, reqSrc('mp')));
  assert.equal(ownStuff(a, chat, lin.id).moments.length, 1);
  assert.equal(ownStuff(a, chat, lin.id).dmCount, 1);
  const pr = buildTheirPhonePrompt(a, chat, lin.id, { userName: '小雨', charName: '旁白', lore: '', recentStory: [], mode: 'secret' });
  assert.match(pr.user, /数学作业/);
  assert.match(pr.user, /橘子汽水/);
  assert.doesNotMatch(pr.user, /旧书店/);
  assert.doesNotMatch(pr.user, /秘密/);
  assert.match(pr.user, /TA 不知道/);
  assert.match(pr.system, new RegExp(`"actor":"${lin.id}"`));
  assert.doesNotMatch(pr.system + pr.user, /\{\{user\}\}/);
  assert.equal(theirPhoneAllowed(a, lin.id, true, 'modern'), true);
  assert.equal(theirPhoneAllowed(a, lin.id, false, 'modern'), false);
  assert.equal(theirPhoneAllowed(a, lin.id, true, 'ancient'), false);
});
