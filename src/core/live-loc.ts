/**
 * 共享实时位置（4.8）。
 *
 * 你在聊天“＋”→“位置”里勾上“共享实时位置”：发出去的是一条位置消息（payload.live = 分钟数），
 * 从发出那一刻（剧情时间）起这么多分钟内，对方能看到你在哪儿、怎么走。到时间自动结束；
 * 你也可以点卡片上的“结束共享”（记一条 loc.stop）；再发一次实时位置，前一次就算结束（换成新的）。
 * 都跟着剧情走：回退到发出去之前，共享也一起没了。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult } from './apply.ts';
import { parts, timeline, timeStr } from './clock.ts';
import type { Archive } from './types.ts';

/** 默认共享多久（分钟）；能选的几档 */
export const LIVE_MINUTES = 60;
export const LIVE_CHOICES = [15, 60, 480] as const;

export function liveMinutes(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(480, Math.max(5, n)) : 0;
}

export interface LiveShare {
  id: string;
  actor: string;
  /** 私聊：对方人物 ID；群聊：群 ID */
  to?: string;
  group?: string;
  place: string;
  start?: number;
  end?: number;
  /** 你点了“结束共享”，或者后来又发了一次 */
  stopped: boolean;
}

/** 这个存档里所有的实时位置共享（发出的先后顺序） */
export function liveShares(a: Archive, chat: ChatView): LiveShare[] {
  const tl = timeline(a, chat);
  const out: LiveShare[] = [];
  const stops = new Set<string>();
  for (const e of a.events) {
    if (e.type !== 'loc.stop' || !isEventEffective(a, e, chat)) continue;
    stops.add(String(e.payload.live));
  }
  for (const e of a.events) {
    if ((e.type !== 'dm.send' && e.type !== 'group.send') || e.payload.kind !== 'location' || !e.payload.live || !isEventEffective(a, e, chat)) continue;
    const mins = liveMinutes(e.payload.live);
    if (!mins) continue;
    const start = tl.at.get(e.id);
    const sh: LiveShare = {
      id: e.id,
      actor: e.actor,
      ...(e.payload.group ? { group: String(e.payload.group) } : { to: e.actor === 'user' ? String(e.payload.to) : 'user' }),
      place: String(e.payload.text ?? ''),
      ...(start !== undefined ? { start, end: start + mins } : {}),
      stopped: stops.has(e.id),
    };
    // 同一个人在同一个聊天里又发了一次：前一次结束
    for (const old of out) if (!old.stopped && old.actor === sh.actor && old.to === sh.to && old.group === sh.group) old.stopped = true;
    out.push(sh);
  }
  return out;
}

/** 现在还在共享吗、还剩几分钟 */
export function liveState(sh: LiveShare, now: number): { on: boolean; left: number } {
  if (sh.stopped || sh.end === undefined) return { on: false, left: 0 };
  const left = sh.end - now;
  return left > 0 ? { on: true, left } : { on: false, left: 0 };
}

/** 现在正在进行的共享 */
export function activeShares(a: Archive, chat: ChatView): LiveShare[] {
  const now = timeline(a, chat).now.minutes;
  return liveShares(a, chat).filter(sh => liveState(sh, now).on);
}

/** 卡片上的小字 */
export function liveLabel(sh: LiveShare | undefined, now: number): string {
  if (!sh) return '实时位置';
  const st = liveState(sh, now);
  if (!st.on) return '实时位置共享已结束';
  return st.left >= 60 ? `实时位置共享中 · 还剩 ${Math.floor(st.left / 60)} 小时${st.left % 60 ? ` ${st.left % 60} 分` : ''}` : `实时位置共享中 · 还剩 ${st.left} 分钟`;
}

/** 给模型看的一行（正在共享时） */
export function liveLine(sh: LiveShare, who: (id: string) => string, groupName: (gid: string) => string): string {
  const until = sh.end !== undefined ? `，到 ${timeStr(parts(sh.end))} 为止` : '';
  const with_ = sh.group ? `群「${groupName(sh.group)}」里的人` : who(sh.to ?? '');
  return `${who(sh.actor)} 正在和 ${with_} 共享实时位置${until}：现在在「${sh.place}」，对方能随时看到 TA 在哪儿、往哪儿走。`;
}

/** 你点“结束共享” */
export function userStopLive(a: Archive, ctx: ApplyContext, opId: string, liveId: string): OpResult {
  const existing = a.ops[opId];
  if (existing) return { ok: true, eventId: existing, duplicate: true };
  const sh = liveShares(a, ctx.chat).find(x => x.id === liveId);
  if (!sh || sh.actor !== 'user') return { ok: false, reason: '找不到这次共享' };
  if (!liveState(sh, timeline(a, ctx.chat).now.minutes).on) return { ok: false, reason: '共享已经结束了' };
  const ev = pushEvent(a, ctx, { type: 'loc.stop', origin: 'user', actor: 'user', payload: { live: liveId, ...(sh.group ? { group: sh.group } : { to: sh.to }) }, opId });
  return { ok: true, eventId: ev.id, duplicate: false };
}
