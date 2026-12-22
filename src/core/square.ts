/**
 * 广场：类似 Twitter 的公开平台。不需要加好友，谁都能看、能互动。
 *
 * - 账号：路人账号由模型按世界观生成（网名、简介、国家/语言），认识的人物也可能有自己的账号；
 *   玩家用单独的网名账号（archive.sqMe）。
 * - 帖子、回复、转发、引用、点赞、关注、私信、热搜都记成 sq.* 事件，跟着剧情分支走。
 * - 不同国家的账号用自己的语言和说话风格发帖，非中文内容附中文翻译。
 */
import { isAnchorActive, isEventEffective, newId, storyDeletedIds, type ChatView, idSet } from './archive.ts';
import { normalizeForQuote, pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import { normText } from './who.ts';
import type { Proposal } from './protocol.ts';
import { cleanVoice, isLive, lotteryResultText, parseLottery, type Lottery } from './square-live.ts';
import type { Archive, PhoneEvent } from './types.ts';

export const SQ_TYPES = ['sq.account', 'sq.post', 'sq.repost', 'sq.unrepost', 'sq.like', 'sq.unlike', 'sq.follow', 'sq.unfollow', 'sq.dm', 'sq.trend', 'sq.delete'];

export const LANGS: Record<string, string> = { zh: '中文', en: 'English', ja: '日本語', ko: '한국어', fr: 'Français', de: 'Deutsch', es: 'Español', ru: 'Русский', pt: 'Português', it: 'Italiano', th: 'ไทย', vi: 'Tiếng Việt', ar: 'العربية' };

export interface SqAccount {
  id: string;
  handle: string;
  name: string;
  bio: string;
  lang: string;
  region: string;
  /** 初始粉丝数（路人的“热度”），之后加上真实关注 */
  baseFollowers: number;
  baseFollowing: number;
  verified: boolean;
  /** 对应的已知人物 */
  person?: string;
  /** 身份是公开的（一看就知道是谁） */
  open: boolean;
  seq: number;
  /** 口吻、立场（4.5，模型给的，之后每批照着写） */
  voice?: string;
  stance?: string;
}

export interface SqPost {
  id: string;
  author: string;
  text: string;
  image?: string;
  /** 中文翻译（原文不是中文时） */
  trans?: string;
  lang: string;
  tags: string[];
  replyTo?: string;
  quote?: string;
  /** 发帖是多少分钟以前（模型给的，让时间线看起来自然） */
  ago: number;
  seq: number;
  baseLikes: number;
  baseReposts: number;
  likes: Set<string>;
  reposts: Set<string>;
  replies: string[];
  quotes: string[];
  /** 正文里写到的（从正文提取进手机的） */
  fromStory?: boolean;
  /** 作者自己删掉了（发了又删，4.5） */
  deleted?: boolean;
  /** 抽奖帖（4.5）：开奖后 drawn 是中奖的账号 */
  lottery?: Lottery & { drawn?: string[] };
  /** 文字直播（4.5） */
  live?: boolean;
}

export interface SqTrend {
  tag: string;
  heat: number;
  desc: string;
  /** 和剧情有关 */
  story: boolean;
  /** 正文里写到的这条热搜（从正文提取的，和刷新出来的热搜榜合在一起） */
  fromStory?: boolean;
}

export interface SqNotice {
  kind: 'like' | 'reply' | 'repost' | 'quote' | 'follow' | 'dm' | 'draw';
  actor: string;
  post?: string;
  seq: number;
  eventId: string;
}

export interface SquareState {
  accounts: Map<string, SqAccount>;
  posts: Map<string, SqPost>;
  /** 时间线条目：帖子，或者某个账号的转发 */
  feed: { post: string; by?: string; seq: number }[];
  following: Set<string>;
  followers: Set<string>;
  dms: Map<string, PhoneEvent[]>;
  trends: SqTrend[];
  notices: SqNotice[];
}

const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : d);

