/**
 * 正文里写到你花的钱（买东西、在店里付款）：先待确认，你点“记上”才从钱包扣。
 * 和正文里你的转账一样：钱包里的钱只有你自己能动。
 */
import { idSet, isAnchorActive, type ChatView } from './archive.ts';
import type { ApplyContext, OpResult } from './apply.ts';
import { formatMoney, parseAmount, walletState } from './social.ts';
import type { Archive } from './types.ts';

export interface PendingPay {
  eventId: string;
  kind: 'order' | 'pay';
  /** 买的东西 / 付给谁 */
  title: string;
  /** 分；0 表示正文没写 */
  amount: number;
  /** 送给谁（人物 ID），买给自己的没有 */
  to?: string;
  note?: string;
  cat?: string;
}

/** 等你确认的正文里的花销（最新的在前） */
export function pendingPays(a: Archive, chat: ChatView): PendingPay[] {
  const revoked = idSet(a.revokedEvents);
  const out: PendingPay[] = [];
  for (const e of a.events) {
    if (e.status !== 'needs_info' || e.actor !== 'user' || e.origin !== 'extracted' || revoked.has(e.id) || !isAnchorActive(e.source.anchor, chat)) continue;
    if (e.type === 'shop.order') {
      const l = ((e.payload.lines as { name: string; qty: number }[]) ?? [])[0];
      const to = String(e.payload.to ?? 'user');
      out.push({ eventId: e.id, kind: 'order', title: `${l?.name ?? ''}${l && l.qty > 1 ? ` ×${l.qty}` : ''}`, amount: Number(e.payload.total) || 0, ...(to !== 'user' ? { to } : {}), ...(e.payload.note ? { note: String(e.payload.note) } : {}) });
    } else if (e.type === 'wallet.pay') {
      out.push({ eventId: e.id, kind: 'pay', title: String(e.payload.payee ?? ''), amount: Number(e.payload.amount) || 0, ...(e.payload.note ? { note: String(e.payload.note) } : {}), cat: String(e.payload.cat ?? '其他') });
    }
  }
  return out.reverse();
}

/** 确认正文里的花销：可以改金额（正文没写的必须填）；按最新余额校验 */
export function userConfirmPay(a: Archive, ctx: ApplyContext, eventId: string, amountText?: string): OpResult {
  const e = a.events.find(x => x.id === eventId);
  if (!e || (e.type !== 'shop.order' && e.type !== 'wallet.pay') || e.status !== 'needs_info' || e.actor !== 'user') return { ok: false, reason: '这笔不需要确认' };
  const old = Number(e.type === 'shop.order' ? e.payload.total : e.payload.amount) || 0;
  let cents = old;
  if (amountText !== undefined && amountText.trim() !== '') {
    const c = parseAmount(amountText);
    if (c === null) return { ok: false, reason: '金额要大于 0，最多两位小数' };
    cents = c;
  }
  if (!(cents > 0)) return { ok: false, reason: '正文里没写多少钱，先填上金额' };
  const w = walletState(a, ctx.chat);
  if (!w.initialized) return { ok: false, reason: '先在钱包里设置初始余额' };
  if (cents > w.available) return { ok: false, reason: `余额不足，可用 ${formatMoney(w.available, w.currency)}` };
  if (e.type === 'shop.order') {
    const to = String(e.payload.to ?? 'user');
    if (to !== 'user' && !a.people[to]) return { ok: false, reason: '收件人不在了' };
    const lines = ((e.payload.lines as { price: number; qty: number }[]) ?? []).map(l => ({ ...l }));
    // 改了总价：按数量摊回单价（除不尽的零头算在第一件上，总数对得上）
    if (cents !== old && lines[0]) {
      const qty = Math.max(1, lines[0].qty);
      lines[0].price = Math.floor(cents / qty);
      lines[0].qty = qty;
      if (lines[0].price * qty !== cents) {
        lines[0].price = cents;
        lines[0].qty = 1;
      }
    }
    e.payload = { ...e.payload, lines, total: cents, ...(cents !== old ? { asked: old } : {}) };
  } else {
    e.payload = { ...e.payload, amount: cents, ...(cents !== old ? { asked: old } : {}) };
  }
  e.status = 'committed';
  delete e.reason;
  return { ok: true, eventId: e.id, duplicate: false };
}
