import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, strangerThread, userAddContact, userCreatePerson, userDeleteMessage, userRevokeEvents, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import { Coordinator, type Generator } from '../src/core/coordinator.ts';
import { deletedSeenBy, peekKnownBy, seenBeforeDelete, storyDeletable, userPeek, userStoryDelete } from '../src/core/knowing.ts';
import { momentStates, userComment, userPostMoment, userToggleLike } from '../src/core/social.ts';
import { squareState, userSqPost } from '../src/core/square.ts';
import { chatLineProposals } from '../src/core/storychat.ts';
import { chatLines } from '../src/core/storytext.ts';
import { Store } from '../src/core/store.ts';
import { personGuard } from '../src/core/style.ts';
import { convList, convMessages } from '../src/core/views.ts';
import { addedWords } from '../src/core/genlog.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource = op, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

function setup() {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同学' }) as Person;
  const zhou = userCreatePerson(a, { name: '周遥', summary: '室友' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userAddContact(a, ctx(), 'c2', zhou.id);
  return { a, lin, zhou };
}

// ---------- 1. 正文里的陌生人消息 ----------

test('正文里不是联系人的人发来短信：照记进陌生人，可以回，存为联系人后变成普通对话', () => {
  const { a } = setup();
  const stranger = userCreatePerson(a, { name: '快递员', summary: '送快递的' }) as Person;
  const r = applyProposals(a, [{ ref: 'm1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: stranger.id, to: 'user', via: 'sms', number: '138 0000 1234', content: { text: '您的快递放在门卫了' } }], ctx(reply));
  assert.equal(r[0]!.outcome, 'committed');
  assert.ok(strangerThread(a, chat, stranger.id));
  const c = convList(a, chat).find(x => x.key === stranger.id)!;
  assert.equal(c.stranger, true);
  assert.equal(c.title, '138 0000 1234');
  assert.equal(c.last?.sms, true);
  assert.equal(convMessages(a, chat, c.conv.id)[0]!.sms, true);
  // 人物不能凭空主动找一个陌生人，但已经在陌生人对话里聊上了可以接着回
  const lone = userCreatePerson(a, { name: '路人', summary: '' }) as Person;
  assert.equal(applyProposals(a, [{ type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lone.id, to: 'user', content: { text: '在吗' } }], ctx(reply))[0]!.outcome, 'rejected');
  // 你可以回陌生人（回的也是短信）
  const sent = userSendDm(a, ctx(), 'o1', stranger.id, '好的谢谢');
  assert.ok(sent.ok);
  assert.equal(a.events.find(e => e.id === (sent as { eventId: string }).eventId)!.payload.via, 'sms');
  assert.equal(applyProposals(a, [{ type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: stranger.id, to: 'user', content: { text: '不客气' } }], ctx(reply))[0]!.outcome, 'committed');
  // 但不能主动给一个陌生人发
  assert.equal(userSendDm(a, ctx(), 'o2', lone.id, '你好').ok, false);
  userAddContact(a, ctx(), 'c9', stranger.id);
  assert.equal(convList(a, chat).find(x => x.key === stranger.id)!.stranger, undefined);
});

test('正文里刚出场的人：先建人物再记消息，一批可以建好几个', () => {
  const { a } = setup();
  const r = applyProposals(
    a,
    [
      { ref: 'n1', type: 'person.create', kind: 'new', origin: 'extracted', person: { name: '陈老师', summary: '班主任' } },
      { ref: 'n2', type: 'person.create', kind: 'new', origin: 'extracted', person: { name: '房东', summary: '' } },
      { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: '$n1', to: 'user', content: { text: '明天交表' } },
      { ref: 'm2', type: 'dm.send', kind: 'new', origin: 'extracted', actor: '$n2', to: 'user', via: 'sms', content: { text: '房租该交了' } },
    ],
    ctx(reply),
  );
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed', 'committed', 'committed']);
  assert.equal(convList(a, chat).filter(c => c.stranger).length, 2);
  // 人物自己“生成”新人仍然一批一个
  const g = applyProposals(a, [{ ref: 'x', type: 'person.create', kind: 'new', origin: 'npc_initiative', person: { name: '甲' } }, { ref: 'y', type: 'person.create', kind: 'new', origin: 'npc_initiative', person: { name: '乙' } }], ctx(reply));
  assert.deepEqual(g.map(x => x.outcome), ['committed', 'rejected']);
});

test('固定格式的聊天行：短信类型、不认识的发送者自动建人物', () => {
  const { a } = setup();
  const lines = chatLines('[短信|13900001111|{{user}}|今晚的快递到了吗]\n[消息|林澈|{{user}}|在吗]', []);
  assert.equal(lines.length, 2);
  const props = chatLineProposals(a, chat, lines, { user: '我', char: '林澈' });
  const r = applyProposals(a, props, { ...ctx(reply), limits: { ...DEFAULT_LIMITS, maxMessages: 30 } });
  assert.ok(r.every(x => x.outcome === 'committed'), JSON.stringify(r));
  const s = convList(a, chat).find(c => c.stranger)!;
  assert.equal(s.title, '13900001111');
  assert.equal(s.last?.sms, true);
});

test('提取结果“过期”（聊天重新载入）：那一楼没重新生成就照样收下；重新生成了才丢', async () => {
  const { a, lin } = setup();
  const out = `<stphone_update>${JSON.stringify({ v: 1, proposals: [{ ref: 'm', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin.id, to: 'user', content: { text: '到家了' } }] })}</stphone_update>`;
  let release!: () => void;
  const gate = new Promise<void>(r => (release = r));
  const gen: Generator = { async generate() { await gate; return out; } };
  let cur: ChatView = chat;
  const old = new Store('k', a, { save: async () => {} });
  const fresh = new Store('k', structuredClone(a) as Archive, { save: async () => {} });
  const co = new Coordinator(old, gen, () => cur, { currentStore: () => fresh });
  const spec = { input: { mode: 'reply' as const, charName: 'c', userName: 'u', lore: '', recentStory: [] }, source: reply };
  const p = co.submit(spec);
  old.dispose(); // 聊天重新载入：旧存档作废
  release();
  const r = await p;
  assert.equal(r.status, 'done');
  assert.equal(convList(fresh.state, chat)[0]?.last?.text, '到家了');
  // 那一楼被重新生成了（换了 swipe）：丢掉
  const old2 = new Store('k', a, { save: async () => {} });
  const fresh2 = new Store('k', structuredClone(a) as Archive, { save: async () => {} });
  const co2 = new Coordinator(old2, { generate: async () => out }, () => cur, { currentStore: () => fresh2 });
  cur = { messages: [{ mid: 'm0', swipe: 1, isUser: false, isSystem: false, text: '' }] };
  old2.dispose();
  assert.equal((await co2.submit(spec)).status, 'stale');
});

test('新增 X 条：说清楚是什么', () => {
  assert.equal(addedWords([{ type: 'dm.send', outcome: 'committed' }, { type: 'dm.send', outcome: 'committed' }, { type: 'moment.post', outcome: 'committed' }, { type: 'clock.set', outcome: 'committed' }, { type: 'dm.send', outcome: 'rejected' }]), '2 条私聊消息、1 条朋友圈');
});

test('提示词：陌生人、短信、瞄到的规则在正文后更新里', () => {
  const { a } = setup();
  const p = buildUpdatePrompt(a, chat, { mode: 'reply', charName: 'c', userName: 'u', lore: '', recentStory: [], replyText: 'x' });
  assert.match(p.system, /陌生人/);
  assert.match(p.system, /"via":"sms"/);
  assert.match(p.system, /"type":"peek"/);
  const q = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [] });
  assert.doesNotMatch(q.system, /"type":"peek"/);
});

// ---------- 2. 三种删除 ----------

test('只从我手机里删：剧情里还在，人物照样看得到、能互动', () => {
  const { a, lin } = setup();
  const r = userPostMoment(a, ctx(), 'p1', '今天的晚霞', '', 'all') as { eventId: string };
  assert.ok(userDeleteMessage(a, r.eventId));
  assert.equal(momentStates(a, chat).length, 0);
  assert.equal(momentStates(a, chat, { story: true }).length, 1);
  const like = applyProposals(a, [{ type: 'moment.like', origin: 'npc_initiative', actor: lin.id, post: r.eventId }], ctx(reply));
  assert.equal(like[0]!.outcome, 'committed');
});

test('删帖：别人从此看不到；点过赞、评论过的一定看过；正文会知道', () => {
  const { a, lin, zhou } = setup();
  const r = userPostMoment(a, ctx(), 'p1', '有点想家', '', 'all') as { eventId: string };
  applyProposals(a, [{ type: 'moment.like', origin: 'npc_initiative', actor: lin.id, post: r.eventId }], ctx(reply));
  assert.ok(storyDeletable(a, chat, r.eventId).ok);
  const seen = seenBeforeDelete(a, chat, a.events.find(e => e.id === r.eventId)!, 'moment');
  assert.ok(seen.sure.includes(lin.id));
  const d = userStoryDelete(a, ctx(), 'd1', r.eventId);
  assert.ok(d.ok);
  assert.equal(momentStates(a, chat, { story: true }).length, 0);
  assert.equal(storyDeletable(a, chat, r.eventId).ok, false);
  // 删了以后人物不能再点赞评论
  assert.equal(applyProposals(a, [{ type: 'moment.comment', origin: 'npc_initiative', actor: zhou.id, post: r.eventId, content: { text: '怎么了' } }], ctx(reply))[0]!.outcome, 'rejected');
  // 看过的人记得
  assert.match(deletedSeenBy(a, chat, lin.id), /有点想家/);
  assert.match(personGuard(a, chat, a.people[lin.id]!), /后来被\{\{user\}\}删掉的/);
  // 交给正文一次
  const inj = buildInjection(a, chat);
  assert.match(inj.text, /删掉了自己的一条朋友圈/);
  assert.match(inj.text, /林澈/);
  // 当没发生过：撤销删帖事件就回来了
  userRevokeEvents(a, chat, [(d as { eventId: string }).eventId]);
  assert.equal(momentStates(a, chat).length, 1);
});

test('删评论、删广场帖子', () => {
  const { a, lin } = setup();
  const post = applyProposals(a, [{ ref: 'p', type: 'moment.post', origin: 'npc_initiative', actor: lin.id, content: { text: '新买的相机' } }], ctx(reply))[0]!;
  const c = userComment(a, ctx(), 'k1', post.eventId!, '好看！') as { eventId: string };
  assert.ok(userStoryDelete(a, ctx(), 'd1', c.eventId).ok);
  assert.equal(momentStates(a, chat)[0]!.comments.length, 0);
  // 动态的主人收到过评论通知，一定看过
  assert.match(deletedSeenBy(a, chat, lin.id), /朋友圈评论「好看！」/);
  a.sqMe = { handle: 'me', name: '小号' };
  const sp = userSqPost(a, ctx(), 's1', { text: '随便发发' }) as { eventId: string };
  assert.ok(userStoryDelete(a, ctx(), 'd2', sp.eventId).ok);
  assert.equal(squareState(a, chat, { story: true }).posts.has(sp.eventId), false);
});

test('正文里提取来的帖子删掉以后，再提取一次不会冒出来', () => {
  const { a } = setup();
  a.sqMe = { handle: 'me', name: '小号' };
  const once = () => applyProposals(a, [{ type: 'sq.post', origin: 'extracted', actor: 'user', content: { text: '今天也好累' } }], ctx(reply))[0]!;
  const r = once();
  assert.equal(r.outcome, 'committed');
  assert.ok(userDeleteMessage(a, r.eventId!));
  assert.equal(once().outcome, 'noop');
  assert.equal(squareState(a, chat).posts.size, 0);
  // 删帖（剧情里删）也能删
  const m = applyProposals(a, [{ type: 'moment.post', origin: 'extracted', actor: 'user', content: { text: '下雨了' } }], ctx(reply, { storyText: '发朋友圈说下雨了' }))[0]!;
  assert.ok(userStoryDelete(a, ctx(), 'd', m.eventId!).ok);
  assert.equal(applyProposals(a, [{ type: 'moment.post', origin: 'extracted', actor: 'user', content: { text: '下雨了' } }], ctx(reply))[0]!.outcome, 'noop');
});

test('通话记录也能只从手机删、进回收站', () => {
  const { a, lin } = setup();
  const r = applyProposals(a, [{ type: 'call.log', origin: 'extracted', actor: lin.id, with: 'user', summary: '约了周末' } as never], ctx(reply))[0]!;
  assert.equal(r.outcome, 'committed');
  assert.ok(userDeleteMessage(a, r.eventId!));
  assert.equal(a.trash?.at(-1)?.kind, '通话记录');
});

// ---------- 3. 瞄到一眼 ----------

test('瞄到一眼：只知道那几个字，写进 TA 的资料和给正文的内容', () => {
  const { a, lin, zhou } = setup();
  const r = applyProposals(a, [{ type: 'peek', origin: 'extracted', actor: zhou.id, from: lin.id, how: '瞄到通知', content: { text: '今晚别告诉她' } }], ctx(reply));
  assert.equal(r[0]!.outcome, 'committed');
  // 人物主动“瞄到”不算
  assert.equal(applyProposals(a, [{ type: 'peek', origin: 'npc_initiative', actor: zhou.id, content: { text: 'x' } }], ctx(reply))[0]!.outcome, 'rejected');
  const line = peekKnownBy(a, chat, zhou.id);
  assert.match(line, /林澈发来的“今晚别告诉她”/);
  assert.match(line, /不知道前因后果/);
  assert.equal(peekKnownBy(a, chat, lin.id), '');
  assert.match(personGuard(a, chat, a.people[zhou.id]!, { budget: 1400 }), /今晚别告诉她/);
  // 广场（公开场合）不带
  assert.doesNotMatch(personGuard(a, chat, a.people[zhou.id]!, { budget: 1400, publicOnly: true }), /今晚别告诉她/);
  const inj = buildInjection(a, chat);
  assert.match(inj.text, /只知道看到、听到的那几个字/);
  assert.match(inj.text, /周遥（瞄到通知）看到了/);
  // 手动记一笔（长按消息 → 被人看到）
  assert.ok(userPeek(a, ctx(), 'pk', lin.id, '你到底怎么想的', 'user', '偷看手机').ok);
  assert.match(peekKnownBy(a, chat, lin.id), /\{\{user\}\}发出的“你到底怎么想的”/);
});

test('like 后取消再删帖：只看现在的点赞', () => {
  const { a } = setup();
  const r = userPostMoment(a, ctx(), 'p1', 'x', '', 'all') as { eventId: string };
  userToggleLike(a, ctx(), 'l1', r.eventId);
  assert.ok(userStoryDelete(a, ctx(), 'd', r.eventId).ok);
});
