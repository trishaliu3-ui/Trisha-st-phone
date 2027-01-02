/**
 * 数据瘦身：手机内容存在聊天文件里，聊久了会变大。
 * - 只压缩普通的私聊、群聊消息，而且只压缩每个会话最近 KEEP_PER_CONV 条以前的。
 * - 只压缩已经整理进“TA 记得的事”的（私聊看这个人的摘要，群聊要群里每个人的摘要都覆盖到）。
 * - 转账、红包、通话、朋友圈、信、订单这些会影响余额和其他 App 的，不动。
 * - 作废的事件（撤销掉的）直接清掉。
 * - 压缩后聊天顶上显示“更早的 N 条已经整理进记忆”。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { dmConvId } from './apply.ts';
import { groupConvId, groupStates } from './social.ts';
import type { Archive } from './types.ts';
import { memoFor } from './memo.ts';

export const KEEP_PER_CONV = 150;

/** 存档大约多大（字节） */
export function archiveBytes(a: Archive): number {
  return new TextEncoder().encode(JSON.stringify(a)).length;
}

export function fmtBytes(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export interface CompactPlan {
  /** 要删的事件 */
  ids: Set<string>;
  /** 每个会话压缩了几条、到哪个 seq */
  byConv: Record<string, { count: number; until: number }>;
  /** 其中作废的事件 */
  revoked: number;
  /** 还没整理记忆、所以暂时不能压缩的人（人物 ID → 有多少条旧消息卡着） */
  needMemo: Record<string, number>;
}

const PLAIN = new Set(['text', 'sticker', 'voice', 'image', 'location']);

export function compactPlan(a: Archive, chat: ChatView): CompactPlan {
  const ids = new Set<string>();
  const byConv: CompactPlan['byConv'] = {};
  const needMemo: Record<string, number> = {};
  const revokedSet = new Set(a.revokedEvents);
  let revoked = 0;
  for (const e of a.events) {
    if (revokedSet.has(e.id)) {
      ids.add(e.id);
      revoked++;
    }
  }
  const groups = groupStates(a, chat);
  const covered = (pid: string, seq: number) => (memoFor(a, chat, pid)?.upToSeq ?? 0) >= seq;
  // 按会话收集普通消息
  const convMsgs = new Map<string, { id: string; seq: number; who: string[] }[]>();
  for (const e of a.events) {
    if (ids.has(e.id) || !isEventEffective(a, e, chat)) continue;
    if (!PLAIN.has(String(e.payload.kind ?? 'text'))) continue;
    if (e.type === 'dm.send' && !e.payload.group) {
      const pid = e.actor === 'user' ? String(e.payload.to ?? '') : e.actor;
      if (!a.people[pid]) continue;
      const k = dmConvId(pid);
      if (!convMsgs.has(k)) convMsgs.set(k, []);
      convMsgs.get(k)!.push({ id: e.id, seq: e.seq, who: [pid] });
    } else if (e.type === 'group.send' && e.payload.group) {
      const g = groups.get(String(e.payload.group));
      if (!g) continue;
      const k = groupConvId(g.id);
      if (!convMsgs.has(k)) convMsgs.set(k, []);
      convMsgs.get(k)!.push({ id: e.id, seq: e.seq, who: g.members.filter(m => m !== 'user' && a.people[m]) });
    }
  }
  for (const [conv, list] of convMsgs) {
    const old = list.slice(0, Math.max(0, list.length - KEEP_PER_CONV));
    for (const m of old) {
      const missing = m.who.filter(pid => !covered(pid, m.seq));
      if (missing.length) {
        for (const pid of missing) needMemo[pid] = (needMemo[pid] ?? 0) + 1;
        continue;
      }
      ids.add(m.id);
      const b = (byConv[conv] ??= { count: 0, until: 0 });
      b.count++;
      b.until = Math.max(b.until, m.seq);
    }
  }
  return { ids, byConv, revoked, needMemo };
}

/** 真的删掉；顺手清理指向已删事件的记录 */
export function applyCompact(a: Archive, plan: CompactPlan): number {
  if (!plan.ids.size) return 0;
  const before = a.events.length;
  a.events = a.events.filter(e => !plan.ids.has(e.id));
  const gone = (id: string) => plan.ids.has(id);
  a.deletedEvents = a.deletedEvents.filter(id => !gone(id));
  a.revokedEvents = a.revokedEvents.filter(id => !gone(id));
  if (a.trash) a.trash = a.trash.filter(t => !gone(t.id));
  for (const [op, id] of Object.entries(a.ops)) if (gone(id)) delete a.ops[op];
  // 撤回提示指向的消息没了，撤回记录也一起清掉
  a.events = a.events.filter(e => !((e.type === 'msg.recall' || e.type === 'msg.react') && gone(String(e.payload.target))));
  const c = { ...(a.compacted ?? {}) };
  for (const [conv, b] of Object.entries(plan.byConv)) {
    const prev = c[conv];
    c[conv] = { count: (prev?.count ?? 0) + b.count, until: Math.max(prev?.until ?? 0, b.until) };
  }
  a.compacted = c;
  return before - a.events.length;
}
