import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { grabPlan, luckiest, overdue, packetDoneText, refundText, transferBackText } from '../src/core/money-extra.ts';
import { dueMoney, expireMoney, groupGrabPlan, npcGrab } from '../src/core/money-due.ts';
import { transferStates, userCreateGroup, userInitWallet, userSendTransfer, walletState } from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { convMessages } from '../src/core/views.ts';
import { grabBlocker, redPacketStates, userGrabRedPacket, userSendRedPacket } from '../src/core/wechat.ts';

const chat: ChatView = { messages: ['m0', 'm1', 'm2'].map((mid, i) => ({ mid, swipe: 0, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const replySrc: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });
const T0 = toMinutes('2026-03-09', '20:00')!;

function setup(): { a: Archive; lin: Person; su: Person; zhou: Person; gid: string } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const su = userCreatePerson(a, { name: '苏晚', summary: '' }) as Person;
  const zhou = userCreatePerson(a, { name: '周屿', summary: '' }) as Person;
  for (const [i, p] of [lin, su, zhou].entries()) userAddContact(a, ctx(), `c${i}`, p.id);
  userInitWallet(a, ctx(), 'w', '100', '¥');
  setClock(a, ctx(), { minutes: T0, source: 'story' });
  userCreateGroup(a, ctx(), 'g', '三班', [lin.id, su.id, zhou.id]);
  const gid = String(a.events.find(e => e.type === 'group.create')!.payload.group);
  return { a, lin, su, zhou, gid };
}
const lastPacket = (a: Archive) => [...redPacketStates(a, chat).values()].at(-1)!;

test('纯逻辑：24 小时、手气最佳、提示文字', () => {
  assert.equal(overdue(100, 100 + 1439), false);
  assert.equal(overdue(100, 100 + 1440), true);
  assert.equal(overdue(undefined, 99999), false);
  assert.equal(luckiest([{ amount: 3 }, { amount: 9 }, { amount: 9 }], true, true, 3)?.amount, 9);
  assert.equal(luckiest([{ amount: 3 }, { amount: 9 }], false, true, 3), undefined);
  assert.equal(luckiest([{ amount: 3 }, { amount: 9 }], true, false, 2), undefined);
  assert.equal(packetDoneText(1, false), '你的红包已被领完');
  assert.equal(packetDoneText(3, true, '林澈'), '你发的 3 个红包已被领完，林澈是手气最佳');
  assert.match(refundText(true, '¥3.00', ''), /剩下的 ¥3\.00 已退回零钱/);
  assert.match(refundText(false, '', '林澈'), /林澈的红包.*已退回给林澈/);
  assert.match(transferBackText(true, '¥5.00', '林澈'), /林澈超过 24 小时没收款/);
});

test('抢红包计划：不抢自己的、睡着的不抢、专属只有那个人、抢完就停、手快的先', () => {
  const ms = [
    { id: 'a', voice: 'chatty' as const },
    { id: 'b', voice: 'lurker' as const },
    { id: 'c', away: true },
    { id: 'd', voice: 'rare' as const },
    { id: 'user' },
  ];
  const all = grabPlan(ms, { count: 10, taken: 0, from: 'd', grabbed: [] }, () => 0);
  assert.deepEqual(all.map(x => x.actor).sort(), ['a', 'b']);
  assert.ok(all[0]!.delaySec < all[1]!.delaySec);
  assert.equal(grabPlan(ms, { count: 1, taken: 0, from: 'user', grabbed: [] }, () => 0).length, 1);
  assert.deepEqual(grabPlan(ms, { count: 3, taken: 3, from: 'user', grabbed: [] }), []);
  assert.deepEqual(grabPlan(ms, { count: 5, taken: 1, from: 'user', grabbed: ['a'] }, () => 0).map(x => x.actor), ['b', 'd']);
  assert.deepEqual(grabPlan(ms, { count: 1, taken: 0, from: 'user', grabbed: [], for: 'b' }, () => 0.99).map(x => x.actor), ['b']);
  assert.deepEqual(grabPlan(ms, { count: 1, taken: 0, from: 'user', grabbed: [], for: 'c' }), []);
  // 随机数大于积极程度就不抢
  assert.deepEqual(grabPlan(ms, { count: 10, taken: 0, from: 'user', grabbed: [] }, () => 0.99), []);
});

test('专属红包：你发给群里一个人，只有 TA 能领；别人领、你领都不行；钱包对得上', () => {
  const { a, lin, su, gid } = setup();
  assert.equal(userSendRedPacket(a, ctx(), 'x0', { group: gid }, '5', 1, 'exclusive', '').ok, false); // 没选人
  const r = userSendRedPacket(a, ctx(), 'x1', { group: gid }, '5.20', 3, 'exclusive', '给你的', lin.id);
  assert.ok(r.ok);
  const p = lastPacket(a);
  assert.equal(p.mode, 'exclusive');
  assert.equal(p.for, lin.id);
  assert.equal(p.count, 1);
  assert.equal(walletState(a, chat).frozen, 520);
  assert.match(grabBlocker(a, chat, p, su.id) ?? '', /专属/);
  const res = applyProposals(a, [{ ref: 'g1', type: 'redpacket.grab', actor: su.id, packet: p.id }, { ref: 'g2', type: 'redpacket.grab', actor: lin.id, packet: p.id }], ctx(replySrc));
  assert.deepEqual(res.map(x => x.outcome), ['rejected', 'committed']);
  const w = walletState(a, chat);
  assert.equal(w.frozen, 0);
  assert.equal(w.balance, 10000 - 520);
  assert.ok(w.ledger.some(l => l.label.includes('给 林澈 的专属红包')));
  // 提示词里说清楚只有谁能领（领完了就不再列）
  userSendRedPacket(a, ctx(), 'x2', { group: gid }, '1', 1, 'exclusive', '', su.id);
  const prompt = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [] } as never).user;
  assert.match(prompt, /专属红包，只有 苏晚.* 能领/);
});

