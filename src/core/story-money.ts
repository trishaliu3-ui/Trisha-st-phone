/**
 * 正文里写到的钱的事（转账、红包、买东西、付款）：同一笔只收一次。
 *
 * 正文常常下一楼再提一遍“他转了 520 给我”，这时不该再记一笔。
 * 判断：同一个人、同一个对象、同样的金额，一天（剧情时间）之内、还在这条剧情线上、已经记过（或在等你确认、说了“不记”）就算同一笔。
 * 只拿来比较正文里收进来的那些；人物在手机上主动转的、你自己在手机上转的不算，免得每周的零花钱被吞掉。
 */
import { isAnchorActive, type ChatView } from './archive.ts';
import { timeline } from './clock.ts';
import { normText } from './who.ts';
import type { Archive, PhoneEvent } from './types.ts';

const DAY = 24 * 60;

export interface MoneyKey {
  type: string;
  actor: string;
  /** 对方：人物 ID、群 ID、'user'；买东西、付款写商品名 / 收款方（payload.payee） */
  to: string;
  /** 分；0 表示正文没写金额（只按对象比） */
  amount: number;
}

function toOf(e: PhoneEvent): string {
  return String(e.payload.payee ?? e.payload.group ?? e.payload.to ?? '');
}

function amountOf(e: PhoneEvent): number {
  return Number(e.payload.amount ?? e.payload.total ?? 0) || 0;
}

/** 正文里同一笔钱的事是不是已经记过了（nowMs：现在的现实时间，还没有剧情时间时用它比） */
export function sameStoryMoney(a: Archive, chat: ChatView, k: MoneyKey, nowMs: number): boolean {
  const cands = a.events.filter(e => e.type === k.type && e.origin === 'extracted' && e.actor === k.actor && e.status !== 'rejected' && (k.amount === 0 || amountOf(e) === k.amount || Number(e.payload.asked) === k.amount) && normText(toOf(e)) === normText(k.to) && isAnchorActive(e.source.anchor, chat));
  if (!cands.length) return false;
  const tl = timeline(a, chat);
  // 还没有剧情时间：按现实里记下的时间比
  if (tl.now.source === 'real') return cands.some(e => Math.abs(nowMs - e.createdAt) < DAY * 60000);
  const now = tl.now.minutes;
  return cands.some(e => {
    const at = tl.at.get(e.id);
    return at === undefined || Math.abs(now - at) < DAY;
  });
}
