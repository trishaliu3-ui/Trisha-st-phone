/**
 * 谁知道什么：
 * - 删帖 / 删评论（剧情里的动作）：从这一刻起别人看不到了，但删之前看过的人还记得；
 * - 瞄到一眼：别人瞄到屏幕、偷看手机、看到通知、听到电话片段，只知道那几个字。
 * 都不调用模型；“看过没有”由程序按互动和过了多久判断，结果记在事件里，之后不会变。
 */
import { inScope } from './moment-scope.ts';
import { isEventEffective, storyDeletedIds, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult } from './apply.ts';
import { timeline } from './clock.ts';
import { momentStates } from './social.ts';
import { squareState } from './square.ts';
import type { Proposal } from './protocol.ts';
import type { Archive, PhoneEvent } from './types.ts';
import { displayName } from './views.ts';

export type DeleteKind = 'moment' | 'comment' | 'square';

export const DELETE_WORD: Record<DeleteKind, string> = { moment: '朋友圈', comment: '朋友圈评论', square: '广场帖子' };

/** 0~1 的稳定随机数（同一条、同一个人每次算出来一样） */
function hash01(key: string): number {
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (h % 10000) / 10000;
}

/** 发出去多久被删的：越久，看到过的人越多 */
function seenChance(minutes: number | null): number {
  if (minutes === null) return 0.5;
  if (minutes <= 5) return 0.05;
  if (minutes <= 30) return 0.2;
  if (minutes <= 120) return 0.4;
  if (minutes <= 720) return 0.65;
  return 0.85;
}

/** 这条能不能删帖（剧情里删）：只能删自己发的朋友圈、评论、广场帖子 */
export function storyDeletable(a: Archive, chat: ChatView, eventId: string): { ok: true; kind: DeleteKind; e: PhoneEvent } | { ok: false; reason: string } {
  const e = a.events.find(x => x.id === eventId);
  if (!e || !isEventEffective(a, e, chat)) return { ok: false, reason: '找不到这条' };
  if (e.actor !== 'user') return { ok: false, reason: '只能删自己发的' };
  const kind: DeleteKind | undefined = e.type === 'moment.post' ? 'moment' : e.type === 'moment.comment' ? 'comment' : e.type === 'sq.post' ? 'square' : undefined;
  if (!kind) return { ok: false, reason: '这种内容不能删帖（聊天消息用“撤回”）' };
  if (storyDeletedIds(a, chat).has(eventId)) return { ok: false, reason: '已经删过了' };
  return { ok: true, kind, e };
}

/**
 * 删之前谁看过：点过赞、评论过、回复过、转发过的一定看过；其他能看到的人按过了多久、
 * 在动态下的习惯（只看不互动的人更常看）来判断。
 */
export function seenBeforeDelete(a: Archive, chat: ChatView, e: PhoneEvent, kind: DeleteKind): { sure: string[]; maybe: string[] } {
  const tl = timeline(a, chat);
  const at = tl.at.get(e.id);
  const now = tl.now.source === 'real' ? null : tl.now.minutes;
  const elapsed = at !== undefined && now !== null ? Math.max(0, now - at) : null;
  const sure = new Set<string>();
  const pool = new Set<string>();
  const alive = (pid: string) => !!a.people[pid] && !a.people[pid]!.status;
  const visibleContact = (pid: string) => alive(pid) && !!a.contacts[pid] && !a.contacts[pid]!.blocked;
  if (kind === 'moment' || kind === 'comment') {
    const ms = momentStates(a, chat, { story: true });
    const post = kind === 'moment' ? ms.find(m => m.id === e.id) : ms.find(m => m.id === String(e.payload.post));
    if (post) {
      if (kind === 'moment') {
        for (const x of post.likes) sure.add(x);
        for (const c of post.comments) sure.add(c.actor);
        if (post.visibility !== 'private') for (const pid of Object.keys(a.contacts)) if (post.actor !== 'user' || inScope(post.scope, pid)) pool.add(pid);
      } else {
        // 评论：动态的主人会收到通知；被回复的人也会；其他在这条动态下互动过的人可能看到
        sure.add(post.actor);
        const replyTo = post.comments.find(c => c.eventId === e.payload.replyTo);
        if (replyTo) sure.add(replyTo.actor);
        for (const c of post.comments) if (c.eventId !== e.id && c.seq > e.seq) sure.add(c.actor);
        for (const x of post.likes) pool.add(x);
        for (const c of post.comments) pool.add(c.actor);
      }
    }
    for (const x of [...sure]) if (x === 'user' || !visibleContact(x)) sure.delete(x);
  } else {
    const st = squareState(a, chat, { story: true });
    const post = st.posts.get(e.id);
    const personOf = (acct: string) => st.accounts.get(acct)?.person;
    if (post) {
      for (const acct of [...post.likes, ...post.reposts, ...post.replies.map(r => st.posts.get(r)?.author ?? ''), ...post.quotes.map(q => st.posts.get(q)?.author ?? '')]) {
        const pid = personOf(acct);
        if (pid) sure.add(pid);
      }
      const parent = post.replyTo ? st.posts.get(post.replyTo) : undefined;
      const pp = parent ? personOf(parent.author) : undefined;
      if (pp) sure.add(pp);
      for (const acct of st.followers) {
        const pid = personOf(acct);
        if (pid) pool.add(pid);
      }
    }
    for (const x of [...sure]) if (!alive(x)) sure.delete(x);
  }
  const maybe: string[] = [];
  for (const pid of pool) {
    if (sure.has(pid) || pid === 'user' || !alive(pid)) continue;
    if (kind !== 'square' && !visibleContact(pid)) continue;
    const social = a.people[pid]!.online?.social;
    const k = seenChance(elapsed) * (social === 'lurk' ? 1.2 : social === 'none' ? 0.6 : 1) * (kind === 'comment' ? 0.5 : 1);
    if (hash01(`${e.id}|${pid}`) < k) maybe.push(pid);
  }
  return { sure: [...sure], maybe };
}

