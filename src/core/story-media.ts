/**
 * 任务 2.6：正文里写到的歌、书、小游戏。
 *
 * - 人物在正文里给{{user}}发来一首歌、一本书（链接、片段）：照样是 dm.send 的分享卡片，
 *   source 保持 music / book（卡片上是音乐、书的样子），找不到实物就只有标题和介绍（见 share-ref.ts 的 resolveShare）。
 * - 正文里{{user}}和人物在手机上玩的小游戏有了结果：记一条 game.result（origin extracted，标“正文里”），
 *   进 游园会 → 最近；同一局只记一次。和 App 里自己玩的一样，会给正文和记忆摘要。
 * - {{user}}自己的歌单、书架存在浏览器里，不跟剧情走，正文里“在听什么”“在看什么”不写进去（见待你决定）。
 */
import { isAnchorActive, isEventEffective, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type Outcome } from './apply.ts';
import { timeline } from './clock.ts';
import { GAME_INFO } from './games.ts';
import type { Proposal } from './protocol.ts';
import { normText } from './who.ts';
import type { Archive, GameKind } from './types.ts';

/** 正文里出现这些词时，正文后更新才带“歌、书、小游戏”那条规则（提示词短一点） */
export const MEDIA_WORDS = /歌|音乐|专辑|小说|《|五子棋|下棋|游戏|一局|对局|开黑|排位|真心话|大冒险|海龟汤|接龙|飞花令|你说我猜/;

export function mediaMentioned(text: string): boolean {
  return MEDIA_WORDS.test(text);
}

/** 游戏名 → 游园会里的游戏（认得的给 kind，认不得的只留名字） */
export function gameKindOf(name: string): GameKind | undefined {
  const n = normText(name);
  if (!n) return undefined;
  for (const [k, v] of Object.entries(GAME_INFO) as [GameKind, { name: string }][]) {
    if (k === name.trim()) return k;
    const full = normText(v.name);
    if (full === n || full.includes(n) || n.includes(full)) return k;
  }
  if (/飞花令|成语接龙|接龙/.test(name)) return 'chain';
  if (/真心话|大冒险/.test(name)) return 'truth';
  return undefined;
}

export interface StoryGame {
  id: string;
  with: string;
  name: string;
  result: string;
  highlight?: string;
  createdAt: number;
}

/** 正文里收进来的对局结果（还在这条剧情线上的），新的在前 */
export function storyGames(a: Archive, chat: ChatView): StoryGame[] {
  return a.events
    .filter(e => e.type === 'game.result' && e.origin === 'extracted' && isEventEffective(a, e, chat))
    .map(e => ({
      id: e.id,
      with: String(e.payload.with ?? ''),
      name: String(e.payload.kindName ?? GAME_INFO[e.payload.kind as GameKind]?.name ?? '小游戏'),
      result: String(e.payload.result ?? ''),
      ...(e.payload.highlight ? { highlight: String(e.payload.highlight) } : {}),
      createdAt: e.createdAt,
    }))
    .reverse();
}

/** 同一局：同一个人、同一个游戏，剧情时间三小时内（没有剧情时间就按现实三小时）已经记过（正文里的、App 里玩的都算） */
const SAME_GAME_MIN = 180;
function sameStoryGame(a: Archive, chat: ChatView, withId: string, name: string, nowMs: number): boolean {
  const n = normText(name);
  const cands = a.events.filter(
    e =>
      e.type === 'game.result' &&
      e.status !== 'rejected' &&
      String(e.payload.with ?? '') === withId &&
      normText(String(e.payload.kindName ?? GAME_INFO[e.payload.kind as GameKind]?.name ?? '')) === n &&
      (e.origin === 'extracted' ? isAnchorActive(e.source.anchor, chat) : isEventEffective(a, e, chat)),
  );
  if (!cands.length) return false;
  const tl = timeline(a, chat);
  if (tl.now.source === 'real') return cands.some(e => Math.abs(nowMs - e.createdAt) < SAME_GAME_MIN * 60000);
  return cands.some(e => {
    const at = tl.at.get(e.id);
    return at === undefined || Math.abs(tl.now.minutes - at) < SAME_GAME_MIN;
  });
}

/** game.result（来自正文后更新）：只收正文里写明的 */
export function applyStoryGame(a: Archive, p: Proposal, ctx: ApplyContext, resolvePerson: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  const x = p as Proposal & { with?: unknown; game?: unknown; result?: unknown; highlight?: unknown };
  if (p.origin !== 'extracted' || ctx.source.kind !== 'reply') return { outcome: 'rejected', reason: '小游戏的结果只记正文里写明的（App 里玩的程序自己会记）' };
  const ref = x.with ?? (p.actor && p.actor !== 'user' ? p.actor : p.to);
  const pid = resolvePerson(ref === undefined || ref === null ? undefined : String(ref));
  if (pid === 'failed') return { outcome: 'rejected', reason: '依赖的提议未通过' };
  if (!pid || !a.people[pid]) return { outcome: 'needs_info', reason: '不清楚是和谁玩的' };
  const name = String(x.game ?? '').trim().slice(0, 20);
  const result = String(x.result ?? p.content?.text ?? '').trim().slice(0, 80);
  if (!name) return { outcome: 'needs_info', reason: '没写是什么游戏' };
  if (!result) return { outcome: 'needs_info', reason: '没写结果' };
  const kind = gameKindOf(name);
  const label = kind ? GAME_INFO[kind].name : name;
  if (sameStoryGame(a, ctx.chat, pid, label, ctx.now)) return { outcome: 'noop', reason: '这局已经记过了' };
  const highlight = String(x.highlight ?? '').trim().slice(0, 200);
  const e = pushEvent(a, ctx, {
    type: 'game.result',
    origin: 'extracted',
    actor: 'user',
    payload: { with: pid, ...(kind ? { kind } : { kindName: name }), result, ...(highlight ? { highlight } : {}) },
  });
  return { outcome: 'committed', eventId: e.id };
}
