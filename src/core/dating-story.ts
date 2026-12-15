/**
 * 任务 2.5b：正文里写到的心动（约会软件）上的事。
 *
 * 心动的数据（资料、配对、聊天）存在存档的 dating 里，不跟剧情回退。正文里写到的事要跟剧情走，
 * 所以单独记成 dating.story 事件（挂在那一楼上）：剧情回退或换一个回复，这些事就跟着没了，App 里的数据不受影响。
 *
 * 只记三件事：
 * - meet：正文里和某个配对约好了见面、或者改了时间地点（日历上那条跟着改）
 * - cancel：正文里取消了约（日历上那条划掉）
 * - met：正文里两人已经当面见到了（背后是剧情里的人时，从此{{user}}知道是 TA）
 * 正文里写的“刷到新的人、配对、在 App 里聊了什么”不收：心动的资料由 App 生成，正文里的一两句撑不起一张资料卡。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type Outcome } from './apply.ts';
import { calendarItems, cleanCalItem, sameCalendarItem } from './calendar.ts';
import { parts, storyNow } from './clock.ts';
import { toMeet, type DatingMatch } from './dating.ts';
import type { Proposal } from './protocol.ts';
import { normText } from './who.ts';
import type { Archive } from './types.ts';

export type Meet = NonNullable<DatingMatch['meet']>;

interface StoryFacts {
  /** 正文里最后一次说的约定：对象是新的约定，null 是取消了 */
  meet?: { value: Meet | null; at: number };
  met: boolean;
}

/** 正文里（还在这条剧情线上的）关于每个配对的事 */
export function datingStory(a: Archive, chat: ChatView): Map<string, StoryFacts> {
  const out = new Map<string, StoryFacts>();
  for (const e of a.events) {
    if (e.type !== 'dating.story' || !isEventEffective(a, e, chat)) continue;
    const id = String(e.payload.match ?? '');
    const f = out.get(id) ?? { met: false };
    if (e.payload.what === 'met') f.met = true;
    else if (e.payload.what === 'meet' && e.payload.meet) f.meet = { value: e.payload.meet as Meet, at: e.createdAt };
    else if (e.payload.what === 'cancel') f.meet = { value: null, at: e.createdAt };
    out.set(id, f);
  }
  return out;
}

/**
 * 现在算数的约定：App 里约的和正文里约的，哪个晚用哪个。
 * 没有 chat（老的调用）时只看 App 里的。
 */
export function matchMeet(a: Archive, chat: ChatView | undefined, m: DatingMatch): Meet | undefined {
  if (!chat) return m.meet;
  const f = datingStory(a, chat).get(m.id)?.meet;
  if (!f) return m.meet;
  if (m.meet && m.meet.at > f.at) return m.meet;
  return f.value ?? undefined;
}

/** {{user}} 是不是已经知道这个匿名的人是谁：交换微信时发现的，或者正文里当面见过 */
export function matchRevealed(a: Archive, chat: ChatView | undefined, m: DatingMatch): boolean {
  return !!m.revealed || (!!chat && !!datingStory(a, chat).get(m.id)?.met);
}

/** 正文里见过面了 */
export function matchMet(a: Archive, chat: ChatView | undefined, m: DatingMatch): boolean {
  return !!chat && !!datingStory(a, chat).get(m.id)?.met;
}

/**
 * 有一个心动上约的见面就在这几个小时（前 6 小时到后 3 小时），还没记“见过面”：
 * 这时正文多半写的是赴约本身，不会提到手机，正文后更新也要跑，才能记下见面、改约、放鸽子。
 */
export function meetDue(a: Archive, chat: ChatView, now: number): boolean {
  const d = a.dating;
  if (!d?.me) return false;
  return d.matches.some(m => {
    const t = matchMeet(a, chat, m)?.t;
    return !m.ended && t !== undefined && now >= t - 6 * 60 && now <= t + 3 * 60 && !matchMet(a, chat, m);
  });
}

/** 给正文后更新看的配对列表（只有{{user}}知道）；没有可说的返回空 */
export function datingStoryLines(a: Archive, chat: ChatView, now: number, rel: (t: number, now: number) => string): string[] {
  const d = a.dating;
  if (!d?.me) return [];
  const out: string[] = [];
  for (const m of d.matches) {
    if (m.ended || (!m.msgs.length && !matchMeet(a, chat, m))) continue;
    const p = d.profiles.find(x => x.id === m.id);
    if (!p) continue;
    const meet = matchMeet(a, chat, m);
    out.push(`- ${m.id}｜「${p.nick}」${p.age} 岁｜${meet ? `约好了：${meet.t !== undefined ? rel(meet.t, now) : meet.when}，${meet.where}` : '还没约见面'}${matchMet(a, chat, m) ? '｜已经见过面' : ''}`);
    if (out.length >= 6) break;
  }
  return out;
}

