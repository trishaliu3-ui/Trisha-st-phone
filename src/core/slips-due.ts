/**
 * 人物手滑（4.6）到点了要做的事：撤回打错字 / 发错 / 深夜冲动的消息（打错字的再发改好的那句），
 * 深夜冲动发的朋友圈第二天睡醒删掉。都是程序记的事件（origin 'system'），跟着剧情回退。
 * 页面关掉再打开也接得上：每次看一遍存档里还没收尾的手滑。
 */
import { isEventEffective, storyDeletedIds, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext } from './apply.ts';
import { timeline } from './clock.ts';
import { recalledMap } from './wechat.ts';
import { regretDeleteAt, type Slip } from './slips.ts';
import type { Archive, PhoneEvent } from './types.ts';

export interface DueSlip {
  event: PhoneEvent;
  slip: Slip;
}

/** 这条消息上的手滑（没有返回 null） */
export function slipOfEvent(e: PhoneEvent): Slip | null {
  const s = e.payload.slip as Slip | undefined;
  return s && typeof s === 'object' && typeof s.kind === 'string' ? s : null;
}

/** 还没收尾的手滑（不管到没到点）：消息没被撤回、朋友圈没被删 */
export function openSlips(a: Archive, chat: ChatView): DueSlip[] {
  const out: DueSlip[] = [];
  let recalled: Map<string, PhoneEvent> | undefined;
  let deleted: Set<string> | undefined;
  for (const e of a.events) {
    if (e.actor === 'user' || !e.payload.slip) continue;
    const slip = slipOfEvent(e);
    if (!slip || !isEventEffective(a, e, chat)) continue;
    if (e.type === 'moment.post') {
      deleted ??= storyDeletedIds(a, chat);
      if (deleted.has(e.id)) continue;
    } else if (e.type === 'dm.send' || e.type === 'group.send') {
      recalled ??= recalledMap(a, chat);
      if (recalled.has(e.id)) continue;
    } else continue;
    out.push({ event: e, slip });
  }
  return out;
}

/** 现在到点该收尾的手滑。消息按现实时间（发出去几秒后）；朋友圈按剧情时间（TA 第二天睡醒） */
export function dueSlips(a: Archive, chat: ChatView, nowMs: number = Date.now(), realNow?: number): DueSlip[] {
  const open = openSlips(a, chat);
  if (!open.length) return [];
  let tl: ReturnType<typeof timeline> | undefined;
  return open.filter(({ event: e, slip }) => {
    if (e.type !== 'moment.post') return nowMs - e.createdAt >= (slip.afterMs ?? 0);
    tl ??= realNow === undefined ? timeline(a, chat) : timeline(a, chat, realNow);
    const at = tl.at.get(e.id);
    if (at === undefined) return false;
    return tl.now.minutes >= regretDeleteAt(at, a.people[e.actor]?.online?.sleep);
  });
}

/** 多久以后再看一次（毫秒；没有等着的消息手滑返回 null）。朋友圈的跟着剧情时间走，交给平时的定时检查 */
export function nextSlipIn(a: Archive, chat: ChatView, nowMs: number = Date.now()): number | null {
  let best: number | null = null;
  for (const { event: e, slip } of openSlips(a, chat)) {
    if (e.type === 'moment.post') continue;
    const left = Math.max(0, e.createdAt + (slip.afterMs ?? 0) - nowMs);
    if (best === null || left < best) best = left;
  }
  return best;
}

/** 把到点的手滑收尾；返回新记的事件 */
export function settleSlips(a: Archive, ctx: ApplyContext, nowMs: number = Date.now(), realNow?: number): PhoneEvent[] {
  const out: PhoneEvent[] = [];
  for (const { event: e, slip } of dueSlips(a, ctx.chat, nowMs, realNow)) {
    if (e.type === 'moment.post') {
      const text = String(e.payload.text ?? e.payload.image ?? '').replace(/\s+/g, ' ').slice(0, 80);
      out.push(pushEvent(a, ctx, { type: 'post.delete', origin: 'system', actor: e.actor, payload: { target: e.id, kind: 'moment', text, auto: true, slip: slip.kind } }));
      continue;
    }
    out.push(pushEvent(a, ctx, { type: 'msg.recall', origin: 'system', actor: e.actor, payload: { target: e.id, auto: true, slip: slip.kind } }));
    if (slip.fix) {
      const where = e.type === 'group.send' ? { group: e.payload.group } : { to: 'user', ...(e.payload.via ? { via: e.payload.via } : {}), ...(e.payload.stranger ? { stranger: true } : {}) };
      out.push(pushEvent(a, ctx, { type: e.type, origin: 'system', actor: e.actor, payload: { ...where, text: slip.fix, fixOf: e.id } }));
    }
  }
  return out;
}