export function tagsOf(text: string): string[] {
  return [...new Set([...text.matchAll(/#([^\s#＃,，。.!！?？]{1,24})#?/g)].map(m => m[1]!))].slice(0, 6);
}

/** 广场的当前状态。默认是你手机上看到的；story = true 时只从手机里删掉的帖子还在（别人照样看得到），给人物用。 */
export function squareState(a: Archive, chat: ChatView, opts: { story?: boolean } = {}): SquareState {
  const st: SquareState = { accounts: new Map(), posts: new Map(), feed: [], following: new Set(), followers: new Set(), dms: new Map(), trends: [], notices: [] };
  const mine = new Set<string>();
  const gone = storyDeletedIds(a, chat);
  const local = opts.story ? new Set<string>() : idSet(a.deletedEvents);
  for (const e of a.events) {
    if (!e.type.startsWith('sq.') || !isEventEffective(a, e, chat)) continue;
    const p = e.payload;
    switch (e.type) {
      case 'sq.account':
        st.accounts.set(String(p.account), {
          id: String(p.account),
          handle: String(p.handle ?? ''),
          name: String(p.name ?? ''),
          bio: String(p.bio ?? ''),
          lang: String(p.lang ?? 'zh'),
          region: String(p.region ?? ''),
          baseFollowers: num(p.followers),
          baseFollowing: num(p.following, 100),
          verified: !!p.verified,
          ...(p.person && a.people[String(p.person)] ? { person: String(p.person) } : {}),
          open: !!p.open,
          seq: e.seq,
          ...cleanVoice(p.voice, p.stance),
        });
        break;
      case 'sq.post': {
        if (local.has(e.id) || gone.has(e.id)) break;
        const post: SqPost = {
          id: e.id,
          author: e.actor,
          text: String(p.text ?? ''),
          ...(p.image ? { image: String(p.image) } : {}),
          ...(p.trans ? { trans: String(p.trans) } : {}),
          lang: String(p.lang ?? 'zh'),
          tags: Array.isArray(p.tags) ? (p.tags as string[]) : [],
          ...(p.replyTo ? { replyTo: String(p.replyTo) } : {}),
          ...(p.quote ? { quote: String(p.quote) } : {}),
          ago: num(p.ago),
          seq: e.seq,
          ...(e.origin === 'extracted' ? { fromStory: true } : {}),
          baseLikes: num(p.likes),
          baseReposts: num(p.reposts),
          likes: new Set(),
          reposts: new Set(),
          replies: [],
          quotes: [],
        };
        if (!post.replyTo) {
          const lot = parseLottery(post.text, post.tags);
          if (lot) post.lottery = lot;
          if (isLive(post.text, post.tags)) post.live = true;
        }
        st.posts.set(e.id, post);
        if (e.actor === 'user') mine.add(e.id);
        const parent = post.replyTo ? st.posts.get(post.replyTo) : undefined;
        if (parent) {
          parent.replies.push(e.id);
          if (parent.author === 'user' && e.actor !== 'user') st.notices.push({ kind: 'reply', actor: e.actor, post: e.id, seq: e.seq, eventId: e.id });
        } else if (!post.replyTo || !(local.has(post.replyTo) || gone.has(post.replyTo))) st.feed.push({ post: e.id, seq: e.seq });
        const q = post.quote ? st.posts.get(post.quote) : undefined;
        if (q) {
          q.quotes.push(e.id);
          if (q.author === 'user' && e.actor !== 'user') st.notices.push({ kind: 'quote', actor: e.actor, post: e.id, seq: e.seq, eventId: e.id });
        }
        break;
      }
      case 'sq.like':
      case 'sq.unlike':
      case 'sq.repost':
      case 'sq.unrepost': {
        const post = st.posts.get(String(p.post));
        if (!post) break;
        const set = e.type.includes('like') ? post.likes : post.reposts;
        if (e.type.startsWith('sq.un')) {
          set.delete(e.actor);
          if (e.type === 'sq.unrepost') st.feed = st.feed.filter(f => !(f.post === post.id && f.by === e.actor));
        } else if (!set.has(e.actor)) {
          set.add(e.actor);
          if (e.type === 'sq.repost') st.feed.push({ post: post.id, by: e.actor, seq: e.seq });
          if (post.author === 'user' && e.actor !== 'user') st.notices.push({ kind: e.type === 'sq.like' ? 'like' : 'repost', actor: e.actor, post: post.id, seq: e.seq, eventId: e.id });
        }
        break;
      }
      case 'sq.follow':
      case 'sq.unfollow': {
        const target = String(p.target);
        if (e.actor === 'user') {
          if (e.type === 'sq.follow') st.following.add(target);
          else st.following.delete(target);
        } else if (target === 'user') {
          if (e.type === 'sq.follow') {
            if (!st.followers.has(e.actor)) st.notices.push({ kind: 'follow', actor: e.actor, seq: e.seq, eventId: e.id });
            st.followers.add(e.actor);
          } else st.followers.delete(e.actor);
        }
        break;
      }
      case 'sq.dm': {
        const other = e.actor === 'user' ? String(p.to) : e.actor;
        st.dms.set(other, [...(st.dms.get(other) ?? []), e]);
        if (e.actor !== 'user') st.notices.push({ kind: 'dm', actor: e.actor, seq: e.seq, eventId: e.id });
        break;
      }
      case 'sq.delete': {
        const post = st.posts.get(String(p.post));
        if (!post || post.author !== e.actor) break;
        post.deleted = true;
        st.feed = st.feed.filter(f => f.post !== post.id);
        break;
      }
      case 'sq.draw': {
        const post = st.posts.get(String(p.post));
        if (!post?.lottery || post.lottery.drawn) break;
        const winners = Array.isArray(p.winners) ? (p.winners as unknown[]).map(String) : [];
        post.lottery = { ...post.lottery, drawn: winners };
        if (winners.includes('user')) st.notices.push({ kind: 'draw', actor: post.author, post: post.id, seq: e.seq, eventId: e.id });
        break;
      }
      case 'sq.trend': {
        const topics = ((p.topics as SqTrend[]) ?? []).map(t => ({ tag: String(t.tag), heat: num(t.heat), desc: String(t.desc ?? ''), story: !!t.story }));
        if (e.origin !== 'extracted') {
          st.trends = topics;
          break;
        }
        // 正文里写到的热搜：并进现在的榜单（同名的更新说明），不把整张榜换掉
        // 正文没写热度的：排在最上面，按正文里写的先后（第一条最热）
        const top = Math.max(st.trends[0]?.heat ?? 0, ...st.trends.map(x => x.heat), 0);
        const base = Math.max(top + 1, 100000);
        topics.forEach((t, i) => {
          const old = st.trends.findIndex(x => normText(x.tag) === normText(t.tag));
          const item: SqTrend = { ...t, story: true, fromStory: true, heat: t.heat || (old >= 0 ? st.trends[old]!.heat : base + (topics.length - i)) };
          if (old >= 0) st.trends.splice(old, 1);
          st.trends.push(item);
        });
        st.trends.sort((x, y) => y.heat - x.heat);
        st.trends = st.trends.slice(0, 20);
        break;
      }
    }
  }
  st.feed.sort((x, y) => y.seq - x.seq);
  st.notices.sort((x, y) => y.seq - x.seq);
  return st;
}

/** 玩家看不到的帖子：静音 / 屏蔽的账号、含静音词 */
export function hiddenFor(a: Archive, p: SqPost): boolean {
  if (p.author === 'user') return false;
  const me = a.sqMe;
  if (!me) return false;
  if (me.muted?.includes(p.author) || me.blocked?.includes(p.author)) return true;
  const words = me.mutedWords ?? [];
  const text = `${p.text}\n${p.trans ?? ''}`.toLowerCase();
  return words.some(w => w && text.includes(w.toLowerCase()));
}

export function likeCount(p: SqPost): number {
  return p.baseLikes + p.likes.size;
}
export function repostCount(p: SqPost): number {
  return p.baseReposts + p.reposts.size;
}

export function followerCount(st: SquareState, id: string): number {
  const acc = st.accounts.get(id);
  return (acc?.baseFollowers ?? 0) + (st.following.has(id) ? 1 : 0);
}

/** 账号显示名（玩家自己是网名） */
export function sqName(a: Archive, st: SquareState, id: string): string {
  if (id === 'user') return a.sqMe?.name || '我';
  return st.accounts.get(id)?.name || '已注销';
}

export function sqHandle(a: Archive, st: SquareState, id: string): string {
  if (id === 'user') return a.sqMe?.handle || 'me';
  return st.accounts.get(id)?.handle || 'unknown';
}

/** 和玩家有关的广场事件（提供给正文用）：自己发的、回应自己的、私信、认识的人发的 */
export function squareRelated(a: Archive, st: SquareState, e: PhoneEvent): boolean {
  if (!e.type.startsWith('sq.') || e.type === 'sq.account' || e.type === 'sq.like' || e.type === 'sq.unlike') return false;
  if (e.actor === 'user') return e.type !== 'sq.unfollow' && e.type !== 'sq.unrepost';
  if (e.type === 'sq.trend') return ((e.payload.topics as SqTrend[]) ?? []).some(t => t.story);
  if (e.type === 'sq.dm') return e.payload.to === 'user';
  if (e.type === 'sq.follow') return e.payload.target === 'user';
  if (e.type === 'sq.draw') return Array.isArray(e.payload.winners) && (e.payload.winners as unknown[]).includes('user');
  if (e.type === 'sq.delete') return !!st.accounts.get(e.actor)?.person;
  if (st.accounts.get(e.actor)?.person) return e.type === 'sq.post' || e.type === 'sq.repost';
  if (e.type === 'sq.post') {
    const parent = st.posts.get(String(e.payload.replyTo ?? e.payload.quote ?? ''));
    return parent?.author === 'user';
  }
  if (e.type === 'sq.repost') return st.posts.get(String(e.payload.post))?.author === 'user';
  return false;
}

/** 给模型看的一句话 */
export function describeSquare(a: Archive, st: SquareState, e: PhoneEvent, who: (id: string) => string): string {
  const acct = (id: string) => {
    if (id === 'user') return `{{user}}（广场网名「${a.sqMe?.name || '未设置'}」${a.sqMe?.public ? '' : '，别人不知道是 TA'}）`;
    const acc = st.accounts.get(id);
    if (!acc) return '某个账号';
    return `${acc.name}(@${acc.handle})${acc.person ? `，是 ${who(acc.person)} 的${acc.open ? '实名' : '小号（别人看不出是 TA）'}账号` : ''}`;
  };
  const text = (p: Record<string, unknown>) => `${String(p.text ?? '')}${p.trans ? `（中文：${String(p.trans)}）` : ''}${p.image ? ` [图片：${String(p.image)}]` : ''}`;
  const postBrief = (id: unknown) => {
    const p = st.posts.get(String(id));
    return p ? `${sqName(a, st, p.author)} 的帖子「${p.text.slice(0, 40)}」` : '一条帖子';
  };
  const p = e.payload;
  switch (e.type) {
    case 'sq.post':
      return p.replyTo ? `广场 ${acct(e.actor)} 回复了${postBrief(p.replyTo)}：${text(p)}` : p.quote ? `广场 ${acct(e.actor)} 引用转发了${postBrief(p.quote)}：${text(p)}` : `广场 ${acct(e.actor)} 发帖：${text(p)}`;
    case 'sq.repost':
      return `广场 ${acct(e.actor)} 转发了${postBrief(p.post)}`;
    case 'sq.follow':
      return `广场 ${acct(e.actor)} 关注了 ${acct(String(p.target))}`;
    case 'sq.dm':
      return `广场私信 ${acct(e.actor)} → ${acct(String(p.to))}：${text(p)}`;
    case 'sq.delete':
      return `广场 ${acct(e.actor)} 删掉了自己的${postBrief(p.post)}`;
    case 'sq.draw': {
      const post = st.posts.get(String(p.post));
      const names = (Array.isArray(p.winners) ? (p.winners as unknown[]).map(String) : []).map(id => (id === 'user' ? '{{user}}' : sqName(a, st, id)));
      return `广场 ${post ? acct(post.author) : '某个账号'} 的抽奖开奖：${lotteryResultText(names, post?.lottery?.prize ?? '奖品')}`;
    }
    case 'sq.trend':
      return `广场热搜：${((p.topics as SqTrend[]) ?? []).filter(t => t.story).map(t => `#${t.tag}#（${t.desc}）`).join('、')}`;
    default:
      return '';
  }
}

// ---------- 玩家操作 ----------

const dup = (a: Archive, opId: string): OpResult | null => (a.ops[opId] ? { ok: true, eventId: a.ops[opId]!, duplicate: true } : null);
const ok = (e: PhoneEvent): OpResult => ({ ok: true, eventId: e.id, duplicate: false });

export function userSqPost(a: Archive, ctx: ApplyContext, opId: string, input: { text: string; image?: string; replyTo?: string; quote?: string }): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  if (!a.sqMe?.name) return { ok: false, reason: '先设置你的广场账号' };
  const text = input.text.trim().slice(0, 500);
  const image = input.image?.trim().slice(0, 300) ?? '';
  if (!text && !image) return { ok: false, reason: '写点什么再发吧' };
  const st = squareState(a, ctx.chat);
  if (input.replyTo && !st.posts.has(input.replyTo)) return { ok: false, reason: '原帖不存在' };
  if (input.quote && !st.posts.has(input.quote)) return { ok: false, reason: '原帖不存在' };
  return ok(pushEvent(a, ctx, { type: 'sq.post', origin: 'user', actor: 'user', payload: { text, ...(image ? { image } : {}), lang: 'zh', tags: tagsOf(text), ...(input.replyTo ? { replyTo: input.replyTo } : {}), ...(input.quote ? { quote: input.quote } : {}) }, opId }));
}

export function userSqToggle(a: Archive, ctx: ApplyContext, opId: string, kind: 'like' | 'repost', postId: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const post = squareState(a, ctx.chat).posts.get(postId);
  if (!post) return { ok: false, reason: '帖子不存在' };
  const on = (kind === 'like' ? post.likes : post.reposts).has('user');
  if (kind === 'repost' && !on && !a.sqMe?.name) return { ok: false, reason: '先设置你的广场账号' };
  return ok(pushEvent(a, ctx, { type: `sq.${on ? 'un' : ''}${kind}` as PhoneEvent['type'], origin: 'user', actor: 'user', payload: { post: postId }, opId }));
}

export function userSqFollow(a: Archive, ctx: ApplyContext, opId: string, target: string, follow: boolean): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const st = squareState(a, ctx.chat);
  if (!st.accounts.has(target)) return { ok: false, reason: '账号不存在' };
  if (st.following.has(target) === follow) return { ok: false, reason: follow ? '已经关注了' : '没有关注' };
  return ok(pushEvent(a, ctx, { type: follow ? 'sq.follow' : 'sq.unfollow', origin: 'user', actor: 'user', payload: { target }, opId }));
}

export function userSqDm(a: Archive, ctx: ApplyContext, opId: string, to: string, text: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  if (!a.sqMe?.name) return { ok: false, reason: '先设置你的广场账号' };
  if (!squareState(a, ctx.chat).accounts.has(to)) return { ok: false, reason: '账号不存在' };
  const t = text.trim().slice(0, 500);
  if (!t) return { ok: false, reason: '消息不能为空' };
  return ok(pushEvent(a, ctx, { type: 'sq.dm', origin: 'user', actor: 'user', payload: { to, text: t }, opId }));
}

// ---------- 模型提议 ----------

export interface SquareBatch {
  refAccounts: Map<string, string>;
  counts: Record<string, number>;
}

const CAP: Record<string, number> = { 'sq.account': 10, 'sq.post': 20, 'sq.repost': 12, 'sq.like': 40, 'sq.follow': 8, 'sq.dm': 3, 'sq.trend': 1, 'sq.delete': 2 };

type R = { outcome: Outcome; eventId?: string; reason?: string };

export function applySquare(a: Archive, p: Proposal, ctx: ApplyContext, batch: SquareBatch, ref: string): R {
  const type = String(p.type);
  const q = p as Proposal & Record<string, any>;
  batch.counts[type] = (batch.counts[type] ?? 0) + 1;
  if (batch.counts[type]! > (CAP[type] ?? 10)) return { outcome: 'rejected', reason: '超过本轮数量上限' };
  const origin = p.origin === 'extracted' ? 'extracted' : 'npc_initiative';
  const st = squareState(a, ctx.chat, { story: true });
  const resolveAcct = (k: unknown): string | undefined => {
    const s = String(k ?? '');
    if (s.startsWith('$')) return batch.refAccounts.get(s.slice(1));
    return st.accounts.has(s) ? s : undefined;
  };
  const resolvePost = (k: unknown): string | undefined => {
    const s = String(k ?? '');
    if (s.startsWith('$')) return batch.refAccounts.get(`post:${s.slice(1)}`);
    return st.posts.has(s) ? s : undefined;
  };
  if (type === 'sq.account') {
    const acc = q.account ?? {};
    const handle = String(acc.handle ?? '').replace(/^@/, '').replace(/\s+/g, '_').slice(0, 24);
    const name = String(acc.name ?? '').trim().slice(0, 30);
    if (!handle || !name) return { outcome: 'rejected', reason: '账号缺少网名或用户名' };
    if ([...st.accounts.values()].some(x => x.handle.toLowerCase() === handle.toLowerCase())) {
      const same = [...st.accounts.values()].find(x => x.handle.toLowerCase() === handle.toLowerCase())!;
      batch.refAccounts.set(ref, same.id);
      return { outcome: 'noop', reason: '账号已存在' };
    }
    const person = acc.person && a.people[String(acc.person)] && !a.people[String(acc.person)]!.status ? String(acc.person) : undefined;
    if (person && [...st.accounts.values()].some(x => x.person === person)) return { outcome: 'rejected', reason: '这个人已经有账号了' };
    const id = newId('sa');
    const e = pushEvent(a, ctx, {
      type: 'sq.account',
      origin,
      actor: 'system',
      payload: {
        account: id,
        handle,
        name,
        bio: String(acc.bio ?? '').slice(0, 120),
        lang: LANGS[String(acc.lang)] ? String(acc.lang) : 'zh',
        region: String(acc.region ?? '').slice(0, 20),
        followers: num(acc.followers),
        following: num(acc.following, 100),
        ...(acc.verified ? { verified: true } : {}),
        ...(person ? { person, open: !!acc.open } : {}),
        ...cleanVoice(acc.voice, acc.stance),
      },
    });
    batch.refAccounts.set(ref, id);
    return { outcome: 'committed', eventId: e.id };
  }
  if (type === 'sq.trend') {
    const topics = (Array.isArray(q.topics) ? q.topics : []).slice(0, 12).map((t: any) => ({ tag: String(t?.tag ?? '').replace(/^#|#$/g, '').slice(0, 24), heat: num(t?.heat), desc: String(t?.desc ?? '').slice(0, 60), story: !!t?.story })).filter((t: SqTrend) => t.tag);
    if (!topics.length) return { outcome: 'rejected', reason: '热搜为空' };
    if (origin === 'extracted') {
      // 正文里写到的热搜：只记正文提到的那几条（并进现在的榜单）；已经挂着、说明也一样的不再记
      if (ctx.source.kind !== 'reply') return { outcome: 'rejected', reason: '正文里的热搜只在正文后的更新里记' };
      const fresh = topics.slice(0, 5).filter((t: SqTrend) => !st.trends.some(x => x.fromStory && normText(x.tag) === normText(t.tag) && (!t.desc || x.desc === t.desc)));
      if (!fresh.length) return { outcome: 'noop', reason: '这条热搜已经记过了' };
      const e = pushEvent(a, ctx, { type: 'sq.trend', origin, actor: 'system', payload: { topics: fresh.map((t: SqTrend) => ({ ...t, story: true })) } });
      return { outcome: 'committed', eventId: e.id };
    }
    const e = pushEvent(a, ctx, { type: 'sq.trend', origin, actor: 'system', payload: { topics } });
    return { outcome: 'committed', eventId: e.id };
  }
  // 正文里明确写了 {{user}} 在广场上发帖 / 回帖：照记（只在正文后的更新里，origin 必须是 extracted，不能编）
  if (p.actor === 'user' && type === 'sq.post' && origin === 'extracted' && ctx.source.kind === 'reply') {
    if (!a.sqMe?.name) return { outcome: 'rejected', reason: '你还没有广场账号（在广场 App 里设置一个）' };
    const text = String(p.content?.text ?? '').trim().slice(0, 500);
    const image = String(p.content?.image ?? '').trim().slice(0, 300);
    if (!text && !image) return { outcome: 'rejected', reason: '帖子为空' };
    // 删掉过的也算记过（不管是只从手机删、还是剧情里删帖），不然重新提取一次又冒出来
    if (a.events.some(x => x.type === 'sq.post' && x.actor === 'user' && normText(String(x.payload.text || x.payload.image || '')) === normText(text || image) && x.status === 'committed' && isAnchorActive(x.source.anchor, ctx.chat))) return { outcome: 'noop', reason: '这条已经记过了' };
    const replyTo = q.replyTo ? resolvePost(q.replyTo) : undefined;
    const e = pushEvent(a, ctx, { type: 'sq.post', origin: 'extracted', actor: 'user', payload: { text, ...(image ? { image } : {}), lang: 'zh', tags: tagsOf(text), ...(replyTo ? { replyTo } : {}) } });
    batch.refAccounts.set(`post:${ref}`, e.id);
    return { outcome: 'committed', eventId: e.id };
  }
  // 正文里明确写了 {{user}} 在广场上给谁发了私信：原话在正文或玩家输入里找得到才记
  if (p.actor === 'user' && type === 'sq.dm' && origin === 'extracted' && ctx.source.kind === 'reply') {
    if (!a.sqMe?.name) return { outcome: 'rejected', reason: '你还没有广场账号（在广场 App 里设置一个）' };
    const to = resolveAcct(q.to);
    if (!to) return { outcome: 'rejected', reason: '私信对象的账号不存在' };
    const text = String(p.content?.text ?? '').trim().slice(0, 500);
    if (!text) return { outcome: 'rejected', reason: '私信为空' };
    const qt = normalizeForQuote(text);
    if (!qt || !(normalizeForQuote(ctx.storyText ?? '').includes(qt) || normalizeForQuote(ctx.userInput ?? '').includes(qt))) return { outcome: 'rejected', reason: '正文里没找到这条私信的原话，没有记' };
    if (a.events.some(x => x.type === 'sq.dm' && x.actor === 'user' && x.payload.to === to && normText(String(x.payload.text ?? '')) === normText(text) && x.status === 'committed' && isAnchorActive(x.source.anchor, ctx.chat))) return { outcome: 'noop', reason: '这条已经记过了' };
    const e = pushEvent(a, ctx, { type: 'sq.dm', origin: 'extracted', actor: 'user', payload: { to, text, lang: 'zh' } });
    return { outcome: 'committed', eventId: e.id };
  }
  if (p.actor === 'user') return { outcome: 'rejected', reason: '模型不能替玩家在广场上操作' };
  const actor = resolveAcct(p.actor);
  if (!actor) return { outcome: 'rejected', reason: '账号不存在' };
  const owner = st.accounts.get(actor)?.person;
  if (owner && a.people[owner]?.status) return { outcome: 'rejected', reason: `${a.people[owner]!.name} 已经不能用手机了` };
  // 玩家的隐私设置：屏蔽、保护帖子、私信权限
  const me = a.sqMe;
  const touched = type === 'sq.post' ? [q.replyTo, q.quote] : type === 'sq.like' || type === 'sq.repost' ? [p.post] : [];
  const touchesUser = touched.some(k => k && st.posts.get(resolvePost(k) ?? '')?.author === 'user');
  if (me?.blocked?.includes(actor) && (touchesUser || (type === 'sq.follow' && q.target === 'user') || type === 'sq.dm')) return { outcome: 'rejected', reason: '这个账号已被你屏蔽' };
  if (me?.locked && touchesUser) {
    if (!st.followers.has(actor)) return { outcome: 'rejected', reason: '你的帖子受保护，只有关注你的人能看到' };
    if (type === 'sq.repost' || (type === 'sq.post' && q.quote && st.posts.get(resolvePost(q.quote) ?? '')?.author === 'user')) return { outcome: 'rejected', reason: '受保护的帖子不能转发' };
  }
  if (type === 'sq.dm' && (me?.dmFrom === 'none' || (me?.dmFrom === 'following' && !st.following.has(actor)))) return { outcome: 'rejected', reason: '你关闭了这个账号的私信' };
  switch (type) {
    case 'sq.post': {
      const text = String(p.content?.text ?? '').trim().slice(0, 500);
      const image = String(p.content?.image ?? '').trim().slice(0, 300);
      if (!text && !image) return { outcome: 'rejected', reason: '帖子为空' };
      // 同一个账号发过一模一样的帖子（多半是正文又写了一遍）：只收一次
      if (a.events.some(x => x.type === 'sq.post' && x.actor === actor && x.status === 'committed' && isAnchorActive(x.source.anchor, ctx.chat) && normText(String(x.payload.text || x.payload.image || '')) === normText(text || image))) return { outcome: 'noop', reason: '这条已经记过了' };
      const replyTo = q.replyTo ? resolvePost(q.replyTo) : undefined;
      const quote = q.quote ? resolvePost(q.quote) : undefined;
      if (q.replyTo && !replyTo) return { outcome: 'rejected', reason: '回复的帖子不存在' };
      const lang = LANGS[String(q.lang)] ? String(q.lang) : (st.accounts.get(actor)?.lang ?? 'zh');
      const trans = String((p.content as any)?.trans ?? '').trim().slice(0, 500);
      const e = pushEvent(a, ctx, {
        type: 'sq.post',
        origin,
        actor,
        payload: {
          text,
          ...(image ? { image } : {}),
          ...(trans && lang !== 'zh' ? { trans } : {}),
          lang,
          tags: Array.isArray(q.tags) ? q.tags.map((x: unknown) => String(x).replace(/^#|#$/g, '').slice(0, 24)).slice(0, 6) : tagsOf(text),
          ...(replyTo ? { replyTo } : {}),
          ...(quote ? { quote } : {}),
          ago: Math.min(60 * 24 * 7, num(q.ago)),
          likes: Math.min(5_000_000, num(q.likes)),
          reposts: Math.min(1_000_000, num(q.reposts)),
        },
      });
      batch.refAccounts.set(`post:${ref}`, e.id);
      return { outcome: 'committed', eventId: e.id };
    }
    case 'sq.like':
    case 'sq.repost': {
      const post = resolvePost(p.post);
      if (!post) return { outcome: 'rejected', reason: '帖子不存在' };
      const cur = st.posts.get(post);
      if (cur && (type === 'sq.like' ? cur.likes : cur.reposts).has(actor)) return { outcome: 'noop' };
      const e = pushEvent(a, ctx, { type: type as PhoneEvent['type'], origin, actor, payload: { post } });
      return { outcome: 'committed', eventId: e.id };
    }
    case 'sq.follow': {
      const target = q.target === 'user' ? 'user' : resolveAcct(q.target);
      if (!target) return { outcome: 'rejected', reason: '关注对象不存在' };
      if (target === 'user' && st.followers.has(actor)) return { outcome: 'noop' };
      const e = pushEvent(a, ctx, { type: 'sq.follow', origin, actor, payload: { target } });
      return { outcome: 'committed', eventId: e.id };
    }
    case 'sq.dm': {
      const text = String(p.content?.text ?? '').trim().slice(0, 500);
      if (!text) return { outcome: 'rejected', reason: '私信为空' };
      if (origin === 'extracted' && a.events.some(x => x.type === 'sq.dm' && x.actor === actor && x.status === 'committed' && isAnchorActive(x.source.anchor, ctx.chat) && normText(String(x.payload.text ?? '')) === normText(text))) return { outcome: 'noop', reason: '这条已经记过了' };
      const lang = st.accounts.get(actor)?.lang ?? 'zh';
      const trans = String((p.content as any)?.trans ?? '').trim().slice(0, 500);
      const e = pushEvent(a, ctx, { type: 'sq.dm', origin, actor, payload: { to: 'user', text, lang, ...(trans && lang !== 'zh' ? { trans } : {}) } });
      return { outcome: 'committed', eventId: e.id };
    }
    case 'sq.delete': {
      const post = resolvePost(p.post);
      const cur = post ? st.posts.get(post) : undefined;
      if (!post || !cur) return { outcome: 'rejected', reason: '帖子不存在' };
      if (cur.author !== actor) return { outcome: 'rejected', reason: '只能删自己发的帖子' };
      if (cur.deleted) return { outcome: 'noop', reason: '已经删过了' };
      const e = pushEvent(a, ctx, { type: 'sq.delete', origin, actor, payload: { post } });
      return { outcome: 'committed', eventId: e.id };
    }
    default:
      return { outcome: 'rejected', reason: `不支持的广场操作「${type}」` };
  }
}