/** 删帖 / 删评论（剧情里的动作） */
export function userStoryDelete(a: Archive, ctx: ApplyContext, opId: string, eventId: string): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const d = storyDeletable(a, ctx.chat, eventId);
  if (!d.ok) return { ok: false, reason: d.reason };
  const seen = seenBeforeDelete(a, ctx.chat, d.e, d.kind);
  const text = String(d.e.payload.text ?? d.e.payload.image ?? '').replace(/\s+/g, ' ').slice(0, 80);
  const ev = pushEvent(a, ctx, { type: 'post.delete', origin: 'user', actor: 'user', payload: { target: eventId, kind: d.kind, text, seen: [...seen.sure, ...seen.maybe], sure: seen.sure }, opId });
  return { ok: true, eventId: ev.id, duplicate: false };
}

/** 生效的删帖记录（新的在后） */
export function storyDeletes(a: Archive, chat: ChatView): PhoneEvent[] {
  return a.events.filter(e => e.type === 'post.delete' && isEventEffective(a, e, chat));
}

/** 给正文和人物看的一句：{{user}} 删了什么、删之前谁看过 */
export function describeDelete(a: Archive, e: PhoneEvent, who: (id: string) => string): string {
  const kind = (e.payload.kind as DeleteKind) ?? 'moment';
  // 人物自己删的（4.6 深夜冲动发的朋友圈，第二天睡醒删掉）
  if (e.actor !== 'user') return `${who(e.actor)} 删掉了自己的一条${DELETE_WORD[kind]}：「${String(e.payload.text ?? '')}」${e.payload.slip === 'regret' ? '（深夜发的，第二天睡醒后悔了）' : ''}。删之前刷到过的人记得内容，{{user}}问起来 TA 可能解释、装傻或者转移话题，按性格来。`;
  const seen = ((e.payload.seen as string[]) ?? []).filter(x => a.people[x]);
  const sq = kind === 'square' ? `（广场网名「${a.sqMe?.name ?? ''}」${a.sqMe?.public ? '' : '，别人不知道是 {{user}}'}）` : '';
  return `{{user}} 删掉了自己的一条${DELETE_WORD[kind]}${sq}：「${String(e.payload.text ?? '')}」。从现在起别人看不到了；删之前看过的：${seen.length ? seen.map(who).join('、') : '没人（至少没人互动过）'}——看过的人记得内容，可能会问“怎么删了”，也可能装没看见，按性格来；没看过的人不知道这条存在过。`;
}

/** 人物资料行：TA 看过、后来被删掉的东西（最近两条） */
export function deletedSeenBy(a: Archive, chat: ChatView, pid: string): string {
  const list = storyDeletes(a, chat).filter(e => ((e.payload.seen as string[]) ?? []).includes(pid)).slice(-2);
  if (!list.length) return '';
  const open = !!a.sqMe?.public;
  return `｜TA 看过、后来被{{user}}删掉的：${list
    .map(e => {
      const kind = (e.payload.kind as DeleteKind) ?? 'moment';
      return `${DELETE_WORD[kind]}「${String(e.payload.text ?? '').slice(0, 40)}」${kind === 'square' && !open ? '（TA 不知道这个账号是{{user}}）' : ''}`;
    })
    .join('；')}（已经删了，现在看不到；TA 记得，可能会问，也可能当没看见）`;
}

