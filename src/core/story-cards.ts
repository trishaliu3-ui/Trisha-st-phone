/**
 * 正文里的手机卡片（任务 2.7）：一楼正文后收进手机的广场帖子、热搜、广场私信、朋友圈评论、
 * 通话、信、日历、小游戏、心动上的约，按手机里的样子做成只读卡片的数据。
 *
 * - 只取挂在这一楼（这个 swipe）上、还生效、没被撤掉的记录；
 * - 每张卡带上 match：正文里可能原样出现的文字（帖子原文、热搜话题……），界面用它把卡片放到正文里原来那一段的位置；
 * - 这里只算数据，不碰页面，方便单元测试。界面在 src/ui/story-cards.ts。
 */
import { idSet, isAnchorActive, type ChatView } from './archive.ts';
import { GAME_INFO } from './games.ts';
import { momentStates } from './social.ts';
import { likeCount, repostCount, sqHandle, sqName, squareState, type SquareState } from './square.ts';
import type { Archive, PhoneEvent } from './types.ts';
import { displayName } from './views.ts';
import { normText } from './who.ts';
import type { GameKind } from './types.ts';

export type StoryCard =
  | { kind: 'sq.post'; ids: string[]; name: string; handle: string; text: string; trans?: string; image?: string; likes: number; reposts: number; mine: boolean; replyTo?: string; match: string[] }
  | { kind: 'sq.trend'; ids: string[]; items: { rank: number; tag: string; heat: number; desc: string }[]; match: string[] }
  | { kind: 'sq.dm'; ids: string[]; name: string; lines: { mine: boolean; text: string }[]; match: string[] }
  | { kind: 'moment.comment'; ids: string[]; owner: string; post: string; lines: { name: string; text: string }[]; match: string[] }
  | { kind: 'call'; ids: string[]; name: string; outgoing: boolean; video: boolean; result: string; secs: number; summary: string; voicemail?: string; match: string[] }
  | { kind: 'mail'; ids: string[]; from: string; to: string; subject: string; excerpt: string; match: string[] }
  | { kind: 'calendar'; ids: string[]; title: string; date: string; time?: string; place?: string; match: string[] }
  | { kind: 'game'; ids: string[]; name: string; with: string; result: string; match: string[] }
  | { kind: 'dating'; ids: string[]; name: string; what: 'meet' | 'cancel' | 'met'; when?: string; place?: string; match: string[] };

export const STORY_CARD_TYPES = ['sq.post', 'sq.trend', 'sq.dm', 'moment.comment', 'call.log', 'mail.send', 'calendar.add', 'game.result', 'dating.story'];

const clip = (s: string, n: number) => (Array.from(s).length > n ? `${Array.from(s).slice(0, n).join('')}…` : s);

const CALL_RESULT: Record<string, string> = { done: '已接通', missed: '未接', declined: '被挂断', cancelled: '已取消', unreachable: '打不通' };

/** 这一楼正文后收进手机、要在正文里显示成卡片的记录 */
export function storyCardEvents(a: Archive, view: ChatView, anchor: { mid: string; swipe: number }): PhoneEvent[] {
  const revoked = idSet(a.revokedEvents);
  const deleted = idSet(a.deletedEvents);
  return a.events.filter(
    e =>
      STORY_CARD_TYPES.includes(e.type) &&
      e.source.kind === 'reply' &&
      e.source.anchor?.mid === anchor.mid &&
      e.source.anchor?.swipe === anchor.swipe &&
      e.status === 'committed' &&
      !revoked.has(e.id) &&
      !deleted.has(e.id) &&
      isAnchorActive(e.source.anchor, view),
  );
}

