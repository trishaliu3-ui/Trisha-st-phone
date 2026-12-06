import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userDeleteMessage, type ApplyContext } from '../src/core/apply.ts';
import { buildInjection } from '../src/core/context.ts';
import {
  groupStates,
  parseAmount,
  userComment,
  userConfirmTransfer,
  userCreateGroup,
  userGroupSend,
  userInitWallet,
  userLeaveGroup,
  userPostMoment,
  userRespondTransfer,
  userSendTransfer,
  userToggleLike,
  visibleMoments,
  walletState,
} from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { convList, convMessages } from '../src/core/views.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const replySrc = (swipe = 0): EventSource => ({ kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe } });
const ctx = (source: EventSource = opSrc, c: ChatView = chat, userInput?: string): ApplyContext => ({ chat: c, source, limits: DEFAULT_LIMITS, now: 1, ...(userInput ? { userInput } : {}) });

function setup(): { a: Archive; lin: Person; su: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const su = userCreatePerson(a, { name: '苏晚', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userAddContact(a, ctx(), 'c2', su.id);
  return { a, lin, su };
}

test('金额解析严格：整数分，最多两位小数，必须大于 0', () => {
  assert.equal(parseAmount('12.5'), 1250);
  assert.equal(parseAmount('0.01'), 1);
  assert.equal(parseAmount('0'), null);
  assert.equal(parseAmount('1.234'), null);
  assert.equal(parseAmount('-3'), null);
  assert.equal(parseAmount('1e3'), null);
});

test('转账：余额不足拒绝；发出后冻结；对方收下后扣款；不能重复处理', () => {
  const { a, lin } = setup();
  assert.equal(userSendTransfer(a, ctx(), 't0', lin.id, '10', '').ok, false); // 未初始化
  assert.ok(userInitWallet(a, ctx(), 'w', '100', '¥').ok);
  assert.equal(userInitWallet(a, ctx(), 'w2', '500', '¥').ok, false); // 只能初始化一次
  assert.equal(userSendTransfer(a, ctx(), 't1', lin.id, '150', '').ok, false);
  const r = userSendTransfer(a, ctx(), 't2', lin.id, '60', '奶茶');
  assert.ok(r.ok);
  let w = walletState(a, chat);
  assert.deepEqual([w.balance, w.frozen, w.available], [10000, 6000, 4000]);
  assert.equal(userSendTransfer(a, ctx(), 't3', lin.id, '50', '').ok, false); // 冻结的钱不能再花
  const tid = String(a.events.find(e => e.type === 'transfer.send')!.payload.transfer);
  const res = applyProposals(a, [{ type: 'transfer.respond', actor: lin.id, transfer: tid, action: 'accept' }, { type: 'transfer.respond', actor: lin.id, transfer: tid, action: 'return' }], ctx(replySrc()));
  assert.deepEqual(res.map(x => x.outcome), ['committed', 'noop']);
  w = walletState(a, chat);
  assert.deepEqual([w.balance, w.frozen, w.available], [4000, 0, 4000]);
});

test('人物转账：需要原因、受单笔上限约束；玩家领取后才到账，且只能领一次', () => {
  const { a, lin } = setup();
  userInitWallet(a, ctx(), 'w', '0', '¥');
  const res = applyProposals(
    a,
    [
      { type: 'transfer.send', origin: 'npc_initiative', actor: lin.id, to: 'user', amount: 20 },
      { type: 'transfer.send', origin: 'npc_initiative', actor: lin.id, to: 'user', amount: 99999, basis: '离谱' },
      { type: 'transfer.send', origin: 'npc_initiative', actor: lin.id, to: 'user', amount: 20, basis: '还你奶茶钱' },
    ],
    ctx(replySrc()),
  );
  assert.deepEqual(res.map(x => x.outcome), ['rejected', 'rejected', 'committed']);
  assert.equal(walletState(a, chat).balance, 0);
  const tid = String(a.events.find(e => e.type === 'transfer.send' && e.status === 'committed')!.payload.transfer);
  assert.ok(userRespondTransfer(a, ctx(), 'a1', tid, 'accept').ok);
  assert.equal(userRespondTransfer(a, ctx(), 'a2', tid, 'accept').ok, false);
  assert.equal(walletState(a, chat).balance, 2000);
});

test('人物说“转给你了”不产生到账；正文里玩家的转账只能待确认，确认时校验余额', () => {
  const { a, lin } = setup();
  userInitWallet(a, ctx(), 'w', '30', '¥');
  applyProposals(a, [{ type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '我给你转了500' } }], ctx(replySrc()));
  assert.equal(walletState(a, chat).balance, 3000);
  const r = applyProposals(a, [{ type: 'transfer.send', origin: 'extracted', actor: 'user', to: lin.id, amount: 50 }], ctx(replySrc(), chat, '我给他转50'));
  assert.equal(r[0]?.outcome, 'needs_info');
  assert.equal(userConfirmTransfer(a, ctx(), r[0]!.eventId!).ok, false); // 余额不足
  assert.equal(walletState(a, chat).frozen, 0);
});

test('转账随回复切换失效，余额自动恢复', () => {
  const { a, lin } = setup();
  userInitWallet(a, ctx(), 'w', '0', '¥');
  applyProposals(a, [{ type: 'transfer.send', origin: 'npc_initiative', actor: lin.id, to: 'user', amount: 20, basis: 'x' }], ctx(replySrc(0)));
  const tid = String(a.events.find(e => e.type === 'transfer.send')!.payload.transfer);
  userRespondTransfer(a, ctx(), 'a', tid, 'accept');
  assert.equal(walletState(a, chat).balance, 2000);
  const swiped = chatOf(['m0', 0], ['m1', 0], ['m2', 1]);
  assert.equal(walletState(a, swiped).balance, 0);
});

test('群聊：建群、成员互相接话、退群后收不到新消息但保留历史', () => {
  const { a, lin, su } = setup();
  assert.equal(userCreateGroup(a, ctx(), 'g', '室友群', [lin.id]).ok, false);
  const g = userCreateGroup(a, ctx(), 'g', '室友群', [lin.id, su.id]);
  assert.ok(g.ok);
  const gid = [...groupStates(a, chat).keys()][0]!;
  userGroupSend(a, ctx(), 's1', gid, '今晚吃什么');
  const first = a.events.at(-1)!.id;
  const res = applyProposals(
    a,
    [
      { type: 'group.send', origin: 'npc_initiative', group: gid, actor: lin.id, content: { text: '火锅？' }, replyTo: first },
      { type: 'group.send', origin: 'npc_initiative', group: gid, actor: su.id, content: { text: '同意林澈' } },
      { type: 'group.send', origin: 'npc_initiative', group: gid, actor: 'p_stranger', content: { text: '我也来' } },
    ],
    ctx(replySrc()),
  );
  assert.deepEqual(res.map(x => x.outcome), ['committed', 'committed', 'rejected']);
  const conv = `grp_${gid}`;
  const msgs = convMessages(a, chat, conv);
  assert.equal(msgs.find(m => m.text === '火锅？')?.replyTo?.text, '今晚吃什么');
  userLeaveGroup(a, ctx(), 'l', gid);
  const after = applyProposals(a, [{ type: 'group.send', origin: 'npc_initiative', group: gid, actor: lin.id, content: { text: '人呢' } }], ctx(replySrc()));
  assert.equal(after[0]?.outcome, 'rejected');
  assert.equal(userGroupSend(a, ctx(), 's2', gid, 'hi').ok, false);
  assert.ok(convMessages(a, chat, conv).some(m => m.text === '今晚吃什么'));
  assert.ok(convList(a, chat).some(c => c.group?.id === gid));
});

test('朋友圈：私密动态别人不能互动；点赞去重；拉黑后看不到对方动态', () => {
  const { a, lin, su } = setup();
  userPostMoment(a, ctx(), 'p1', '放假了', '', 'all');
  const pub = a.events.at(-1)!.id;
  userPostMoment(a, ctx(), 'p2', '只给自己看', '', 'private');
  const priv = a.events.at(-1)!.id;
  const r = applyProposals(
    a,
    [
      { type: 'moment.like', actor: lin.id, post: pub },
      { type: 'moment.like', actor: lin.id, post: pub },
      { type: 'moment.comment', actor: su.id, post: pub, content: { text: '去哪玩' } },
      { type: 'moment.like', actor: lin.id, post: priv },
      { type: 'moment.like', actor: 'user', post: pub },
      { type: 'moment.post', actor: su.id, content: { text: '新裙子', image: '一条蓝色连衣裙' } },
    ],
    ctx(replySrc()),
  );
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'noop', 'committed', 'rejected', 'rejected', 'committed']);
  assert.ok(userToggleLike(a, ctx(), 'lk', pub).ok);
  assert.ok(userComment(a, ctx(), 'cm', pub, '海边！').ok);
  const feed = visibleMoments(a, chat);
  const mine = feed.find(m => m.id === pub)!;
  assert.deepEqual(mine.likes.sort(), [lin.id, 'user'].sort());
  assert.equal(mine.comments.length, 2);
  a.contacts[su.id]!.blocked = true;
  assert.ok(!visibleMoments(a, chat).some(m => m.actor === su.id));
});

test('注入包含群聊、转账和朋友圈的新事件；删除的群消息不作为历史原文', () => {
  const { a, lin, su } = setup();
  userInitWallet(a, ctx(), 'w', '100', '¥');
  userCreateGroup(a, ctx(), 'g', '室友群', [lin.id, su.id]);
  const gid = [...groupStates(a, chat).keys()][0]!;
  userGroupSend(a, ctx(), 's1', gid, '秘密计划');
  userSendTransfer(a, ctx(), 't', lin.id, '8', '');
  userPostMoment(a, ctx(), 'p', '晴天', '', 'all');
  const inj = buildInjection(a, chat);
  assert.match(inj.text, /室友群/);
  assert.match(inj.text, /¥8\.00/);
  assert.match(inj.text, /晴天/);
  const sendId = a.events.find(e => e.type === 'group.send')!.id;
  for (const e of a.events) e.countedBy = { mid: 'm2', swipe: 0 };
  assert.ok(userDeleteMessage(a, sendId));
  assert.doesNotMatch(buildInjection(a, chat).text, /秘密计划/);
});
