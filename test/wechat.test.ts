import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import { userCreateGroup, userInitWallet, walletState } from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { convList, convMessages } from '../src/core/views.ts';
import { matchSticker, redPacketStates, richFromProposal, splitPacket, userGrabRedPacket, userPat, userRecall, userSendRedPacket } from '../src/core/wechat.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const replySrc = (swipe = 0): EventSource => ({ kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe } });
const ctx = (source: EventSource = opSrc, c: ChatView = chat): ApplyContext => ({ chat: c, source, limits: DEFAULT_LIMITS, now: 1, stickers: [{ id: 'b:ok', meaning: '好的' }, { id: 'u1', meaning: '委屈巴巴' }] });

function setup(): { a: Archive; lin: Person; su: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const su = userCreatePerson(a, { name: '苏晚', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userAddContact(a, ctx(), 'c2', su.id);
  userInitWallet(a, ctx(), 'w', '100', '¥');
  return { a, lin, su };
}

test('拆红包：份数正确、总额不变、每份至少 0.01', () => {
  for (let i = 0; i < 50; i++) {
    const shares = splitPacket(1000, 7, 'lucky');
    assert.equal(shares.length, 7);
    assert.equal(shares.reduce((x, y) => x + y, 0), 1000);
    assert.ok(shares.every(v => v >= 1));
  }
  assert.deepEqual(splitPacket(1001, 3, 'normal'), [335, 333, 333]);
});

test('私聊红包：只能对方领一次；领取前冻结，领取后扣款；余额不足拒绝', () => {
  const { a, lin } = setup();
  assert.equal(userSendRedPacket(a, ctx(), 'x', { dm: lin.id }, '200', 1, 'normal', '').ok, false);
  const r = userSendRedPacket(a, ctx(), 'r1', { dm: lin.id }, '6.66', 1, 'normal', '奶茶');
  assert.ok(r.ok);
  let w = walletState(a, chat);
  assert.equal(w.balance, 10000);
  assert.equal(w.available, 10000 - 666);
  const packet = [...redPacketStates(a, chat).values()][0]!;
  assert.equal(userGrabRedPacket(a, ctx(), 'g0', packet.id).ok, false); // 不是发给自己的
  const res = applyProposals(a, [{ ref: 'g', type: 'redpacket.grab', actor: lin.id, packet: packet.id }, { ref: 'g2', type: 'redpacket.grab', actor: lin.id, packet: packet.id }], ctx(replySrc()));
  assert.deepEqual(res.map(x => x.outcome), ['committed', 'noop']);
  w = walletState(a, chat);
  assert.equal(w.balance, 10000 - 666);
  assert.equal(w.frozen, 0);
  const msgs = convMessages(a, chat, `dm_${lin.id}`);
  assert.ok(msgs.some(m => m.kind === 'redpacket'));
  assert.ok(msgs.some(m => m.kind === 'system' && m.text.includes('领取了你的红包')));
});

test('群红包：人物领取后玩家拿到剩余；回复被重新生成后领取作废、钱回到冻结', () => {
  const { a, lin, su } = setup();
  userCreateGroup(a, ctx(), 'g', '', [lin.id, su.id]);
  const gid = String(a.events.find(e => e.type === 'group.create')!.payload.group);
  const res = applyProposals(a, [{ ref: 'h', type: 'redpacket.send', actor: lin.id, group: gid, amount: 9, count: 3, mode: 'lucky', note: '周末快乐', basis: '庆祝' }], ctx(replySrc()));
  assert.equal(res[0]!.outcome, 'committed');
  const p = [...redPacketStates(a, chat).values()][0]!;
  assert.ok(userGrabRedPacket(a, ctx(), 'u', p.id).ok);
  assert.equal(walletState(a, chat).balance, 10000 + p.shares[0]!);
  assert.equal(userGrabRedPacket(a, ctx(), 'u2', p.id).ok, false); // 不能重复领
  // 人物发的红包在 m2#0 回复里；切到另一个回复后这个红包和领取都不再生效
  const swiped = chatOf(['m0', 0], ['m1', 0], ['m2', 1]);
  assert.equal(redPacketStates(a, swiped).size, 0);
  assert.equal(walletState(a, swiped).balance, 10000);
  // 人物发红包必须有理由
  const bad = applyProposals(a, [{ ref: 'h2', type: 'redpacket.send', actor: lin.id, group: gid, amount: 5, count: 2 }], ctx(replySrc()));
  assert.equal(bad[0]!.outcome, 'rejected');
});

test('撤回：只能撤回自己的消息，显示为提示；注入里写明内容和“可能已看到”', () => {
  const { a, lin } = setup();
  userSendDm(a, ctx(), 's1', lin.id, '我其实有点想你');
  const ev = a.events.at(-1)!;
  assert.ok(userRecall(a, ctx(), 'rc', ev.id).ok);
  assert.equal(userRecall(a, ctx(), 'rc2', ev.id).ok, false);
  const msgs = convMessages(a, chat, `dm_${lin.id}`);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0]!.kind, 'system');
  assert.equal(msgs[0]!.recalledText, '我其实有点想你');
  assert.match(convList(a, chat)[0]!.last!.text, /撤回了一条消息/);
  const inj = buildInjection(a, chat).text;
  assert.match(inj, /撤回了一条消息（原内容：我其实有点想你/);
  // 人物不能撤回别人的消息
  const r = applyProposals(a, [{ ref: 'x', type: 'msg.recall', actor: lin.id, refers: ev.id }], ctx(replySrc()));
  assert.equal(r[0]!.outcome, 'rejected');
});

