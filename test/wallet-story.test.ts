// 任务 2.3：正文里写到的钱的事（转账、红包）收进手机，同一笔只收一次
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { transferStates, userInitWallet, userSendTransfer, walletState } from '../src/core/social.ts';
import { redPacketStates } from '../src/core/wechat.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource = op, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

function setup(): { a: Archive; lin: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userInitWallet(a, ctx(), 'w', '1000', '¥');
  return { a, lin };
}

test('人物在正文里给你转账：不用写原因也收；下一楼再提一遍同一笔只收一次', () => {
  const { a, lin } = setup();
  const t = { type: 'transfer.send', origin: 'extracted' as const, actor: lin.id, to: 'user', amount: '52.0', note: '奶茶钱' };
  assert.equal(applyProposals(a, [t as never], ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [{ ...t, note: '奶茶钱！' } as never], ctx(reply))[0]!.outcome, 'noop');
  assert.equal([...transferStates(a, chat).values()].length, 1);
  // 人物在手机上主动转的同样金额不算重复（比如每周零花钱），但要写原因
  assert.equal(applyProposals(a, [{ ...t, origin: 'npc_initiative' } as never], ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ ...t, origin: 'npc_initiative', basis: '说好请喝奶茶' } as never], ctx(reply))[0]!.outcome, 'committed');
});

test('正文里的大额转账：上限放宽到十倍（正文写了就是发生了）', () => {
  const { a, lin } = setup();
  const t = (amount: string) => ({ type: 'transfer.send', origin: 'extracted' as const, actor: lin.id, to: 'user', amount });
  assert.equal(applyProposals(a, [t('5000')] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [t('20000')] as never, ctx(reply))[0]!.outcome, 'rejected');
  // 不是正文后更新（手动刷新）时照旧
  assert.equal(applyProposals(a, [{ ...t('3000'), basis: 'x' }] as never, ctx(op))[0]!.outcome, 'rejected');
});

test('你在正文里转账：照旧先待确认；同一笔再提只问一次', () => {
  const { a, lin } = setup();
  const t = { type: 'transfer.send', origin: 'extracted' as const, actor: 'user', to: lin.id, amount: '30' };
  assert.equal(applyProposals(a, [t as never], ctx(reply))[0]!.outcome, 'needs_info');
  assert.equal(applyProposals(a, [t as never], ctx(reply))[0]!.outcome, 'noop');
  assert.equal(walletState(a, chat).available, 100000, '待确认的不扣钱');
});

test('正文里写了你收下 / 退回人物的转账：照正文记', () => {
  const { a, lin } = setup();
  const r = applyProposals(a, [{ type: 'transfer.send', origin: 'extracted', actor: lin.id, to: 'user', amount: '88' }] as never, ctx(reply))[0]!;
  const tid = String(a.events.find(e => e.id === r.eventId)!.payload.transfer);
  // 只有正文后更新能替你收款
  assert.equal(applyProposals(a, [{ type: 'transfer.respond', origin: 'npc_initiative', actor: 'user', transfer: tid, action: 'accept' }] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ type: 'transfer.respond', origin: 'extracted', actor: 'user', transfer: tid, action: 'accept' }] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(transferStates(a, chat).get(tid)!.status, 'accepted');
  assert.equal(walletState(a, chat).balance, 100000 + 8800);
  assert.equal(applyProposals(a, [{ type: 'transfer.respond', origin: 'extracted', actor: 'user', transfer: tid, action: 'return' }] as never, ctx(reply))[0]!.outcome, 'noop');
  // 你转给别人的，模型不能替对方以外的人处理
  const mine = userSendTransfer(a, ctx(), 'x', lin.id, '10', '');
  assert.ok(mine.ok);
  const mid = String(a.events.find(e => e.id === (mine as { eventId: string }).eventId)!.payload.transfer);
  assert.equal(applyProposals(a, [{ type: 'transfer.respond', origin: 'extracted', actor: 'user', transfer: mid, action: 'accept' }] as never, ctx(reply))[0]!.outcome, 'rejected');
});

test('人物在正文里发红包：不用写原因；同一个只收一次', () => {
  const { a, lin } = setup();
  const p = { type: 'redpacket.send', origin: 'extracted' as const, actor: lin.id, to: 'user', amount: '66', note: '生日快乐' };
  assert.equal(applyProposals(a, [p as never], ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [p as never], ctx(reply))[0]!.outcome, 'noop');
  assert.equal(redPacketStates(a, chat).size, 1);
});