/** 把这一楼的记录做成卡片：同一个人的广场私信、同一条动态下的评论合成一张；热搜合成一张榜 */
export function storyCards(a: Archive, view: ChatView, anchor: { mid: string; swipe: number }, sq?: SquareState | (() => SquareState)): StoryCard[] {
  const events = storyCardEvents(a, view, anchor);
  if (!events.length) return [];
  const needSq = events.some(e => e.type.startsWith('sq.'));
  const st = needSq ? (typeof sq === 'function' ? sq() : (sq ?? squareState(a, view))) : undefined;
  const out: StoryCard[] = [];
  const dmCards = new Map<string, Extract<StoryCard, { kind: 'sq.dm' }>>();
  const comCards = new Map<string, Extract<StoryCard, { kind: 'moment.comment' }>>();
  let trend: Extract<StoryCard, { kind: 'sq.trend' }> | undefined;
  const moments = events.some(e => e.type === 'moment.comment') ? momentStates(a, view) : [];
  for (const e of events) {
    const p = e.payload;
    switch (e.type) {
      case 'sq.post': {
        if (!st) break;
        const post = st.posts.get(e.id);
        if (!post) break; // 删掉了
        const parent = post.replyTo ? st.posts.get(post.replyTo) : undefined;
        out.push({
          kind: 'sq.post',
          ids: [e.id],
          name: sqName(a, st, e.actor),
          handle: sqHandle(a, st, e.actor),
          text: post.text,
          ...(post.trans ? { trans: post.trans } : {}),
          ...(post.image ? { image: post.image } : {}),
          likes: likeCount(post),
          reposts: repostCount(post),
          mine: e.actor === 'user',
          ...(parent ? { replyTo: sqName(a, st, parent.author) } : {}),
          match: [post.text],
        });
        break;
      }
      case 'sq.trend': {
        if (!st) break;
        const topics = (Array.isArray(p.topics) ? (p.topics as { tag?: unknown }[]) : []).map(t => String(t.tag ?? '')).filter(Boolean);
        // 只给正文里写到的那几条（刷新出来的整张榜不是正文里的事）
        if (e.origin !== 'extracted') break;
        trend ??= { kind: 'sq.trend', ids: [], items: [], match: [] };
        trend.ids.push(e.id);
        for (const tag of topics) {
          const rank = st.trends.findIndex(t => normText(t.tag) === normText(tag));
          if (rank < 0 || trend.items.some(i => normText(i.tag) === normText(tag))) continue;
          const t = st.trends[rank]!;
          trend.items.push({ rank: rank + 1, tag: t.tag, heat: t.heat, desc: t.desc });
          trend.match.push(t.tag);
        }
        break;
      }
      case 'sq.dm': {
        if (!st) break;
        const other = e.actor === 'user' ? String(p.to) : e.actor;
        const text = String(p.text ?? (p.content as { text?: string } | undefined)?.text ?? '');
        if (!text) break;
        let c = dmCards.get(other);
        if (!c) {
          c = { kind: 'sq.dm', ids: [], name: sqName(a, st, other), lines: [], match: [] };
          dmCards.set(other, c);
          out.push(c);
        }
        c.ids.push(e.id);
        c.lines.push({ mine: e.actor === 'user', text });
        c.match.push(text);
        break;
      }
      case 'moment.comment': {
        const m = moments.find(x => x.id === String(p.post));
        const text = String(p.text ?? '');
        if (!m || !text) break;
        let c = comCards.get(m.id);
        if (!c) {
          c = { kind: 'moment.comment', ids: [], owner: displayName(a, m.actor), post: clip(m.text, 40), lines: [], match: [] };
          comCards.set(m.id, c);
          out.push(c);
        }
        c.ids.push(e.id);
        c.lines.push({ name: displayName(a, e.actor), text });
        c.match.push(text);
        break;
      }
      case 'call.log': {
        const caller = String(p.caller ?? 'user');
        const other = caller === 'user' ? String(p.with ?? '') : caller;
        const vm = p.voicemail as { text?: string } | undefined;
        out.push({
          kind: 'call',
          ids: [e.id],
          name: displayName(a, other),
          outgoing: caller === 'user',
          video: p.kind === 'video',
          result: CALL_RESULT[String(p.result ?? 'done')] ?? '已接通',
          secs: Math.max(0, Number(p.secs) || 0),
          summary: String(p.summary ?? ''),
          ...(vm?.text ? { voicemail: String(vm.text) } : {}),
          match: vm?.text ? [String(vm.text)] : [],
        });
        break;
      }
      case 'mail.send': {
        const ext = p.ext as { name?: string } | undefined;
        const from = e.actor === 'user' ? displayName(a, 'user') : ext?.name ? String(ext.name) : displayName(a, e.actor);
        const to = String(p.to ?? '') === 'user' ? displayName(a, 'user') : ext?.name && e.actor === 'user' ? String(ext.name) : displayName(a, String(p.to ?? ''));
        const body = String(p.text ?? '');
        out.push({ kind: 'mail', ids: [e.id], from, to, subject: String(p.subject ?? ''), excerpt: clip(body.replace(/\s+/g, ' ').trim(), 60), match: [body, String(p.subject ?? '')].filter(Boolean) });
        break;
      }
      case 'calendar.add': {
        if (e.origin !== 'extracted') break;
        out.push({
          kind: 'calendar',
          ids: [e.id],
          title: String(p.title ?? ''),
          date: String(p.date ?? ''),
          ...(p.time ? { time: String(p.time) } : {}),
          ...(p.place ? { place: String(p.place) } : {}),
          match: [],
        });
        break;
      }
      case 'game.result': {
        out.push({
          kind: 'game',
          ids: [e.id],
          name: String(p.kindName ?? GAME_INFO[p.kind as GameKind]?.name ?? '小游戏'),
          with: displayName(a, String(p.with ?? '')),
          result: String(p.result ?? ''),
          match: [],
        });
        break;
      }
      case 'dating.story': {
        const prof = a.dating?.profiles?.find(x => x.id === String(p.match));
        const what = p.what === 'met' ? 'met' : p.what === 'cancel' ? 'cancel' : 'meet';
        const meet = p.meet as { when?: string; where?: string } | undefined;
        out.push({
          kind: 'dating',
          ids: [e.id],
          name: prof?.nick ?? '心动上的人',
          what,
          ...(meet?.when ? { when: String(meet.when) } : {}),
          ...(meet?.where ? { place: String(meet.where) } : {}),
          match: [],
        });
        break;
      }
    }
  }
  if (trend?.items.length) {
    trend.items.sort((x, y) => x.rank - y.rank);
    out.unshift(trend);
  }
  return out;
}