test('人物在群里发专属红包：写了 for 就只给那个人；给群外的人拒绝；给你的你能领', () => {
  const { a, lin, su, gid } = setup();
  const res = applyProposals(
    a,
    [
      { ref: 'h1', type: 'redpacket.send', origin: 'npc_initiative', actor: lin.id, group: gid, amount: 8.88, for: 'user', note: '生日快乐', basis: '你生日' },
      { ref: 'h2', type: 'redpacket.send', origin: 'npc_initiative', actor: lin.id, group: gid, amount: 1, for: '不存在的人', basis: '玩' },
    ],
    ctx(replySrc),
  );
  assert.deepEqual(res.map(x => x.outcome), ['committed', 'rejected']);
  const p = lastPacket(a);
  assert.equal(p.for, 'user');
  assert.equal(npcGrab(a, ctx(), p.id, su.id), null);
  assert.ok(userGrabRedPacket(a, ctx(), 'gg', p.id).ok);
  assert.equal(walletState(a, chat).balance, 10000 + 888);
});

test('24 小时退回：红包剩下的退回、转账自动退回；没到 24 小时不动；钱包和聊天提示对得上', () => {
  const { a, lin, su, zhou, gid } = setup();
  userSendRedPacket(a, ctx(), 'p1', { group: gid }, '9', 3, 'normal', '');
  const p = lastPacket(a);
  applyProposals(a, [{ ref: 'g', type: 'redpacket.grab', actor: lin.id, packet: p.id }], ctx(replySrc));
  assert.ok(userSendTransfer(a, ctx(), 't1', su.id, '20', '还你').ok);
  // NPC 转给你、你没收
  applyProposals(a, [{ ref: 't', type: 'transfer.send', origin: 'npc_initiative', actor: zhou.id, to: 'user', amount: 6, basis: '请你喝奶茶' }], ctx(replySrc));
  assert.equal(walletState(a, chat).available, 10000 - 900 - 2000);
  setClock(a, ctx(), { minutes: T0 + 600, source: 'story' });
  assert.deepEqual(dueMoney(a, chat), { packets: [], transfers: [] });
  assert.equal(expireMoney(a, ctx()).length, 0);
  setClock(a, ctx(), { minutes: T0 + 1500, source: 'story' });
  const due = dueMoney(a, chat);
  assert.equal(due.packets.length, 1);
  assert.equal(due.packets[0]!.left, 600);
  assert.equal(due.transfers.length, 2);
  const evs = expireMoney(a, ctx());
  assert.equal(evs.length, 3);
  assert.equal(expireMoney(a, ctx()).length, 0); // 只退一次
  const p2 = lastPacket(a);
  assert.equal(p2.expired, true);
  assert.equal(p2.refunded, 600);
  assert.match(grabBlocker(a, chat, p2, su.id) ?? '', /过期/);
  const w = walletState(a, chat);
  assert.equal(w.frozen, 0);
  assert.equal(w.balance, 10000 - 300);
  assert.ok(w.ledger.some(l => l.label.includes('过期退回')));
  const ts = [...transferStates(a, chat).values()];
  assert.ok(ts.every(t => t.status === 'returned' && t.auto));
  const g = convMessages(a, chat, `grp_${gid}`).map(m => m.text);
  assert.ok(g.some(t => /剩下的 ¥6\.00 已退回零钱/.test(t)));
  const dmSu = convMessages(a, chat, `dm_${su.id}`).map(m => m.text);
  assert.ok(dmSu.some(t => /苏晚超过 24 小时没收款，¥20\.00 已退回零钱/.test(t)));
  const dmZhou = convMessages(a, chat, `dm_${zhou.id}`).map(m => m.text);
  assert.ok(dmZhou.some(t => /周屿转给你的 ¥6\.00 超过 24 小时没收/.test(t)));
  // 退回了就不再告诉模型“还没领完”
  const prompt = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [] } as never).user;
  assert.doesNotMatch(prompt, /还没领完的红包/);
});

test('领完提示：你的群红包最后一个人领完时多一行，拼手气写手气最佳；群里抢红包计划跳过睡着的人', () => {
  const { a, lin, su, zhou, gid } = setup();
  userSendRedPacket(a, ctx(), 'p1', { group: gid }, '3', 2, 'lucky', '');
  const p = lastPacket(a);
  assert.ok(npcGrab(a, ctx(), p.id, lin.id));
  assert.equal(npcGrab(a, ctx(), p.id, lin.id), null); // 领过了
  assert.ok(npcGrab(a, ctx(), p.id, su.id));
  assert.equal(npcGrab(a, ctx(), p.id, zhou.id), null); // 领完了
  const lines = convMessages(a, chat, `grp_${gid}`).filter(m => m.kind === 'system').map(m => m.text);
  assert.ok(lines.some(t => /你发的 2 个红包已被领完，(林澈|苏晚)是手气最佳/.test(t)), lines.join('|'));
  // 计划：周屿在睡觉（作息 23:00–07:00，现在 T0+ 晚上 23:30）
  a.people[zhou.id]!.online = { sleep: '23:00-07:00' } as never;
  setClock(a, ctx(), { minutes: T0 + 210, source: 'story' });
  userSendRedPacket(a, ctx(), 'p2', { group: gid }, '3', 3, 'normal', '');
  const plan = groupGrabPlan(a, chat, lastPacket(a).id, () => 0);
  assert.deepEqual(plan.map(x => x.actor).sort(), [lin.id, su.id].sort());
});
