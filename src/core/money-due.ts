/**
 * 红包、转账 24 小时退回（4.4）：
 * 按剧情时间（还没有剧情时间时按现实时间）算，发出去超过 24 小时：
 * - 红包没领完的，剩下的退回发红包的人（记一条 redpacket.refund）；
 * - 转账还没收的，自动退回（记一条 transfer.return，payload.auto = true，actor 是收款的人）。
 * 这些是程序记的事件（origin 'system'），跟着剧情走：回退到发出去之前，退回也一起没了。
 */
import type { ChatView } from './archive.ts';
import { pushEvent, type ApplyContext } from './apply.ts';
import { timeline } from './clock.ts';
import { grabPlan, overdue } from './money-extra.ts';
import { groupStates, transferStates } from './social.ts';
import { redPacketStates } from './wechat.ts';
import { archiveGroupLife } from './group-life-archive.ts';
import { asleepFor } from './online.ts';
import { busyNow } from './rhythm.ts';
import type { Archive, PhoneEvent } from './types.ts';

export interface MoneyDue {
  packets: { id: string; from: string; left: number }[];
  transfers: { id: string; from: string; to: string; amount: number }[];
}

/** 现在到期该退回的红包和转账 */
export function dueMoney(a: Archive, chat: ChatView, realNow?: number): MoneyDue {
  const tl = realNow === undefined ? timeline(a, chat) : timeline(a, chat, realNow);
  const now = tl.now.minutes;
  const packets: MoneyDue['packets'] = [];
  for (const p of redPacketStates(a, chat).values()) {
    if (p.expired) continue;
    const left = p.total - p.grabs.reduce((n, g) => n + g.amount, 0);
    if (left <= 0 || p.grabs.length >= p.shares.length) continue;
    if (overdue(tl.at.get(p.eventId), now)) packets.push({ id: p.id, from: p.from, left });
  }
  const transfers: MoneyDue['transfers'] = [];
  for (const t of transferStates(a, chat).values()) {
    if (t.status !== 'pending') continue;
    const e = a.events.find(x => x.id === t.eventId);
    // 还在待确认的（你在正文里转的、没确认）不算发出去了
    if (!e || e.status !== 'committed') continue;
    if (overdue(tl.at.get(t.eventId), now)) transfers.push({ id: t.id, from: t.from, to: t.to, amount: t.amount });
  }
  return { packets, transfers };
}

/** 把到期的红包、转账退回；返回新记的事件（没有到期的返回空数组） */
export function expireMoney(a: Archive, ctx: ApplyContext, realNow?: number): PhoneEvent[] {
  const due = dueMoney(a, ctx.chat, realNow);
  const out: PhoneEvent[] = [];
  for (const p of due.packets) out.push(pushEvent(a, ctx, { type: 'redpacket.refund', origin: 'system', actor: p.from, payload: { packet: p.id, amount: p.left, auto: true } }));
  for (const t of due.transfers) out.push(pushEvent(a, ctx, { type: 'transfer.return', origin: 'system', actor: t.to, payload: { transfer: t.id, auto: true } }));
  return out;
}

/**
 * 群红包发出来以后，群里的人物谁会去抢、隔几秒抢（4.4）。
 * 在睡觉、在上课上班的不抢（看不到）；按“群里每个人的样子”决定手快手慢。
 * 只是计划：到点了还要再用 grabBlocker 看一遍（可能已经被模型领了、被领完了）。
 */
export function groupGrabPlan(a: Archive, chat: ChatView, packetId: string, rnd: () => number = Math.random): { actor: string; delaySec: number }[] {
  const p = redPacketStates(a, chat).get(packetId);
  if (!p || !p.group || p.expired) return [];
  const g = groupStates(a, chat).get(p.group);
  if (!g) return [];
  const life = archiveGroupLife(a, chat, p.group);
  const tl = timeline(a, chat);
  const now = tl.now.source === 'real' ? null : tl.now.minutes;
  const mod = now === null ? 0 : ((now % 1440) + 1440) % 1440;
  const members = g.members
    .filter(id => id !== 'user' && a.people[id] && !a.people[id]!.status)
    .map(id => ({
      id,
      ...(life?.voices.get(id) ? { voice: life.voices.get(id)! } : {}),
      away: now !== null && (asleepFor(a.people[id]!.online, mod) > 0 || !!busyNow(a, chat, id, now)),
    }));
  return grabPlan(members, { count: p.count, taken: p.grabs.length, from: p.from, grabbed: p.grabs.map(x => x.actor), ...(p.for ? { for: p.for } : {}) }, rnd);
}

/** 程序替人物领红包（群里抢红包，4.4）：能领才记，不能领（领完了、领过了、过期了）返回 null */
export function npcGrab(a: Archive, ctx: ApplyContext, packetId: string, actor: string): PhoneEvent | null {
  const p = redPacketStates(a, ctx.chat).get(packetId);
  if (!p || p.expired || p.grabs.length >= p.shares.length || p.grabs.some(x => x.actor === actor)) return null;
  if (p.for && p.for !== actor) return null;
  const g = p.group ? groupStates(a, ctx.chat).get(p.group) : undefined;
  if (!g || !g.members.includes(actor)) return null;
  return pushEvent(a, ctx, { type: 'redpacket.grab', origin: 'system', actor, payload: { packet: p.id, auto: true } });
}
