/**
 * 人物分享的“真东西”：好物里的商品、广场上的帖子、TA 自己的朋友圈、你音乐里的歌、你书架上的书。
 * - 交给模型一份短清单（带 ID），人物分享时写 source 和 ref，程序按 ID 找到实物，标题和内容用实物的。
 * - 点开分享卡片就是那件商品 / 那条帖子 / 那首歌，而不是一段文字。
 * - 找不到对应的东西就当普通链接（只有标题和一句话）。
 * - 隐私：只列人物本来就能看到的东西（公开的商品和帖子、TA 自己发的朋友圈）；你的歌单、书架只有在你分享过时 TA 才知道。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { formatMoney, momentStates } from './social.ts';
import { shopState } from './shop.ts';
import { squareState } from './square.ts';
import type { Archive, ShareContent } from './types.ts';

/** 宿主层给的：你音乐里、书架上的东西（存在浏览器里，存档里没有） */
export interface ShareCatalog {
  music?: { id: string; title: string; artist?: string }[];
  books?: { id: string; title: string; author?: string }[];
}

/** 你分享过给这个人的歌、书（TA 知道你有） */
function sharedTo(a: Archive, pid: string, source: string): Set<string> {
  const out = new Set<string>();
  for (const e of a.events) {
    if (e.type !== 'dm.send' || e.actor !== 'user' || e.payload.to !== pid) continue;
    const sh = e.payload.share as ShareContent | undefined;
    if (sh?.source === source && sh.ref) out.add(sh.ref);
  }
  return out;
}

/** 给模型的清单：这个人能分享给 {{user}} 的东西 */
export function shareables(a: Archive, chat: ChatView, pid: string | null, cat: ShareCatalog = {}): string[] {
  const lines: string[] = [];
  const shop = [...shopState(a, chat).items.values()];
  // 挑几件：最近出现的在前，再随手带几件常备的
  const pick = [...shop.filter(x => !x.id.startsWith('base_')).slice(-6), ...shop.filter(x => x.id.startsWith('base_')).filter((_, i) => (i + a.seq) % 5 === 0).slice(0, 4)];
  if (pick.length) lines.push(`好物商品：${pick.map(x => `${x.id}「${x.name}」${formatMoney(x.price)}`).join('；')}`);
  const sq = squareState(a, chat);
  const posts = [...sq.posts.values()].filter(p => !p.replyTo && p.author !== 'user').slice(-5);
  if (posts.length) lines.push(`广场帖子：${posts.map(p => `${p.id}「${p.text.slice(0, 24)}」`).join('；')}`);
  if (!pid) return lines;
  const name = a.people[pid]?.name ?? pid;
  const own = momentStates(a, chat).filter(m => m.actor === pid).slice(-3);
  if (own.length) lines.push(`${name}自己的朋友圈：${own.map(m => `${m.id}「${m.text.slice(0, 20)}」`).join('；')}`);
  const songs = sharedTo(a, pid, 'music');
  const music = (cat.music ?? []).filter(t => songs.has(t.id));
  if (music.length) lines.push(`{{user}} 分享给${name}的歌：${music.slice(-5).map(t => `${t.id}《${t.title}》`).join('；')}`);
  return lines;
}

/** 模型给的分享 → 实物；没有 ref 或找不到就当链接 */
export function resolveShare(a: Archive, chat: ChatView, raw: Partial<ShareContent> | undefined, cat: ShareCatalog = {}): ShareContent | null {
  if (!raw) return null;
  const src = String(raw.source ?? '').trim();
  const ref = String(raw.ref ?? '').trim();
  if (src === 'shop' && ref) {
    const it = shopState(a, chat).items.get(ref);
    if (it) return { source: 'shop', title: it.name, desc: `${formatMoney(it.price)} · ${it.shop}\n${it.desc}`, ref: it.id };
  }
  if (src === 'square' && ref) {
    const sq = squareState(a, chat);
    const p = sq.posts.get(ref);
    if (p) {
      const acc = sq.accounts.get(p.author);
      return { source: 'square', title: acc ? `${acc.name} @${acc.handle}` : '广场', desc: p.text, ref: p.id, ...(acc ? { author: acc.name } : {}) };
    }
  }
  if (src === 'moment' && ref) {
    const m = momentStates(a, chat).find(x => x.id === ref && x.visibility !== 'private');
    if (m) return { source: 'moment', title: `${a.people[m.actor]?.name ?? ''}的朋友圈`, desc: m.text, ref: m.id, author: a.people[m.actor]?.name ?? '' };
  }
  if (src === 'music' && ref) {
    const t = cat.music?.find(x => x.id === ref);
    if (t) return { source: 'music', title: `《${t.title}》${t.artist ? ` - ${t.artist}` : ''}`, desc: String(raw.desc ?? '').slice(0, 300), ref: t.id, ...(t.artist ? { author: t.artist } : {}) };
  }
  const title = String(raw.title ?? '').trim().slice(0, 80);
  const desc = String(raw.desc ?? '').trim().slice(0, 600);
  if (!title && !desc) return null;
  // 歌、书：找不到实物（不在你的音乐和书架里，比如正文里人物发来的）也保留歌、书的样子，只是点开看介绍
  if ((src === 'music' || src === 'book') && title) {
    const author = String(raw.author ?? '').trim().slice(0, 40);
    const named = /[《「“]/.test(title) ? title : `《${title}》`;
    return { source: src, title: src === 'music' && author && !named.includes(author) ? `${named} - ${author}` : named, desc, ...(author ? { author } : {}) };
  }
  return { source: 'link', title: title || desc.slice(0, 20), desc };
}

/** 人物收藏的歌（{{user}} 分享给 TA、TA 喜欢的） */
export function likedSongs(a: Archive, chat: ChatView, pid: string): { ref: string; title: string }[] {
  return a.events.filter(e => e.type === 'music.like' && e.actor === pid && isEventEffective(a, e, chat)).map(e => ({ ref: String(e.payload.ref), title: String(e.payload.title ?? '') }));
}
