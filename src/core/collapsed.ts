/**
 * 收起后的小手机（3.6）：收起时也要看得到、能处理的事。
 * - 待确认：正文里你好像回了谁 / 发了朋友圈 / 花了钱，原话对不上，等你点头。收起时小图标上有黄色标记，点标记直达。
 * - 来电：收起时弹出来电卡片（接听 / 拒绝），小图标在响。
 * 这里只算“该显示什么”，画在 src/ui/phone.ts。
 */
import type { ChatView } from './archive.ts';
import { pendingMoments } from './social.ts';
import { pendingPays } from './story-pay.ts';
import type { Archive } from './types.ts';
import { convList } from './views.ts';

/** 一处等你确认的地方：点开去哪 */
export interface PendingSpot {
  kind: 'conv' | 'moments' | 'pay';
  /** 会话（kind 为 conv 时） */
  key?: string;
  group?: boolean;
  title: string;
  /** 这一处有几条 */
  n: number;
}

/** 所有等你确认的地方，按“最该先处理”的顺序（聊天 → 朋友圈 → 钱包）。和通知中心里的“待确认”是同一批。 */
export function pendingSpots(a: Archive, chat: ChatView): PendingSpot[] {
  const out: PendingSpot[] = [];
  for (const c of convList(a, chat)) if (c.pending) out.push({ kind: 'conv', key: c.key, group: !!c.group, title: c.title, n: c.pending });
  const pm = pendingMoments(a, chat).length;
  if (pm) out.push({ kind: 'moments', title: '朋友圈', n: pm });
  const pp = pendingPays(a, chat).length;
  if (pp) out.push({ kind: 'pay', title: '钱包', n: pp });
  return out;
}

export function pendingTotal(spots: PendingSpot[]): number {
  return spots.reduce((n, x) => n + x.n, 0);
}

/** 一句话说清楚在等什么（横幅、小图标的提示文字用） */
export function pendingLine(spots: PendingSpot[]): string {
  const total = pendingTotal(spots);
  if (!total) return '';
  const first = spots[0]!;
  const what = first.kind === 'conv' ? `正文里你好像回了${first.title} ${first.n} 句` : first.kind === 'moments' ? `正文里你好像发了 ${first.n} 条朋友圈或评论` : `正文里写到你花了 ${first.n} 笔钱`;
  return spots.length > 1 ? `${what}，还有 ${spots.length - 1} 处，点开确认要不要记进手机` : `${what}，点开确认要不要记进手机`;
}

export interface Ringing {
  name: string;
  video: boolean;
}

export interface LauncherFace {
  /** 红色角标（未读） */
  badge: string;
  /** 黄色角标（待确认） */
  pend: string;
  /** 小图标的状态：在响 / 正在从正文更新 / 平常 */
  tone: 'ring' | 'busy' | 'idle';
  /** 鼠标悬停、读屏时说的话 */
  title: string;
}

const BASE_TITLE = 'SillyPhone Duo · 特蕾莎小手机（Alt+P）';

const count = (n: number) => (n > 99 ? '99+' : n > 0 ? String(n) : '');

/** 收起时小图标长什么样 */
export function launcherFace(i: { unread: number; pending: number; ringing?: Ringing | null; busy?: string }): LauncherFace {
  const bits: string[] = [];
  if (i.ringing) bits.push(`${i.ringing.name}${i.ringing.video ? '邀请你视频通话' : '来电'}`);
  if (i.pending) bits.push(`${i.pending} 条待确认（点黄色标记直接去确认）`);
  if (i.unread) bits.push(`${i.unread} 条未读`);
  if (i.busy) bits.push(i.busy);
  return {
    badge: count(i.unread),
    pend: count(i.pending),
    tone: i.ringing ? 'ring' : i.busy ? 'busy' : 'idle',
    title: bits.length ? `${bits.join(' · ')}\n${BASE_TITLE}` : BASE_TITLE,
  };
}

/**
 * 待确认变多时要不要弹一次横幅（收起时才弹；打开着的时候通知中心、消息列表都看得到）。
 * 记的是“这批待确认”的样子，同一批只弹一次；确认掉一些再变多时再弹。
 */
export function pendingNudge(prev: number, spots: PendingSpot[]): { title: string; text: string } | null {
  const total = pendingTotal(spots);
  if (total <= prev || !total) return null;
  return { title: total > 1 ? `${total} 条待确认` : '1 条待确认', text: pendingLine(spots) };
}

/**
 * 收起时，更新有了结果：要不要弹一次横幅（3.6b）。
 * 没新东西、结果过期时不弹；有新东西时说新增了什么。
 */
export function updateDoneNote(status: string): { app: string; title: string; text: string } | null {
  const t = status.trim();
  if (!t || t === '暂无新内容' || /已过期|已丢弃/.test(t)) return null;
  const m = /^从正文更新：(.+)$/.exec(t);
  if (m) return { app: '从正文更新', title: '手机更新好了', text: m[1]! };
  if (/^新增 /.test(t)) return { app: '小手机', title: '手机更新好了', text: t };
  return null;
}

/** 快速回复（3.7c，长按合上的小折叠屏）：回谁 */
export interface QuickReply {
  key: string;
  /** 会话 ID（回完标已读） */
  convId: string;
  group: boolean;
  title: string;
  /** 对方最后一句（预览） */
  last: string;
  unread: number;
}

/**
 * 长按合上的小折叠屏时“快速回复”回谁：最后一句是对方说的那些会话里，最新的那个（有未读的先）。
 * 屏蔽、免打扰的人不算（免打扰的本来就不弹）；最后一句是你说的就不用回。
 */
export function quickReplyTarget(a: Archive, chat: ChatView): QuickReply | null {
  const rows = convList(a, chat).filter(c => c.last && !c.last.mine && c.last.kind !== 'system' && !c.last.recalled && !(c.person && (a.contacts[c.person.id]?.muted || a.contacts[c.person.id]?.blocked)));
  if (!rows.length) return null;
  rows.sort((x, y) => Number(y.unread > 0) - Number(x.unread > 0) || (y.last!.seq ?? 0) - (x.last!.seq ?? 0));
  const c = rows[0]!;
  return { key: c.key, convId: c.conv.id, group: !!c.group, title: c.title, last: c.last!.text, unread: c.unread };
}