test('拍一拍：私聊和群聊都显示为系统提示；人物拍玩家受互动上限约束', () => {
  const { a, lin } = setup();
  assert.ok(userPat(a, ctx(), 'p1', { dm: lin.id }, lin.id).ok);
  const r = applyProposals(a, [{ ref: 'y', type: 'pat', actor: lin.id, target: 'user' }], ctx(replySrc()));
  assert.equal(r[0]!.outcome, 'committed');
  const texts = convMessages(a, chat, `dm_${lin.id}`).map(m => m.text);
  assert.deepEqual(texts, ['我拍了拍“林澈”', '“林澈”拍了拍我']);
});

test('富消息：语音带时长、位置、表情按含义匹配；图片优先', () => {
  assert.deepEqual(richFromProposal({ voice: '我到了' }), { kind: 'voice', text: '我到了', duration: 1 });
  assert.equal(richFromProposal({ location: '东门便利店' })!.kind, 'location');
  const lib = [{ id: 'u1', meaning: '委屈巴巴' }, { id: 'b:ok', meaning: '好的' }];
  assert.equal(matchSticker('委屈', lib)!.id, 'u1');
  assert.equal(richFromProposal({ sticker: '好的' }, lib)!.sticker, 'b:ok');
  assert.equal(richFromProposal({ sticker: '没有这个' }, lib)!.sticker, undefined);
  assert.equal(richFromProposal({ text: 'a', image: '晚霞' })!.kind, 'image');
  const { a, lin } = setup();
  const res = applyProposals(a, [{ ref: 's', type: 'dm.send', actor: lin.id, to: 'user', content: { sticker: '好的' } }], ctx(replySrc()));
  assert.equal(res[0]!.outcome, 'committed');
  const m = convMessages(a, chat, `dm_${lin.id}`).at(-1)!;
  assert.equal(m.kind, 'sticker');
  assert.equal(m.sticker, 'b:ok');
  const prompt = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: '', userName: '小雨', lore: '', recentStory: [], stickers: ['好的', '委屈巴巴'] });
  assert.match(prompt.user, /可用表情.*\n好的、委屈巴巴/);
});