/** 模型给的配对：ID，或者网名（带不带书名号都行） */
function findMatch(a: Archive, key: string): DatingMatch | undefined {
  const d = a.dating;
  if (!d || !key) return undefined;
  const byId = d.matches.find(m => m.id === key);
  if (byId) return byId;
  const k = normText(key);
  const hits = d.matches.filter(m => {
    const p = d.profiles.find(x => x.id === m.id);
    return p && normText(p.nick) === k;
  });
  return hits.length === 1 ? hits[0] : undefined;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 日历上这个配对的那条（App 里约的、正文里约的，标题都是“和「网名」见面”） */
function calItemFor(a: Archive, chat: ChatView, nick: string) {
  const title = normText(`和「${nick}」见面`);
  return calendarItems(a, chat).find(i => normText(i.title) === title);
}

/** dating.story：只收正文里写明的（origin extracted，来自正文后更新） */
export function applyDatingStory(a: Archive, p: Proposal, ctx: ApplyContext): { outcome: Outcome; eventId?: string; reason?: string } {
  const x = p as Proposal & { match?: unknown; what?: unknown; when?: unknown; where?: unknown };
  if (p.origin !== 'extracted' || ctx.source.kind !== 'reply') return { outcome: 'rejected', reason: '心动上的事只记正文里写明的' };
  if (!a.dating?.me) return { outcome: 'rejected', reason: '{{user}}还没在心动上建资料' };
  const m = findMatch(a, String(x.match ?? '').trim());
  if (!m) return { outcome: 'rejected', reason: '心动里没有这个配对' };
  if (m.ended) return { outcome: 'rejected', reason: '这个配对已经取消了' };
  const prof = a.dating.profiles.find(y => y.id === m.id);
  if (!prof) return { outcome: 'rejected', reason: '心动里没有这个配对' };
  const what = String(x.what ?? '');
  const cur = matchMeet(a, ctx.chat, m);
  const cal = calItemFor(a, ctx.chat, prof.nick);

  if (what === 'met') {
    if (matchMet(a, ctx.chat, m)) return { outcome: 'noop', reason: '已经记过见面了' };
    const e = pushEvent(a, ctx, { type: 'dating.story', origin: 'extracted', actor: 'user', payload: { match: m.id, what: 'met' } });
    return { outcome: 'committed', eventId: e.id };
  }

  if (what === 'cancel') {
    if (!cur) return { outcome: 'noop', reason: '本来就没约' };
    const e = pushEvent(a, ctx, { type: 'dating.story', origin: 'extracted', actor: 'user', payload: { match: m.id, what: 'cancel' } });
    if (cal) pushEvent(a, ctx, { type: 'calendar.remove', origin: 'extracted', actor: 'system', payload: { item: cal.id } });
    return { outcome: 'committed', eventId: e.id };
  }

  if (what !== 'meet') return { outcome: 'rejected', reason: 'what 只能是 meet、cancel 或 met' };
  const now = storyNow(a, ctx.chat).minutes;
  const meet = toMeet({ when: x.when ?? p.time ?? p.date, where: x.where ?? p.place ?? cur?.where ?? '', date: p.date, time: p.time }, now);
  if (!meet) return { outcome: 'needs_info', reason: '约见面要写时间（when）和地点（where）' };
  meet.at = ctx.now;
  if (cur && cur.t === meet.t && normText(cur.where) === normText(meet.where)) return { outcome: 'noop', reason: '和现在的约定一样' };
  const e = pushEvent(a, ctx, { type: 'dating.story', origin: 'extracted', actor: 'user', payload: { match: m.id, what: 'meet', meet } });
  // 日历：有就改那一条（App 里约时自动记的那条也改；剧情回退后恢复原样），没有就加一条
  if (meet.t !== undefined) {
    const pt = parts(meet.t);
    const date = `${pt.y}-${pad(pt.m)}-${pad(pt.d)}`;
    // 你从日历里删过的不加回来
    const gone = !cal && sameCalendarItem(a, ctx.chat, { title: `和「${prof.nick}」见面`, date }) === 'removed';
    if (!gone) {
    const item = cleanCalItem({
      ...(cal ? { item: cal.id } : {}),
      title: `和「${prof.nick}」见面`,
      date,
      time: `${pad(pt.hh)}:${pad(pt.mm)}`,
      place: meet.where,
      note: '心动上约的（只有你知道）',
      kind: 'date',
    });
    if (typeof item !== 'string') pushEvent(a, ctx, { type: 'calendar.add', origin: 'extracted', actor: 'system', payload: { ...item, ...(cal ? { changed: true } : {}) } });
    }
  }
  return { outcome: 'committed', eventId: e.id };
}