// ---------- 瞄到一眼 ----------

const PEEK_MAX = 60;

/** 正文里写了某人瞄到 / 偷看到 / 听到了手机上的一点内容 */
export function applyPeek(a: Archive, p: Proposal, ctx: ApplyContext, resolvePerson: (k: string | undefined) => string | undefined | 'failed'): { outcome: 'committed' | 'rejected' | 'noop'; eventId?: string; reason?: string } {
  if (p.origin !== 'extracted') return { outcome: 'rejected', reason: '瞄到只能来自正文里明确写了的' };
  const pid = resolvePerson(p.actor);
  if (!pid || pid === 'failed' || !a.people[pid]) return { outcome: 'rejected', reason: '瞄到的人不存在' };
  const raw = String(p.content?.text ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return { outcome: 'rejected', reason: '没写看到了什么' };
  const text = raw.length > PEEK_MAX ? `${raw.slice(0, PEEK_MAX)}…` : raw;
  const q = p as Proposal & { from?: unknown; how?: unknown };
  const fromRaw = String(q.from ?? '').trim();
  const fromId = fromRaw && fromRaw !== 'user' ? resolvePerson(fromRaw) : undefined;
  const from = fromRaw === 'user' ? 'user' : fromId && fromId !== 'failed' ? fromId : fromRaw.slice(0, 20);
  const how = String(q.how ?? '').trim().slice(0, 20) || '瞄到';
  if (a.events.some(e => e.type === 'peek' && e.payload.seer === pid && e.payload.text === text && isEventEffective(a, e, ctx.chat))) return { outcome: 'noop', reason: '已经记过了' };
  const e = pushEvent(a, ctx, { type: 'peek', origin: 'extracted', actor: pid, payload: { seer: pid, text, ...(from ? { from } : {}), how } });
  return { outcome: 'committed', eventId: e.id };
}

/** 你手动记一笔：这条消息被谁看到了（只看到这些字） */
export function userPeek(a: Archive, ctx: ApplyContext, opId: string, seer: string, text: string, from: string, how: string): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  if (!a.people[seer]) return { ok: false, reason: '人物不存在' };
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return { ok: false, reason: '写一下 TA 看到了哪几个字' };
  const e = pushEvent(a, ctx, { type: 'peek', origin: 'user', actor: seer, payload: { seer, text: t.length > PEEK_MAX ? `${t.slice(0, PEEK_MAX)}…` : t, ...(from ? { from } : {}), how: how.trim().slice(0, 20) || '瞄到' } });
  return { ok: true, eventId: e.id, duplicate: false };
}

function peekFrom(a: Archive, e: PhoneEvent, who: (id: string) => string): string {
  const f = String(e.payload.from ?? '');
  if (!f) return '';
  if (f === 'user') return '{{user}}发出的';
  return a.people[f] ? `${who(f)}发来的` : `「${f}」发来的`;
}

/** 给正文的一句 */
export function describePeek(a: Archive, e: PhoneEvent, who: (id: string) => string): string {
  return `${who(String(e.payload.seer))}（${String(e.payload.how ?? '瞄到')}）看到了{{user}}手机上${peekFrom(a, e, who)}“${String(e.payload.text ?? '')}”——只看到这几个字，不知道前因后果，可以按性格猜、问、误会，但猜的不一定对`;
}

/** 人物资料行：TA 瞄到过的（最近三条） */
export function peekKnownBy(a: Archive, chat: ChatView, pid: string): string {
  const list = a.events.filter(e => e.type === 'peek' && e.payload.seer === pid && isEventEffective(a, e, chat)).slice(-3);
  if (!list.length) return '';
  const who = (id: string) => (id === 'user' ? '{{user}}' : displayName(a, id));
  return `｜TA 瞄到过{{user}}手机上的：${list.map(e => `${peekFrom(a, e, who)}“${String(e.payload.text ?? '')}”（${String(e.payload.how ?? '瞄到')}）`).join('；')}——只知道这几个字，不知道前因后果；会按性格猜、试探、问或者误会，不能说出没看到的内容`;
}

/** 正文注入里的“谁瞄到过什么”（最近几条） */
export function recentPeeks(a: Archive, chat: ChatView, n = 6): PhoneEvent[] {
  return a.events.filter(e => e.type === 'peek' && isEventEffective(a, e, chat)).slice(-n);
}
