/**
 * 每人记忆摘要：TA 记得的、和 {{user}} 在手机上发生过的事。
 * - 只用 TA 本来就知道的记录：和 {{user}} 的私聊、转账、通话、信件，TA 在的群，TA 自己发的 / 能看到的朋友圈。
 *   {{user}} 和别人的私聊、TA 不在的群，不会进 TA 的摘要。
 * - 新记录攒够一批（MEMO_EVERY 条）再更新，旧摘要和新记录合并重写，字数有上限。
 * - 你可以手动改；改过的内容下次更新时会保留（作为旧摘要的一部分）。
 */
import { inScope, readScope } from './moment-scope.ts';
import { isEventEffective, type ChatView } from './archive.ts';
import { describeEvent } from './context.ts';
import { groupStates } from './social.ts';
import type { Archive, PhoneEvent } from './types.ts';

export interface MemoVersion {
  text: string;
  upToSeq: number;
  at: number;
  edited?: boolean;
  /** 这一版最后整理进去的几条记录：其中有的被剧情回退掉了，这一版就不算数 */
  basis?: string[];
}

export interface Memo extends MemoVersion {
  /** 之前的几版（剧情回退时退回去用） */
  history?: MemoVersion[];
}

export const MEMO_EVERY = 40;

/** 这一版有没有记着被回退掉的事（记录还在、但已经不生效；压缩掉的不算） */
export function memoStale(a: Archive, chat: ChatView, v: MemoVersion): boolean {
  if (!v.basis?.length) return false;
  const byId = new Map(a.events.map(e => [e.id, e]));
  return v.basis.some(id => {
    const e = byId.get(id);
    return !!e && !isEventEffective(a, e, chat);
  });
}

/** 现在能用的那一版：最新的没问题就用它，不然往回找；都不行返回 undefined */
export function memoFor(a: Archive, chat: ChatView, pid: string): (MemoVersion & { rolledBack: boolean }) | undefined {
  const m = a.memos?.[pid];
  if (!m) return undefined;
  if (!memoStale(a, chat, m)) return { ...m, rolledBack: false };
  const ok = (m.history ?? []).find(v => !memoStale(a, chat, v));
  return ok ? { ...ok, rolledBack: true } : undefined;
}

/** 写入新的一版：旧的留在 history 里 */
export function nextMemo(a: Archive, chat: ChatView, pid: string, v: MemoVersion): Memo {
  const cur = a.memos?.[pid];
  const base = memoFor(a, chat, pid);
  const prev: MemoVersion[] = base ? [{ text: base.text, upToSeq: base.upToSeq, at: base.at, ...(base.edited ? { edited: true } : {}), ...(base.basis ? { basis: base.basis } : {}) }] : [];
  const rest = (cur?.history ?? []).filter(h => h.at !== base?.at);
  return { ...v, history: [...prev, ...rest].slice(0, 4) };
}
export const MEMO_MAX = 400;

const TYPES = ['dm.send', 'group.send', 'transfer.send', 'transfer.accept', 'transfer.return', 'redpacket.send', 'redpacket.grab', 'pat', 'call.log', 'mail.send', 'moment.post', 'moment.comment', 'game.result', 'gift.send'];

/** TA 知道的记录（按时间顺序） */
export function memoEvents(a: Archive, chat: ChatView, pid: string, sinceSeq = 0): PhoneEvent[] {
  const groups = groupStates(a, chat);
  const inGroup = (gid: unknown) => {
    const g = groups.get(String(gid));
    return !!g && g.members.includes(pid);
  };
  return a.events.filter(e => {
    if (e.seq <= sinceSeq || !TYPES.includes(e.type) || !isEventEffective(a, e, chat)) return false;
    if (e.payload.group) return inGroup(e.payload.group);
    if (e.type === 'moment.post') return e.actor === pid || (e.actor === 'user' && inScope(readScope(e.payload), pid));
    if (e.type.startsWith('moment.')) {
      if (e.actor === pid) return true;
      if (e.actor !== 'user') return false;
      // 你的评论：评论在你自己的动态下，按那条动态的范围
      const post = a.events.find(x => x.id === String(e.payload.post));
      return !post || post.actor !== 'user' || inScope(readScope(post.payload), pid);
    }
    if (e.actor === pid) return e.payload.to === undefined || e.payload.to === 'user';
    if (e.actor === 'user') return e.payload.to === pid || e.payload.with === pid;
    return false;
  });
}

/** 还有多少条新记录没进摘要 */
export function memoBacklog(a: Archive, chat: ChatView, pid: string): number {
  return memoEvents(a, chat, pid, memoFor(a, chat, pid)?.upToSeq ?? 0).length;
}

export function memoDue(a: Archive, chat: ChatView, pid: string): boolean {
  // 剧情回退过、最新一版不算数了：马上从能用的那版重新整理
  const m = a.memos?.[pid];
  if (m && memoStale(a, chat, m) && memoBacklog(a, chat, pid) > 0) return true;
  return memoBacklog(a, chat, pid) >= MEMO_EVERY;
}

/** 更新摘要用的提示词；记录太多时只取最近的 200 条 */
export function memoPrompt(a: Archive, chat: ChatView, pid: string): { system: string; user: string; upToSeq: number; basis: string[] } | null {
  const p = a.people[pid];
  if (!p) return null;
  const old = memoFor(a, chat, pid);
  const evs = memoEvents(a, chat, pid, old?.upToSeq ?? 0).slice(-200);
  if (!evs.length) return null;
  const system = `你在帮一个角色扮演人物记事：以 ${p.name} 的视角，写 TA 记得的、和 {{user}} 在手机上发生过的事。
要求：
- 只写记录里真的发生过的，不补剧情、不猜心思、不写记录里没有的事。
- 第三人称，短句，按时间顺序；重要的留下（约定、承诺、吵架和和好、送过的东西、提过的喜好和忌讳、没说完的事），寒暄和重复的删掉。
- 把旧摘要和新记录合并成一份，总共不超过 ${MEMO_MAX} 字。旧摘要里的内容除非被新记录推翻，否则保留。
- 只输出摘要正文，不要标题、不要解释。`;
  const user = [`【人物】${p.name}：${p.summary}`, old?.text ? `【旧摘要】\n${old.text}` : '【旧摘要】（还没有）', `【新记录】\n${evs.map(e => describeEvent(a, e)).filter(Boolean).map(t => `- ${t}`).join('\n')}`].join('\n\n');
  return { system, user, upToSeq: evs.at(-1)!.seq, basis: evs.slice(-30).map(e => e.id) };
}

/** 模型输出 → 干净的摘要 */
export function cleanMemo(raw: string): string {
  return raw
    .replace(/^```\w*\s*|```\s*$/g, '')
    .replace(/<\/?[a-z_]+>/gi, '')
    .replace(/^\s*(摘要|记忆摘要)[:：]\s*/, '')
    .trim()
    .slice(0, MEMO_MAX + 100);
}
