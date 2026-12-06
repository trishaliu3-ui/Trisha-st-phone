/**
 * 账单：把钱包里已有的流水（转账、红包、购物、退款、修正）按月份和分类整理，
 * 再加上手动记的手机外花销。不重复记账：钱包流水只读，手动记的默认不改余额。
 */
import type { ChatView } from './archive.ts';
import { timeline } from './clock.ts';
import { walletState } from './social.ts';
import type { Archive } from './types.ts';

export interface BillRow {
  id: string;
  label: string;
  /** 分；支出为负 */
  amount: number;
  cat: string;
  at: number;
  manual: boolean;
  frozen?: boolean;
}

export const BILL_CATS = ['餐饮', '交通', '购物', '娱乐', '学习', '日用', '人情', '其他'];

function catOf(label: string): string {
  if (/红包/.test(label)) return '红包';
  if (/转账|收到 .* 的转账/.test(label)) return '转账';
  if (/送给/.test(label)) return '送礼';
  if (/购物退款/.test(label)) return '退款';
  if (/购物/.test(label)) return '购物';
  if (/修正/.test(label)) return '修正';
  return '其他';
}

export function billRows(a: Archive, chat: ChatView): BillRow[] {
  const w = walletState(a, chat);
  const tl = timeline(a, chat);
  const bySeq = new Map(a.events.map(e => [e.seq, e.id]));
  const rows: BillRow[] = w.ledger
    .filter(l => l.label !== '初始余额')
    .map((l, i) => ({ id: `w${i}_${l.seq}`, label: l.label, amount: l.delta, cat: catOf(l.label), at: tl.at.get(bySeq.get(l.seq) ?? '') ?? tl.now.minutes, manual: false, ...(l.status === 'frozen' ? { frozen: true } : {}) }));
  for (const b of a.bills?.items ?? []) {
    // 改了余额的手动记账，钱包里已经有一条修正记录：用手动这条代替，不重复
    rows.push({ id: b.id, label: b.note || b.cat, amount: b.amount, cat: b.cat, at: b.at, manual: true });
  }
  const walletNotes = new Set((a.bills?.items ?? []).filter(b => b.wallet).map(b => `修正：记账·${b.note || b.cat}`));
  return rows.filter(r => r.manual || !walletNotes.has(r.label)).sort((x, y) => y.at - x.at);
}

export function monthKey(minutes: number): string {
  const d = new Date(minutes * 60000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthSummary(rows: BillRow[], month: string): { out: number; inc: number; cats: [string, number][]; rows: BillRow[] } {
  const list = rows.filter(r => monthKey(r.at) === month && !r.frozen);
  const out = list.filter(r => r.amount < 0).reduce((n, r) => n - r.amount, 0);
  const inc = list.filter(r => r.amount > 0).reduce((n, r) => n + r.amount, 0);
  const m = new Map<string, number>();
  for (const r of list) if (r.amount < 0) m.set(r.cat, (m.get(r.cat) ?? 0) - r.amount);
  return { out, inc, cats: [...m.entries()].sort((x, y) => y[1] - x[1]), rows: list };
}