/** 去掉 needle 以后这一段还剩多少“别的话”（标点、引号、序号、“热搜”“爆”这类标签不算） */
export function leftoverLen(run: string, needle: string): number {
  const r = normText(run);
  const n = normText(needle);
  if (!n || !r.includes(n)) return Infinity;
  return Array.from(r.replace(n, '').replace(/\d+/g, '').replace(/热搜|爆|热|新|沸|榜|第|广场|微博|私信|评论|朋友圈|回复/g, '')).length;
}

export interface CardPlace {
  /** 卡片在 storyCards 返回数组里的下标 */
  card: number;
  /** 正文里的第几段到第几段（含） */
  start: number;
  end: number;
  /** true：这几段就是卡片的内容，换成卡片（原文藏在后面）；false：只把卡片放在这几段后面 */
  replace: boolean;
}

/** 一段里“别的话”不超过这么多字：这段就是那条帖子 / 那条热搜本身，可以换成卡片 */
export const REPLACE_SLACK = 16;
/** 太短的文字不拿来找位置（一两个字到处都是） */
const MIN_NEEDLE = 4;

/**
 * 卡片放在正文的哪里。runs 是正文按段（换行）切开的文字。
 * - 卡片的每个 match 都去找“包含它的那一段”；
 * - 找到的几段挨在一起（中间只隔空行）就算一块；只要每段剩下的话都很少，就整块换成卡片；否则卡片放在最后一段后面；
 * - 一段只归一张卡；找不到的卡片不在这里（界面放到这一楼末尾）。
 */
export function placeCards(runs: string[], cards: { match: string[] }[]): CardPlace[] {
  const used = new Set<number>();
  const out: CardPlace[] = [];
  cards.forEach((c, ci) => {
    const hits: { idx: number; left: number }[] = [];
    for (const m of c.match) {
      if (normText(m).length < 2) continue;
      let best = -1;
      let bestLeft = Infinity;
      runs.forEach((r, i) => {
        if (used.has(i)) return;
        const left = leftoverLen(r, m);
        if (left < bestLeft) {
          best = i;
          bestLeft = left;
        }
      });
      // 很短的（热搜话题）要求这一段基本就是它，免得正文里随口提到同一个词也被当成热搜
      if (best >= 0 && (normText(m).length >= MIN_NEEDLE || bestLeft <= REPLACE_SLACK)) hits.push({ idx: best, left: bestLeft });
    }
    if (!hits.length) return;
    hits.sort((x, y) => x.idx - y.idx);
    // 取第一块挨着的（中间只隔空段）
    const block = [hits[0]!];
    for (const h of hits.slice(1)) {
      const prev = block.at(-1)!;
      const between = runs.slice(prev.idx + 1, h.idx);
      if (h.idx === prev.idx) continue;
      if (between.every(r => !normText(r) || isListGlue(r))) block.push(h);
      else break;
    }
    const start = block[0]!.idx;
    const end = block.at(-1)!.idx;
    const replace = block.every(b => b.left <= REPLACE_SLACK) && runs.slice(start, end + 1).every((r, i) => block.some(b => b.idx === start + i) || !normText(r) || isListGlue(r));
    for (let i = start; i <= end; i++) used.add(i);
    out.push({ card: ci, start, end, replace });
  });
  return out.sort((x, y) => x.start - y.start);
}

/** 列表里夹着的、没有内容的行（“热搜榜：”“——”） */
function isListGlue(r: string): boolean {
  const t = normText(r).replace(/热搜榜?|广场|微博|实时|榜单|前\d+|top\d+/g, '');
  return t.length === 0;
}
