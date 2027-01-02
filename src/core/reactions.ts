/**
 * 6.6 消息表情回应：长按消息点一个表情，贴在气泡角上；人物也会偶尔点一个而不是回一段。
 * 事件 msg.react：actor 点的人，payload.target 消息 ID，payload.emoji 表情键（空 = 取消）。
 * 同一个人对同一条消息只算最后一次；跟剧情回退；撤回的消息不显示回应。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult } from './apply.ts';
import { groupStates } from './social.ts';
import type { Archive, PhoneEvent } from './types.ts';
import { recalledMap } from './wechat.ts';
import { reactionDef, reactionKey, REACTS_PER_BATCH } from './reaction-defs.ts';

export * from './reaction-defs.ts';


/** 当前的回应：消息 ID →（点的人 → 表情键）。撤回的消息不算 */
export function reactionsMap(a: Archive, chat: ChatView): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  if (!a.events.some(e => e.type === 'msg.react')) return out;
  const recalled = recalledMap(a, chat);
  const live = new Map<string, boolean>();
  const targetLive = (id: string) => {
    let v = live.get(id);
    if (v === undefined) {
      const t = a.events.find(x => x.id === id);
      live.set(id, (v = !!t && isEventEffective(a, t, chat)));
    }
    return v;
  };
  for (const e of a.events) {
    if (e.type !== 'msg.react' || !isEventEffective(a, e, chat)) continue;
    const target = String(e.payload.target ?? '');
    if (!target || recalled.has(target) || !targetLive(target)) continue;
    const key = String(e.payload.emoji ?? '');
    let m = out.get(target);
    if (!m) out.set(target, (m = new Map()));
    if (key && reactionDef(key)) m.set(e.actor, key);
    else m.delete(e.actor);
    if (!m.size) out.delete(target);
  }
  return out;
}

/** 谁可以点这条消息；可以时返回 null，不可以时返回原因 */
export function reactBlocker(a: Archive, chat: ChatView, target: PhoneEvent | undefined, actor: string): string | null {
  if (!target || (target.type !== 'dm.send' && target.type !== 'group.send')) return '只能回应文字、图片等消息';
  if (!isEventEffective(a, target, chat)) return '这条消息已经失效';
  if (target.actor === actor) return '不能回应自己发的消息';
  if (recalledMap(a, chat).has(target.id)) return '这条消息已经撤回了';
  const gid = target.type === 'group.send' ? String(target.payload.group ?? '') : '';
  if (gid) {
    const g = groupStates(a, chat).get(gid);
    if (!g || !g.userIn) return '你不在这个群里';
    if (actor !== 'user' && !g.members.includes(actor)) return '不在这个群里';
    return null;
  }
  // 私聊：只有这段对话的两个人能点
  const other = target.actor === 'user' ? String(target.payload.to ?? '') : target.actor;
  if (target.actor !== 'user' && target.payload.to !== 'user') return '不是和你的私聊';
  if (actor !== 'user' && actor !== other) return '不是这段私聊里的人';
  const c = a.contacts[other];
  if (c?.blocked) return '对方已被拉黑';
  return null;
}

/** 这个人现在对这条消息点的是什么（没点是空） */
export function myReaction(a: Archive, chat: ChatView, targetId: string, actor = 'user'): string {
  return reactionsMap(a, chat).get(targetId)?.get(actor) ?? '';
}

/** 你点一个表情：点的和现在一样就是取消，不一样就换成这个 */
export function userReact(a: Archive, ctx: ApplyContext, opId: string, eventId: string, emoji: string): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const key = reactionKey(emoji);
  if (!key) return { ok: false, reason: '没有这个表情' };
  const target = a.events.find(e => e.id === eventId);
  const bad = reactBlocker(a, ctx.chat, target, 'user');
  if (bad) return { ok: false, reason: bad };
  const now = myReaction(a, ctx.chat, eventId);
  const e = pushEvent(a, ctx, { type: 'msg.react', origin: 'user', actor: 'user', payload: { target: eventId, emoji: now === key ? '' : key }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

/** 模型提议的 msg.react 是否收；收的话返回要记的表情键 */
export function npcReactCheck(a: Archive, ctx: ApplyContext & { reactions?: boolean }, pid: string, refers: unknown, emoji: unknown, usedThisBatch: number): { key: string; target: string } | { reason: string } {
  if (!ctx.reactions) return { reason: '没开“表情回应”' };
  if (usedThisBatch >= REACTS_PER_BATCH) return { reason: '这一批点的表情够多了' };
  const key = reactionKey(emoji);
  if (!key) return { reason: '表情只能是 爱心、哈哈、赞、问号、难过、惊讶 之一' };
  const target = a.events.find(e => e.id === String(refers ?? ''));
  const bad = reactBlocker(a, ctx.chat, target, pid);
  if (bad) return { reason: bad };
  if (myReaction(a, ctx.chat, target!.id, pid) === key) return { reason: '已经点过这个表情了' };
  return { key, target: target!.id };
}
