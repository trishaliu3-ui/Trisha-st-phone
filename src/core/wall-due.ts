/**
 * 表白墙（4.7）和存档打交道的部分：投稿、到点统一发朋友圈。
 * - 你私聊墙投稿：记一条 dm.send（payload.wall 写匿名还是署名），墙马上自动回一句“收到，几点那一批发”（程序事件）。
 * - 到了下一个 12:00 / 21:00（剧情时间；还没有剧情时间时按现实时间），程序以墙的名义发朋友圈（moment.post，payload.wall 指回投稿）。
 * - 发出去之前你撤回了投稿，就不发；回退到投稿之前，投稿和墙上的动态一起没了。
 * 这些程序事件都带 auto，不让剧情时间往前走。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { pushEvent, userSendDm, type ApplyContext, type OpResult } from './apply.ts';
import { timeline } from './clock.ts';
import type { Archive, PhoneEvent, Person } from './types.ts';
import { recalledMap } from './wechat.ts';
import { ackText, nextSlot, wallPostText, type WallKind } from './wall.ts';

/** 这个人是不是墙（表白墙、二手墙、失物招领） */
export function isWall(a: Archive, id: string): boolean {
  return !!a.people[id]?.wall;
}

/** 加了的墙（是联系人、没拉黑） */
export function myWalls(a: Archive): Person[] {
  return Object.values(a.people).filter(p => p.wall && a.contacts[p.id] && !a.contacts[p.id]!.blocked);
}

export interface Submission {
  event: PhoneEvent;
  wall: string;
  kind: WallKind;
  anon: boolean;
  sign: string;
  /** 什么时候发（剧情分钟） */
  slot: number;
  /** 已经发到墙上的那条动态 */
  posted?: string;
  /** 你撤回了 */
  recalled?: boolean;
}

/** 你投过的稿（最新的在后） */
export function submissions(a: Archive, chat: ChatView, realNow?: number): Submission[] {
  const tl = realNow === undefined ? timeline(a, chat) : timeline(a, chat, realNow);
  const recalled = recalledMap(a, chat);
  const posted = new Map<string, string>();
  for (const e of a.events) {
    const ref = (e.payload.wall as { ref?: string } | undefined)?.ref;
    if (e.type === 'moment.post' && ref && isEventEffective(a, e, chat)) posted.set(ref, e.id);
  }
  const out: Submission[] = [];
  for (const e of a.events) {
    if (e.type !== 'dm.send' || e.actor !== 'user' || !e.payload.wall) continue;
    const wall = String(e.payload.to);
    const p = a.people[wall];
    if (!p?.wall || !isEventEffective(a, e, chat)) continue;
    const w = e.payload.wall as { anon?: boolean; sign?: string };
    const at = tl.at.get(e.id) ?? tl.now.minutes;
    out.push({
      event: e,
      wall,
      kind: p.wall.kind,
      anon: w.anon !== false,
      sign: String(w.sign ?? ''),
      slot: nextSlot(at),
      ...(posted.has(e.id) ? { posted: posted.get(e.id)! } : {}),
      ...(recalled.has(e.id) ? { recalled: true } : {}),
    });
  }
  return out;
}

/** 到点了、该发到墙上的投稿 */
export function dueWall(a: Archive, chat: ChatView, realNow?: number): Submission[] {
  const tl = realNow === undefined ? timeline(a, chat) : timeline(a, chat, realNow);
  return submissions(a, chat, realNow).filter(s => !s.posted && !s.recalled && tl.now.minutes >= s.slot && a.contacts[s.wall] && !a.contacts[s.wall]!.blocked);
}

/** 把到点的投稿发到墙上；返回新记的动态（没有到点的返回空数组） */
export function publishWall(a: Archive, ctx: ApplyContext, realNow?: number): PhoneEvent[] {
  return dueWall(a, ctx.chat, realNow).map(s =>
    pushEvent(a, ctx, {
      type: 'moment.post',
      origin: 'system',
      actor: s.wall,
      payload: { text: wallPostText(s.kind, String(s.event.payload.text ?? ''), s.anon, s.sign), visibility: 'all', auto: true, wall: { ref: s.event.id, anon: s.anon } },
    }),
  );
}

/**
 * 你给墙投稿：发一条私聊（只能是文字），墙马上自动回复。
 * anon：匿名；sign：署名时写的名字（你的手机昵称）。
 */
export function userWallSubmit(a: Archive, ctx: ApplyContext, opId: string, wallId: string, text: string, anon: boolean, sign: string): OpResult {
  const p = a.people[wallId];
  if (!p?.wall) return { ok: false, reason: '这不是墙的账号' };
  const r = userSendDm(a, ctx, opId, wallId, text);
  if (!r.ok || r.duplicate) return r;
  const e = a.events.find(x => x.id === r.eventId)!;
  e.payload.wall = { anon, ...(anon ? {} : { sign: sign.trim().slice(0, 20) }) };
  const tl = timeline(a, ctx.chat);
  const at = tl.at.get(e.id) ?? tl.now.minutes;
  pushEvent(a, ctx, { type: 'dm.send', origin: 'system', actor: wallId, payload: { to: 'user', text: ackText(p.wall.kind, nextSlot(at), at, anon), auto: true, wallAck: e.id } });
  return r;
}

/** 下一次发墙还要多久（剧情分钟）；没有等着发的投稿返回 null */
export function nextWallIn(a: Archive, chat: ChatView): number | null {
  const tl = timeline(a, chat);
  const open = submissions(a, chat).filter(s => !s.posted && !s.recalled);
  if (!open.length) return null;
  return Math.max(0, Math.min(...open.map(s => s.slot)) - tl.now.minutes);
}
