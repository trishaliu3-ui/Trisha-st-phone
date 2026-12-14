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

test('你在正文里买了东西：先待确认、不扣钱；确认后扣钱、出现在订单里；同一件再提只问一次', async () => {
  const { a, lin } = setup();
  const { pendingPays, userConfirmPay } = await import('../src/core/story-pay.ts');
  const { shopState } = await import('../src/core/shop.ts');
  const o = { type: 'shop.order', origin: 'extracted' as const, actor: 'user', item: { name: '雨伞', price: '39.9' } };
  const r = applyProposals(a, [o as never], ctx(reply))[0]!;
  assert.equal(r.outcome, 'needs_info');
  assert.equal(applyProposals(a, [o as never], ctx(reply))[0]!.outcome, 'noop');
  assert.equal(shopState(a, chat).orders.length, 0, '待确认的不进订单');
  assert.equal(walletState(a, chat).available, 100000);
  const pend = pendingPays(a, chat);
  assert.equal(pend.length, 1);
  assert.equal(pend[0]!.amount, 3990);
  assert.ok(userConfirmPay(a, ctx(), r.eventId!).ok);
  assert.equal(pendingPays(a, chat).length, 0);
  assert.equal(shopState(a, chat).orders.length, 1);
  assert.equal(walletState(a, chat).available, 100000 - 3990);
  // 只有正文后更新能记；模型不能在别的时候替你买
  assert.equal(applyProposals(a, [{ ...o, item: { name: '水杯', price: '20' } } as never], ctx(op))[0]!.outcome, 'rejected');
  // 给人物买的礼物：收件人对得上
  const g = applyProposals(a, [{ type: 'shop.order', origin: 'extracted', actor: 'user', to: lin.id, item: { name: '围巾', price: '199' } }] as never, ctx(reply))[0]!;
  assert.equal(g.outcome, 'needs_info');
  assert.equal(pendingPays(a, chat)[0]!.to, lin.id);
});

test('正文没写价钱：确认时要填；填了以后再提取同一件不再问', async () => {
  const { a } = setup();
  const { pendingPays, userConfirmPay } = await import('../src/core/story-pay.ts');
  const o = { type: 'shop.order', origin: 'extracted' as const, actor: 'user', item: { name: '感冒药', qty: 2 } };
  const r = applyProposals(a, [o as never], ctx(reply))[0]!;
  assert.equal(r.outcome, 'needs_info');
  assert.equal(pendingPays(a, chat)[0]!.amount, 0);
  assert.equal(userConfirmPay(a, ctx(), r.eventId!).ok, false);
  assert.ok(userConfirmPay(a, ctx(), r.eventId!, '25').ok);
  assert.equal(walletState(a, chat).available, 100000 - 2500);
  assert.equal(applyProposals(a, [o as never], ctx(reply))[0]!.outcome, 'noop');
});

test('你在正文里付的钱（店里、打车）：待确认；确认后扣钱、账单按分类；余额不够不让记；说了不记的不再问', async () => {
  const { a } = setup();
  const { pendingPays, userConfirmPay } = await import('../src/core/story-pay.ts');
  const { userDiscardPending } = await import('../src/core/apply.ts');
  const { billRows } = await import('../src/core/bills.ts');
  const pay = (payee: string, amount: string, cat = '餐饮') => ({ type: 'wallet.pay', origin: 'extracted' as const, actor: 'user', payee, amount, cat });
  const r = applyProposals(a, [pay('街角面馆', '28')] as never, ctx(reply))[0]!;
  assert.equal(r.outcome, 'needs_info');
  assert.ok(userConfirmPay(a, ctx(), r.eventId!).ok);
  assert.equal(walletState(a, chat).available, 100000 - 2800);
  const row = billRows(a, chat).find(x => x.label.includes('街角面馆'))!;
  assert.equal(row.cat, '餐饮');
  assert.equal(row.amount, -2800);
  // 余额不够
  const big = applyProposals(a, [pay('车行', '99999', '交通')] as never, ctx(reply))[0]!;
  assert.equal(userConfirmPay(a, ctx(), big.eventId!).ok, false);
  // 不记
  assert.ok(userDiscardPending(a, big.eventId!));
  assert.equal(pendingPays(a, chat).length, 0);
  assert.equal(applyProposals(a, [pay('车行', '99999', '交通')] as never, ctx(reply))[0]!.outcome, 'noop');
  // 模型不能替你付钱（不是正文里写的）
  assert.equal(applyProposals(a, [{ ...pay('便利店', '5'), origin: 'npc_initiative' }] as never, ctx(reply))[0]!.outcome, 'rejected');
  // 不认识的分类归到“其他”
  const odd = applyProposals(a, [pay('理发店', '40', '美容')] as never, ctx(reply))[0]!;
  assert.equal(pendingPays(a, chat).find(x => x.eventId === odd.eventId)!.cat, '其他');
});

test('人物在正文里送的东西：送到以后正文再提起，不再记一份', async () => {
  const { a, lin } = setup();
  const { shopState } = await import('../src/core/shop.ts');
  const g = { type: 'shop.gift', origin: 'extracted' as const, actor: lin.id, item: { name: '羊毛围巾', days: '0.01' } };
  assert.equal(applyProposals(a, [g as never], ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [{ ...g, item: { name: '羊毛围巾！' } } as never], ctx(reply))[0]!.outcome, 'noop');
  assert.equal(shopState(a, chat).received.length, 1);
});
