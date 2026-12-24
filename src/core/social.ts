/**
 * 群聊、朋友圈、转账与钱包。
 * 这些状态都由“当前生效的事件”推导，不另存可写副本：切换回复、回退剧情时自动跟着变，
 * 余额也不会因为某条回复被重新生成而留下半笔账。
 */
import { resolveShare } from './share-ref.ts';
import { isAnchorActive, isEventEffective, newId, storyDeletedIds, type ChatView, idSet } from './archive.ts';
import { normText } from './who.ts';
import { ensureDmConv, MAX_NAME, MAX_TEXT, normalizeForQuote, pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import type { Proposal } from './protocol.ts';
import type { Archive, Conversation, MsgKind, PhoneEvent } from './types.ts';
import { sendPayload, type SendOpts } from './apply.ts';
import { applyWechat, redPacketStates, richFromProposal, richPayload } from './wechat.ts';
import { sameStoryMoney } from './story-money.ts';
import { MAX_NOTICE, noticeText } from './group-extra.ts';
import { cleanScope, inRange, inScope, readRange, readScope, scopePayload, type MomentScope, type MomentVis } from './moment-scope.ts';
import { timeline } from './clock.ts';

/** 账单分类（和 bills.ts 的 BILL_CATS 一致；放这里免得互相引用） */
export const PAY_CATS = ['餐饮', '交通', '购物', '娱乐', '学习', '日用', '人情', '其他'];
const BILL_CAT_SET = new Set(PAY_CATS);

// ---------- 推导状态 ----------

export interface GroupState {
  id: string;
  name: string;
  members: string[];
  userIn: boolean;
  createdSeq: number;
  /** 群主：玩家建的群是 'user'；剧情里建立的群可能是某个人物或未知 */
  owner: string | null;
  /** 群公告（4.3）：最新的一条；清空后没有 */
  notice?: { text: string; by: string; seq: number };
}

export function groupConvId(groupId: string): string {
  return `grp_${groupId}`;
}

function effective(a: Archive, chat: ChatView, types: string[]): PhoneEvent[] {
  return a.events.filter(e => types.includes(e.type) && isEventEffective(a, e, chat));
}

export function groupStates(a: Archive, chat: ChatView): Map<string, GroupState> {
  const out = new Map<string, GroupState>();
  for (const e of effective(a, chat, ['group.create', 'group.invite', 'group.leave', 'group.kick', 'group.rename', 'group.notice'])) {
    const gid = String(e.payload.group);
    if (e.type === 'group.create') {
      const owner = e.actor === 'user' ? 'user' : typeof e.payload.owner === 'string' ? e.payload.owner : null;
      out.set(gid, { id: gid, name: String(e.payload.name ?? '群聊'), members: [...((e.payload.members as string[]) ?? [])], userIn: true, createdSeq: e.seq, owner });
      continue;
    }
    const g = out.get(gid);
    if (!g) continue;
    if (e.type === 'group.invite') {
      for (const m of (e.payload.members as string[]) ?? []) if (m === 'user') g.userIn = true;
      else if (!g.members.includes(m)) g.members.push(m);
    } else if (e.type === 'group.leave') {
      if (e.actor === 'user') g.userIn = false;
      else g.members = g.members.filter(m => m !== e.actor);
    } else if (e.type === 'group.kick') {
      const out_ = (e.payload.members as string[]) ?? [];
      if (out_.includes('user')) g.userIn = false;
      g.members = g.members.filter(m => !out_.includes(m));
    } else if (e.type === 'group.rename') {
      g.name = String(e.payload.name ?? g.name);
    } else if (e.type === 'group.notice') {
      const t = String(e.payload.text ?? '').trim();
      if (t) g.notice = { text: t, by: e.actor, seq: e.seq };
      else delete g.notice;
    }
  }
  // 被删除（或暂时失效）的人物不再显示为群成员
  for (const g of out.values()) g.members = g.members.filter(m => a.people[m]);
  return out;
}

export interface FriendRequest {
  eventId: string;
  /** 'user' 或人物 ID */
  from: string;
  to: string;
  greeting: string;
  status: 'pending' | 'accepted' | 'declined';
  seq: number;
}

/** 好友申请：发出 → 对方接受或忽略。接受后才成为联系人。 */
export function friendRequests(a: Archive, chat: ChatView): FriendRequest[] {
  const out = new Map<string, FriendRequest>();
  for (const e of effective(a, chat, ['contact.request', 'contact.respond'])) {
    if (e.type === 'contact.request') {
      out.set(e.id, { eventId: e.id, from: e.actor, to: String(e.payload.to), greeting: String(e.payload.greeting ?? ''), status: 'pending', seq: e.seq });
      continue;
    }
    const r = out.get(String(e.payload.request));
    if (r && r.status === 'pending') r.status = e.payload.action === 'accept' ? 'accepted' : 'declined';
  }
  return [...out.values()].sort((x, y) => y.seq - x.seq);
}

export type TransferStatus = 'pending' | 'accepted' | 'returned';

export interface TransferState {
  id: string;
  eventId: string;
  from: string;
  to: string;
  amount: number;
  note: string;
  status: TransferStatus;
  seq: number;
  /** 超过 24 小时没收款，程序自动退回的（4.4） */
  auto?: boolean;
  /** 收下 / 退回那条事件 */
  doneEventId?: string;
}

export function transferStates(a: Archive, chat: ChatView): Map<string, TransferState> {
  const out = new Map<string, TransferState>();
  for (const e of effective(a, chat, ['transfer.send', 'transfer.accept', 'transfer.return'])) {
    const id = String(e.payload.transfer);
    if (e.type === 'transfer.send') {
      out.set(id, { id, eventId: e.id, from: e.actor, to: String(e.payload.to), amount: Number(e.payload.amount), note: String(e.payload.note ?? ''), status: 'pending', seq: e.seq });
      continue;
    }
    const t = out.get(id);
    // 每笔转账只能被领取或退还一次；之后的回应不生效
    if (!t || t.status !== 'pending') continue;
    t.status = e.type === 'transfer.accept' ? 'accepted' : 'returned';
    t.doneEventId = e.id;
    if (e.type === 'transfer.return' && e.payload.auto) t.auto = true;
  }
  return out;
}

export interface WalletState {
  initialized: boolean;
  currency: string;
  /** 账面余额（分） */
  balance: number;
  /** 冻结中（自己发出、对方尚未领取）（分） */
  frozen: number;
  available: number;
  ledger: { seq: number; label: string; delta: number; status: 'done' | 'frozen'; cat?: string }[];
}

export function walletState(a: Archive, chat: ChatView): WalletState {
  const w: WalletState = { initialized: false, currency: '¥', balance: 0, frozen: 0, available: 0, ledger: [] };
  for (const e of effective(a, chat, ['wallet.init', 'wallet.adjust'])) {
    if (e.type === 'wallet.init') {
      if (w.initialized) continue;
      w.initialized = true;
      w.currency = String(e.payload.currency ?? '¥');
      w.balance += Number(e.payload.amount);
      w.ledger.push({ seq: e.seq, label: '初始余额', delta: Number(e.payload.amount), status: 'done' });
    } else {
      w.balance += Number(e.payload.amount);
      w.ledger.push({ seq: e.seq, label: `修正：${String(e.payload.note ?? '')}`, delta: Number(e.payload.amount), status: 'done' });
    }
  }
  for (const t of transferStates(a, chat).values()) {
    const name = (pid: string) => a.people[pid]?.name ?? '对方';
    if (t.from === 'user') {
      if (t.status === 'pending') {
        w.frozen += t.amount;
        w.ledger.push({ seq: t.seq, label: `转账给 ${name(t.to)}（待领取）`, delta: -t.amount, status: 'frozen' });
      } else if (t.status === 'accepted') {
        w.balance -= t.amount;
        w.ledger.push({ seq: t.seq, label: `转账给 ${name(t.to)}`, delta: -t.amount, status: 'done' });
      }
    } else if (t.to === 'user' && t.status === 'accepted') {
      w.balance += t.amount;
      w.ledger.push({ seq: t.seq, label: `收到 ${name(t.from)} 的转账`, delta: t.amount, status: 'done' });
    }
  }
  for (const p of redPacketStates(a, chat).values()) {
    const name = (pid: string) => a.people[pid]?.name ?? '对方';
    if (p.from === 'user') {
      const taken = p.grabs.filter(g => g.actor !== 'user').reduce((n, g) => n + g.amount, 0);
      const mineBack = p.grabs.filter(g => g.actor === 'user').reduce((n, g) => n + g.amount, 0);
      const left = p.total - taken - mineBack;
      const where = p.to ? `给 ${name(p.to)}` : p.for ? `群里给 ${name(p.for)} 的专属红包` : '群红包';
      if (taken) {
        w.balance -= taken;
        w.ledger.push({ seq: p.seq, label: `发红包（${where}，已领 ${p.grabs.length}/${p.count}${p.expired ? `，${formatMoney(p.refunded ?? left, w.currency)} 过期退回` : ''}）`, delta: -taken, status: 'done' });
      } else if (p.expired) {
        // 一个都没人领、全退回了：账上不动，留一行说明
        w.ledger.push({ seq: p.seq, label: `发红包（${where}，没人领，24 小时后已全部退回）`, delta: 0, status: 'done' });
      }
      if (left && !p.expired) {
        w.frozen += left;
        w.ledger.push({ seq: p.seq, label: `发红包（${where}，未领完）`, delta: -left, status: 'frozen' });
      }
    } else {
      const g = p.grabs.find(x => x.actor === 'user');
      if (g) {
        w.balance += g.amount;
        w.ledger.push({ seq: g.seq, label: `领取 ${name(p.from)} 的红包`, delta: g.amount, status: 'done' });
      }
    }
  }
  // 商店：下单扣款、退款退回
  for (const e of effective(a, chat, ['shop.order', 'shop.refund'])) {
    if (e.type === 'shop.order') {
      const total = Number(e.payload.total) || 0;
      const lines = (e.payload.lines as { name: string }[]) ?? [];
      const to = String(e.payload.to ?? 'user');
      w.balance -= total;
      w.ledger.push({ seq: e.seq, label: `购物：${lines.map(l => l.name).join('、').slice(0, 24)}${to !== 'user' ? `（送给 ${a.people[to]?.name ?? '对方'}）` : ''}`, delta: -total, status: 'done' });
    } else {
      const amount = Number(e.payload.amount) || 0;
      w.balance += amount;
      w.ledger.push({ seq: e.seq, label: '购物退款', delta: amount, status: 'done' });
    }
  }
  // 正文里写到、你确认过的付款（店里扫码、打车、请客……）
  for (const e of effective(a, chat, ['wallet.pay'])) {
    const amount = Number(e.payload.amount) || 0;
    w.balance -= amount;
    w.ledger.push({ seq: e.seq, label: `付款：${String(e.payload.payee ?? '')}${e.payload.note ? `（${String(e.payload.note)}）` : ''}`.slice(0, 40), delta: -amount, status: 'done', ...(e.payload.cat ? { cat: String(e.payload.cat) } : {}) });
  }
  w.available = w.balance - w.frozen;
  w.ledger.sort((x, y) => y.seq - x.seq);
  return w;
}

export function formatMoney(cents: number, currency = '¥'): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${currency}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** 严格解析金额（元）为整数分；不合法返回 null。 */
export function parseAmount(input: string | number): number | null {
  const s = String(input).trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  const cents = Number(i) * 100 + Number(f.padEnd(2, '0'));
  return cents > 0 ? cents : null;
}

export interface MomentComment {
  eventId: string;
  actor: string;
  text: string;
  replyTo?: string;
  seq: number;
  /** 正文里写到的（从正文提取进手机的） */
  fromStory?: boolean;
}

export interface Moment {
  id: string;
  actor: string;
  text: string;
  image?: string;
  visibility: MomentVis;
  /** 谁可以看、提醒了谁（4.8；人物的动态都是公开） */
  scope: MomentScope;
  seq: number;
  likes: string[];
  comments: MomentComment[];
  /** 正文里写到的（从正文提取进手机的） */
  fromStory?: boolean;
}

/**
 * 朋友圈的当前状态。默认是“你手机上看到的”（只从手机里删掉的不显示）；
 * story = true 是“剧情里的”（只从你手机里删的，别人照样看得到、记得），给人物和正文用。
 */
export function momentStates(a: Archive, chat: ChatView, opts: { story?: boolean } = {}): Moment[] {
  const local = opts.story ? new Set<string>() : idSet(a.deletedEvents);
  const posts = new Map<string, Moment>();
  // 剧情里删掉的（删帖、删评论）：从这一刻起谁都看不到了
  const gone = storyDeletedIds(a, chat);
  for (const e of effective(a, chat, ['moment.post', 'moment.like', 'moment.unlike', 'moment.comment'])) {
    if (gone.size && gone.has(e.id)) continue;
    if (e.type === 'moment.post') {
      posts.set(e.id, {
        id: e.id,
        actor: e.actor,
        text: String(e.payload.text ?? ''),
        ...(e.payload.image ? { image: String(e.payload.image) } : {}),
        ...(() => {
          const sc = e.actor === 'user' ? readScope(e.payload) : { vis: 'all' as const, people: [], remind: [] };
          return { visibility: sc.vis, scope: sc };
        })(),
        seq: e.seq,
        likes: [],
        comments: [],
        ...(e.origin === 'extracted' ? { fromStory: true } : {}),
      });
      continue;
    }
    const m = posts.get(String(e.payload.post));
    if (!m) continue;
    if (e.type === 'moment.like' && !m.likes.includes(e.actor)) m.likes.push(e.actor);
    else if (e.type === 'moment.unlike') m.likes = m.likes.filter(x => x !== e.actor);
    else if (e.type === 'moment.comment' && !local.has(e.id))
      m.comments.push({ eventId: e.id, actor: e.actor, text: String(e.payload.text ?? ''), ...(e.payload.replyTo ? { replyTo: String(e.payload.replyTo) } : {}), seq: e.seq, ...(e.origin === 'extracted' ? { fromStory: true } : {}) });
  }
  return [...posts.values()].filter(m => !local.has(m.id)).sort((x, y) => y.seq - x.seq);
}

/** 这句话在本轮正文或玩家输入里找得到原文（标点、空白不算） */
function quotedInStory(ctx: ApplyContext, text: string): boolean {
  const q = normalizeForQuote(text);
  if (!q) return false;
  return normalizeForQuote(ctx.storyText ?? '').includes(q) || normalizeForQuote(ctx.userInput ?? '').includes(q);
}

/** 记过没有：还在这条剧情线上的同类事件（删掉、当没发生过、说了“不记”的也算记过） */
function recordedBefore(_a: Archive, ctx: ApplyContext, e: PhoneEvent): boolean {
  return e.status !== 'rejected' && isAnchorActive(e.source.anchor, ctx.chat);
}

function sameMoment(a: Archive, ctx: ApplyContext, actor: string, text: string): boolean {
  const t = normText(text);
  if (!t) return false;
  return a.events.some(e => e.type === 'moment.post' && e.actor === actor && (normText(String(e.payload.text || e.payload.image || '')) === t || normText(String(e.payload.asked ?? '')) === t) && recordedBefore(a, ctx, e));
}

function sameComment(a: Archive, ctx: ApplyContext, actor: string, post: string, text: string): boolean {
  const t = normText(text);
  if (!t) return false;
  return a.events.some(e => e.type === 'moment.comment' && e.actor === actor && e.payload.post === post && (normText(String(e.payload.text ?? '')) === t || normText(String(e.payload.asked ?? '')) === t) && recordedBefore(a, ctx, e));
}

/** 正文里好像写了你发的朋友圈 / 评论，但原文对不上：等你确认（最新的在前） */
export function pendingMoments(a: Archive, chat: ChatView): { eventId: string; kind: 'post' | 'comment'; text: string; image?: string; post?: string; postBy?: string }[] {
  const revoked = idSet(a.revokedEvents);
  const posts = new Map(momentStates(a, chat, { story: true }).map(m => [m.id, m]));
  const out: { eventId: string; kind: 'post' | 'comment'; text: string; image?: string; post?: string; postBy?: string }[] = [];
  for (const e of a.events) {
    if (e.status !== 'needs_info' || e.actor !== 'user' || revoked.has(e.id) || !isAnchorActive(e.source.anchor, chat)) continue;
    if (e.type === 'moment.post') out.push({ eventId: e.id, kind: 'post', text: String(e.payload.text ?? ''), ...(e.payload.image ? { image: String(e.payload.image) } : {}) });
    else if (e.type === 'moment.comment') {
      const m = posts.get(String(e.payload.post));
      if (m) out.push({ eventId: e.id, kind: 'comment', text: String(e.payload.text ?? ''), post: m.id, postBy: m.actor });
    }
  }
  return out.reverse();
}

/** 玩家能在朋友圈看到的动态：自己的，以及未拉黑联系人的公开动态。 */
export function visibleMoments(a: Archive, chat: ChatView): Moment[] {
  return momentStates(a, chat).filter(m => m.actor === 'user' || (!!a.contacts[m.actor] && !a.contacts[m.actor]!.blocked && m.visibility === 'all'));
}

export function ensureGroupConv(a: Archive, groupId: string): Conversation {
  const id = groupConvId(groupId);
  let c = a.convs[id];
  if (!c) {
    c = { id, app: 'messages', kind: 'group', personId: groupId, readSeq: a.seq, clearedSeq: 0, hidden: false };
    a.convs[id] = c;
  }
  return c;
}

// ---------- 模型提议 ----------

interface Counters {
  messages: () => number;
  addMessage: () => void;
  posts: number;
  interactions: number;
}

type Resolve = (key: string | undefined) => string | undefined | 'failed';
type R = { outcome: Outcome; eventId?: string; reason?: string };

export function applySocial(a: Archive, p: Proposal, ctx: ApplyContext, counters: Counters, resolvePerson: Resolve, refGroups: Map<string, string>, ref: string): R {
  const type = String(p.type ?? '');
  const origin = p.origin === 'extracted' ? 'extracted' : 'npc_initiative';
  const resolveGroup = (key: string | undefined): string | undefined => {
    if (!key) return undefined;
    if (key.startsWith('$')) return refGroups.get(key.slice(1));
    return key;
  };
  const visibleContact = (pid: string) => !!a.contacts[pid] && !a.contacts[pid]!.blocked;

  switch (type) {
    case 'group.create': {
      if (origin !== 'extracted') return { outcome: 'rejected', reason: '建群必须来自正文中明确发生的事件' };
      const name = String(p.name ?? '').trim().slice(0, MAX_NAME) || '群聊';
      const members: string[] = [];
      for (const m of p.members ?? []) {
        const pid = resolvePerson(m);
        if (pid === 'failed') return { outcome: 'rejected', reason: '依赖的提议未通过' };
        if (pid && !members.includes(pid)) members.push(pid);
      }
      if (!members.length) return { outcome: 'rejected', reason: '群里没有可识别的成员' };
      const gid = newId('g');
      const ev = pushEvent(a, ctx, { type: 'group.create', origin, actor: 'system', payload: { group: gid, name, members } });
      ensureGroupConv(a, gid);
      refGroups.set(ref, gid);
      return { outcome: 'committed', eventId: ev.id };
    }

    case 'group.send': {
      const gid = resolveGroup(p.group);
      const g = gid ? groupStates(a, ctx.chat).get(gid) : undefined;
      if (!g) return { outcome: 'rejected', reason: '群聊不存在' };
      if (!g.userIn) return { outcome: 'rejected', reason: '{{user}} 已不在这个群里，收不到新消息' };
      const rich = richFromProposal(p.content, ctx.stickers, sh => resolveShare(a, ctx.chat, sh, ctx.shareCatalog));
      const text = rich?.text ?? '';
      if (!rich || !text) return { outcome: 'needs_info', reason: p.missing || '缺少消息内容' };
      if (text.length > MAX_TEXT) return { outcome: 'rejected', reason: `消息超过 ${MAX_TEXT} 字` };
      if (counters.messages() >= ctx.limits.maxMessages && !((p as { __part?: number }).__part! > 1)) return { outcome: 'rejected', reason: '超过本轮消息上限' };
      let actor: string;
      if (p.actor === 'user') {
        if (origin !== 'extracted') return { outcome: 'rejected', reason: '模型不能替玩家主动发消息' };
        const input = normalizeForQuote(ctx.userInput ?? '');
        if (!input || !input.includes(normalizeForQuote(text))) {
          const ev = pushEvent(a, ctx, { type: 'group.send', origin, actor: 'user', payload: { group: gid, text }, status: 'needs_info', reason: '玩家输入中没有这段原文，请确认要发送的内容' });
          return { outcome: 'needs_info', eventId: ev.id, reason: ev.reason ?? '' };
        }
        actor = 'user';
      } else {
        const pid = resolvePerson(p.actor);
        if (pid === 'failed') return { outcome: 'rejected', reason: '依赖的提议未通过' };
        if (!pid || !g.members.includes(pid)) return { outcome: 'rejected', reason: '发送者不是群成员' };
        actor = pid;
      }
      const replyTo = p.replyTo && a.events.some(e => e.id === p.replyTo && e.type === 'group.send' && e.payload.group === gid) ? p.replyTo : undefined;
      const slip = actor !== 'user' ? (p as { __slip?: unknown }).__slip : undefined;
      const ev = pushEvent(a, ctx, { type: 'group.send', origin: actor === 'user' ? 'extracted' : origin, actor, payload: { group: gid, ...richPayload(rich), ...(replyTo ? { replyTo } : {}), ...(slip ? { slip } : {}) } });
      // 4.3：群主（或没有群主的群里任何人）发“群公告：……”，同时改掉群公告
      const nt = rich.kind === 'text' || !rich.kind ? noticeText(text) : null;
      if (nt && (g.owner === actor || g.owner === null)) pushEvent(a, ctx, { type: 'group.notice', origin: actor === 'user' ? 'extracted' : origin, actor, payload: { group: gid, text: nt, via: ev.id } });
      const conv = ensureGroupConv(a, gid!);
      conv.hidden = false;
      if (actor === 'user') conv.readSeq = ev.seq;
      counters.addMessage();
      return { outcome: 'committed', eventId: ev.id };
    }

    case 'group.leave': {
      const gid = resolveGroup(p.group);
      const g = gid ? groupStates(a, ctx.chat).get(gid) : undefined;
      const pid = resolvePerson(p.actor);
      if (!g || !pid || pid === 'failed' || !g.members.includes(pid)) return { outcome: 'rejected', reason: '不是这个群的成员' };
      if (!String(p.basis ?? '').trim()) return { outcome: 'rejected', reason: '退群需要合理原因' };
      const ev = pushEvent(a, ctx, { type: 'group.leave', origin, actor: pid, payload: { group: gid } });
      return { outcome: 'committed', eventId: ev.id };
    }

    case 'contact.request': {
      // 人物向玩家发好友申请：需要正文里有认识的契机，或合理的主动
      const pid = resolvePerson(p.actor);
      if (!pid || pid === 'failed') return { outcome: 'rejected', reason: '人物不存在' };
      if (a.contacts[pid]) return { outcome: 'noop', reason: '已经是联系人' };
      if (friendRequests(a, ctx.chat).some(r => r.status === 'pending' && (r.from === pid || r.to === pid))) return { outcome: 'noop', reason: '已有待处理的申请' };
      const ev = pushEvent(a, ctx, { type: 'contact.request', origin, actor: pid, payload: { to: 'user', greeting: String(p.content?.text ?? '').slice(0, 60) } });
      return { outcome: 'committed', eventId: ev.id };
    }

    case 'contact.respond': {
      const pid = resolvePerson(p.actor);
      if (!pid || pid === 'failed') return { outcome: 'rejected', reason: '人物不存在' };
      const req = friendRequests(a, ctx.chat).find(r => r.status === 'pending' && r.from === 'user' && r.to === pid);
      if (!req) return { outcome: 'rejected', reason: '没有发给这个人的待处理申请' };
      const ev = pushEvent(a, ctx, { type: 'contact.respond', origin, actor: pid, payload: { request: req.eventId, action: p.action === 'accept' ? 'accept' : 'decline' } });
      if (p.action === 'accept') a.contacts[pid] = { personId: pid, app: 'messages', blocked: false, pinned: false, muted: false, addedSeq: ev.seq, eventId: ev.id };
      return { outcome: 'committed', eventId: ev.id };
    }

    case 'moment.post': {
      const text = String(p.content?.text ?? '').trim().slice(0, MAX_TEXT);
      const image = String(p.content?.image ?? '').trim().slice(0, 300);
      if (!text && !image) return { outcome: 'rejected', reason: '动态内容为空' };
      // 正文里明确写了 {{user}} 发了朋友圈：照记（只在正文后的更新里，不能编）
      if (p.actor === 'user') {
        if (origin !== 'extracted' || ctx.source.kind !== 'reply') return { outcome: 'rejected', reason: '朋友圈只能由玩家自己发（正文里明确写了的除外）' };
        // 同一条只收一次：记过的（删掉、当没发生过、说了“不记”的也算）不再冒出来
        if (sameMoment(a, ctx, 'user', text || image)) return { outcome: 'noop', reason: '这条已经记过了' };
        const ev = pushEvent(a, ctx, {
          type: 'moment.post',
          origin: 'extracted',
          actor: 'user',
          payload: { text, ...(image ? { image } : {}), visibility: 'all' },
          ...(text && !quotedInStory(ctx, text) ? { status: 'needs_info' as const, reason: '正文里没找到这条的原文，请确认要不要记进朋友圈' } : {}),
        });
        return ev.status === 'needs_info' ? { outcome: 'needs_info', eventId: ev.id, reason: ev.reason } : { outcome: 'committed', eventId: ev.id };
      }
      const pid = resolvePerson(p.actor);
      if (pid === 'failed') return { outcome: 'rejected', reason: '依赖的提议未通过' };
      if (!pid || !visibleContact(pid)) return { outcome: 'rejected', reason: '不是可见的联系人' };
      // 同一个人发过一模一样的动态（多半是正文又写了一遍，或模型重复）：只收一次
      if (sameMoment(a, ctx, pid, text || image)) return { outcome: 'noop', reason: '这条已经记过了' };
      if (counters.posts >= ctx.limits.maxPosts + (origin === 'extracted' ? 3 : 0)) return { outcome: 'rejected', reason: '超过本轮动态上限' };
      counters.posts += 1;
      const slip = (p as { __slip?: unknown }).__slip;
      const ev = pushEvent(a, ctx, { type: 'moment.post', origin, actor: pid, payload: { text, ...(image ? { image } : {}), visibility: 'all', ...(slip ? { slip } : {}) } });
      return { outcome: 'committed', eventId: ev.id };
    }

    case 'moment.like':
    case 'moment.comment': {
      // 正文里明确写了 {{user}} 点赞 / 评论：照记（只在正文后的更新里）
      const asUser = p.actor === 'user' && origin === 'extracted' && ctx.source.kind === 'reply';
      if (p.actor === 'user' && !asUser) return { outcome: 'rejected', reason: '模型不能替玩家点赞或评论（正文里明确写了的除外）' };
      const pid = asUser ? 'user' : resolvePerson(p.actor);
      if (pid === 'failed') return { outcome: 'rejected', reason: '依赖的提议未通过' };
      if (!pid || (!asUser && !visibleContact(pid))) return { outcome: 'rejected', reason: '不是可见的联系人' };
      const post = momentStates(a, ctx.chat, { story: true }).find(m => m.id === p.post);
      if (!post) return { outcome: 'rejected', reason: storyDeletedIds(a, ctx.chat).has(String(p.post)) ? '这条已经被删了，看不到了' : '动态不存在' };
      // 只能看到玩家给 TA 看的动态（谁可以看、朋友查看范围），或其他联系人的公开动态
      if (post.actor === 'user' ? !asUser && !momentSeenBy(a, ctx.chat, post, pid) : !visibleContact(post.actor)) return { outcome: 'rejected', reason: '对方看不到这条动态' };
      const extracted = origin === 'extracted';
      if (counters.interactions >= ctx.limits.maxInteractions + (extracted ? 5 : 0)) return { outcome: 'rejected', reason: '超过本轮互动上限' };
      if (type === 'moment.like') {
        if (post.likes.includes(pid)) return { outcome: 'noop', reason: '已经点过赞' };
        counters.interactions += 1;
        const ev = pushEvent(a, ctx, { type: 'moment.like', origin, actor: pid, payload: { post: post.id } });
        return { outcome: 'committed', eventId: ev.id };
      }
      const text = String(p.content?.text ?? '').trim().slice(0, 500);
      if (!text) return { outcome: 'rejected', reason: '评论为空' };
      // 同一个人在同一条下面的同一句评论只收一次（你的：删过、说了“不记”的也算记过；人物的：正文又写了一遍也只算一次）
      if (sameComment(a, ctx, pid, post.id, text)) return { outcome: 'noop', reason: '这条已经记过了' };
      const replyTo = p.replyTo && post.comments.some(c => c.eventId === p.replyTo) ? p.replyTo : undefined;
      counters.interactions += 1;
      const pending = asUser && !quotedInStory(ctx, text);
      const ev = pushEvent(a, ctx, {
        type: 'moment.comment',
        origin,
        actor: pid,
        payload: { post: post.id, text, ...(replyTo ? { replyTo } : {}) },
        ...(pending ? { status: 'needs_info' as const, reason: '正文里没找到这条评论的原文，请确认要不要记进朋友圈' } : {}),
      });
      return pending ? { outcome: 'needs_info', eventId: ev.id, reason: ev.reason } : { outcome: 'committed', eventId: ev.id };
    }

    case 'transfer.send': {
      const cents = parseAmount(p.amount ?? '');
      if (cents === null) return { outcome: 'needs_info', reason: '金额缺失或格式不对' };
      if (p.actor === 'user') {
        // 玩家的付款永远要玩家在手机里确认，模型只能提出“待确认”
        if (origin !== 'extracted') return { outcome: 'rejected', reason: '模型不能替玩家付款' };
        const pid = resolvePerson(p.to);
        if (pid === 'failed' || !pid) return { outcome: 'needs_info', reason: '不清楚转给谁' };
        // 正文下一楼又提了一遍同一笔：只收一次
        if (sameStoryMoney(a, ctx.chat, { type: 'transfer.send', actor: 'user', to: pid, amount: cents }, ctx.now)) return { outcome: 'noop', reason: '这笔转账已经记过了' };
        const ev = pushEvent(a, ctx, {
          type: 'transfer.send',
          origin,
          actor: 'user',
          payload: { transfer: newId('tf'), to: pid, amount: cents, note: String(p.note ?? '').slice(0, 40) },
          status: 'needs_info',
          reason: '正文里提到要转账，请在手机里确认',
        });
        return { outcome: 'needs_info', eventId: ev.id, reason: ev.reason ?? '' };
      }
      const pid = resolvePerson(p.actor);
      if (pid === 'failed') return { outcome: 'rejected', reason: '依赖的提议未通过' };
      if (!pid || !visibleContact(pid)) return { outcome: 'rejected', reason: '不是可见的联系人' };
      if (p.to !== undefined && p.to !== 'user') return { outcome: 'rejected', reason: '只支持人物转给玩家' };
      // 正文里写到的转账是已经发生的事：依据就是正文，上限放宽到十倍，不被本轮消息数挤掉（多放两条）
      const fromStory = origin === 'extracted' && ctx.source.kind === 'reply';
      if (!fromStory && !String(p.basis ?? '').trim()) return { outcome: 'rejected', reason: '人物转账需要写明合理原因' };
      const cap = ctx.limits.maxNpcTransfer * (fromStory ? 10 : 1);
      if (cents > cap) return { outcome: 'rejected', reason: `超过人物单笔转账上限 ${formatMoney(cap)}` };
      if (fromStory && sameStoryMoney(a, ctx.chat, { type: 'transfer.send', actor: pid, to: 'user', amount: cents }, ctx.now)) return { outcome: 'noop', reason: '这笔转账已经记过了' };
      if (counters.messages() >= ctx.limits.maxMessages + (fromStory ? 2 : 0) && !((p as { __part?: number }).__part! > 1)) return { outcome: 'rejected', reason: '超过本轮消息上限' };
      const ev = pushEvent(a, ctx, { type: 'transfer.send', origin, actor: pid, payload: { transfer: newId('tf'), to: 'user', amount: cents, note: String(p.note ?? '').slice(0, 40) } });
      const conv = ensureDmConv(a, pid);
      conv.hidden = false;
      counters.addMessage();
      return { outcome: 'committed', eventId: ev.id };
    }

    case 'wallet.pay': {
      // 正文里写到 {{user}} 付了钱（不是转给人物列表里的人）：记成待确认，你点“记上”才从钱包扣
      if (p.actor !== 'user' || origin !== 'extracted' || ctx.source.kind !== 'reply') return { outcome: 'rejected', reason: '付款只记正文里明确写到的、你自己付的钱' };
      const cents = parseAmount(p.amount ?? '');
      if (cents === null) return { outcome: 'rejected', reason: '金额缺失或格式不对' };
      const payee = String((p as any).payee ?? '').trim().slice(0, 24);
      if (!payee) return { outcome: 'rejected', reason: '不清楚付给了谁' };
      if (sameStoryMoney(a, ctx.chat, { type: 'wallet.pay', actor: 'user', to: payee, amount: cents }, ctx.now)) return { outcome: 'noop', reason: '这笔付款已经记过了' };
      const cat = BILL_CAT_SET.has(String((p as any).cat ?? '')) ? String((p as any).cat) : '其他';
      const ev = pushEvent(a, ctx, {
        type: 'wallet.pay',
        origin,
        actor: 'user',
        payload: { payee, amount: cents, cat, ...(p.note ? { note: String(p.note).slice(0, 30) } : {}) },
        status: 'needs_info',
        reason: '正文里写到你付了这笔钱，确认后从钱包扣',
      });
      return { outcome: 'needs_info', eventId: ev.id, reason: ev.reason ?? '' };
    }

    case 'transfer.respond': {
      // 正文里明确写了 {{user}} 收下或退回了人物的转账：照正文记（收钱不动你的余额以外的东西，退回只是不收）
      if (p.actor === 'user') {
        if (origin !== 'extracted' || ctx.source.kind !== 'reply') return { outcome: 'rejected', reason: '模型不能替玩家收款' };
        const t = transferStates(a, ctx.chat).get(String(p.transfer));
        if (!t || t.to !== 'user') return { outcome: 'rejected', reason: '找不到转给你的这笔转账' };
        if (t.status !== 'pending') return { outcome: 'noop', reason: '这笔转账已经处理过' };
        const ev = pushEvent(a, ctx, { type: p.action === 'return' ? 'transfer.return' : 'transfer.accept', origin, actor: 'user', payload: { transfer: t.id } });
        return { outcome: 'committed', eventId: ev.id };
      }
      const pid = resolvePerson(p.actor);
      if (!pid || pid === 'failed') return { outcome: 'rejected', reason: '回应者不存在' };
      const t = transferStates(a, ctx.chat).get(String(p.transfer));
      if (!t || t.to !== pid) return { outcome: 'rejected', reason: '找不到转给这个人的转账' };
      if (t.status !== 'pending') return { outcome: 'noop', reason: '这笔转账已经处理过' };
      const ev = pushEvent(a, ctx, { type: p.action === 'return' ? 'transfer.return' : 'transfer.accept', origin, actor: pid, payload: { transfer: t.id } });
      return { outcome: 'committed', eventId: ev.id };
    }

    default: {
      const r = applyWechat(a, p, ctx, counters, resolvePerson, resolveGroup);
      return r ?? { outcome: 'rejected', reason: `不支持的事件类型「${type}」` };
    }
  }
}

// ---------- 玩家操作 ----------

const dup = (a: Archive, opId: string): OpResult | null => (a.ops[opId] ? { ok: true, eventId: a.ops[opId]!, duplicate: true } : null);
const ok = (e: PhoneEvent): OpResult => ({ ok: true, eventId: e.id, duplicate: false });

export function userCreateGroup(a: Archive, ctx: ApplyContext, opId: string, name: string, members: string[]): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const valid = members.filter(m => a.contacts[m] && !a.contacts[m]!.blocked);
  if (valid.length < 2) return { ok: false, reason: '至少选择两位联系人' };
  const gid = newId('g');
  const title = name.trim().slice(0, MAX_NAME) || valid.map(m => a.people[m]?.name ?? '').slice(0, 3).join('、');
  const e = pushEvent(a, ctx, { type: 'group.create', origin: 'user', actor: 'user', payload: { group: gid, name: title, members: valid }, opId });
  ensureGroupConv(a, gid);
  return ok(e);
}

export function userGroupSend(a: Archive, ctx: ApplyContext, opId: string, groupId: string, rawText: string, kind: MsgKind = 'text', opts: SendOpts = {}): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx.chat).get(groupId);
  if (!g) return { ok: false, reason: '群聊不存在' };
  if (!g.userIn) return { ok: false, reason: '你已退出这个群' };
  const text = rawText.trim();
  if (!text || text.length > MAX_TEXT) return { ok: false, reason: '消息为空或过长' };
  const e = pushEvent(a, ctx, { type: 'group.send', origin: 'user', actor: 'user', payload: { group: groupId, ...sendPayload(text, kind, opts) }, opId });
  const conv = ensureGroupConv(a, groupId);
  conv.hidden = false;
  conv.readSeq = e.seq;
  return ok(e);
}

export function userInviteToGroup(a: Archive, ctx: ApplyContext, opId: string, groupId: string, members: string[]): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: '你不在这个群里' };
  const add = members.filter(m => a.contacts[m] && !g.members.includes(m));
  if (!add.length) return { ok: false, reason: '没有可邀请的新成员' };
  return ok(pushEvent(a, ctx, { type: 'group.invite', origin: 'user', actor: 'user', payload: { group: groupId, members: add }, opId }));
}

/** 退群：保留此前的记录，之后收不到新消息；不会因为刷新自动重新加入。 */
export function userLeaveGroup(a: Archive, ctx: ApplyContext, opId: string, groupId: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: '你不在这个群里' };
  return ok(pushEvent(a, ctx, { type: 'group.leave', origin: 'user', actor: 'user', payload: { group: groupId }, opId }));
}

export function userPostMoment(a: Archive, ctx: ApplyContext, opId: string, text: string, image: string, visibility: MomentVis, people: string[] = [], remind: string[] = []): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const t = text.trim().slice(0, MAX_TEXT);
  const img = image.trim().slice(0, 300);
  if (!t && !img) return { ok: false, reason: '写点什么再发吧' };
  const sc = cleanScope(visibility, people, remind, pid => !!a.contacts[pid] && !a.contacts[pid]!.blocked && !!a.people[pid] && !a.people[pid]!.status && !a.people[pid]!.wall);
  return ok(pushEvent(a, ctx, { type: 'moment.post', origin: 'user', actor: 'user', payload: { text: t, ...(img ? { image: img } : {}), ...scopePayload(sc) }, opId }));
}

/** 你的朋友查看范围（三天可见那种） */
export function momentRange(a: Archive) {
  return readRange(a.me?.momentRange);
}

/** 这条你发的动态在“朋友查看范围”外了（按剧情时间；还没有剧情时间时不算） */
export function momentOutOfRange(a: Archive, chat: ChatView, post: { id: string; actor: string }): boolean {
  const range = momentRange(a);
  if (post.actor !== 'user' || range === 'all') return false;
  const tl = timeline(a, chat);
  if (tl.now.source === 'real') return false;
  return !inRange(tl.at.get(post.id), tl.now.minutes, range);
}

/** 人物看不看得到这条动态：你发的按“谁可以看”和朋友查看范围；人物发的按是不是联系人 */
export function momentSeenBy(a: Archive, chat: ChatView, post: Pick<Moment, 'id' | 'actor' | 'scope'>, pid: string): boolean {
  if (pid === post.actor) return true;
  const c = a.contacts[pid];
  if (!c || c.blocked || !a.people[pid] || a.people[pid]!.status) return false;
  if (post.actor !== 'user') return true;
  return inScope(post.scope, pid) && !momentOutOfRange(a, chat, post);
}

export function userToggleLike(a: Archive, ctx: ApplyContext, opId: string, postId: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const post = momentStates(a, ctx.chat).find(m => m.id === postId);
  if (!post) return { ok: false, reason: '动态不存在' };
  const liked = post.likes.includes('user');
  return ok(pushEvent(a, ctx, { type: liked ? 'moment.unlike' : 'moment.like', origin: 'user', actor: 'user', payload: { post: postId }, opId }));
}

export function userComment(a: Archive, ctx: ApplyContext, opId: string, postId: string, text: string, replyTo?: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const post = momentStates(a, ctx.chat).find(m => m.id === postId);
  if (!post) return { ok: false, reason: '动态不存在' };
  const t = text.trim().slice(0, 500);
  if (!t) return { ok: false, reason: '评论不能为空' };
  return ok(pushEvent(a, ctx, { type: 'moment.comment', origin: 'user', actor: 'user', payload: { post: postId, text: t, ...(replyTo ? { replyTo } : {}) }, opId }));
}

/** 初始化钱包：每个存档（分支）只能初始化一次，之后的变化只能通过交易或修正记录。 */
export function userInitWallet(a: Archive, ctx: ApplyContext, opId: string, amountText: string, currency: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  if (walletState(a, ctx.chat).initialized) return { ok: false, reason: '钱包已经设置过初始余额' };
  const cents = amountText.trim() === '0' ? 0 : parseAmount(amountText);
  if (cents === null) return { ok: false, reason: '金额格式不对，最多两位小数' };
  return ok(pushEvent(a, ctx, { type: 'wallet.init', origin: 'user', actor: 'user', payload: { amount: cents, currency: currency.trim().slice(0, 4) || '¥' }, opId }));
}

/** 余额修正：留下可追踪的修正记录，而不是直接改数字。 */
export function userAdjustWallet(a: Archive, ctx: ApplyContext, opId: string, deltaText: string, note: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const w = walletState(a, ctx.chat);
  if (!w.initialized) return { ok: false, reason: '先设置初始余额' };
  const neg = deltaText.trim().startsWith('-');
  const cents = parseAmount(deltaText.trim().replace(/^[+-]/, ''));
  if (cents === null) return { ok: false, reason: '金额格式不对' };
  const delta = neg ? -cents : cents;
  if (w.available + delta < 0) return { ok: false, reason: '修正后可用余额会小于 0' };
  if (!note.trim()) return { ok: false, reason: '请写明修正原因' };
  return ok(pushEvent(a, ctx, { type: 'wallet.adjust', origin: 'user', actor: 'user', payload: { amount: delta, note: note.trim().slice(0, 40) }, opId }));
}

export function userSendTransfer(a: Archive, ctx: ApplyContext, opId: string, personId: string, amountText: string, note: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const cents = parseAmount(amountText);
  if (cents === null) return { ok: false, reason: '金额要大于 0，最多两位小数' };
  const contact = a.contacts[personId];
  if (!contact) return { ok: false, reason: '对方还不是联系人' };
  if (contact.blocked) return { ok: false, reason: '你已在本 App 中拉黑对方' };
  const w = walletState(a, ctx.chat);
  if (!w.initialized) return { ok: false, reason: '先在钱包里设置初始余额' };
  if (cents > w.available) return { ok: false, reason: `余额不足，可用 ${formatMoney(w.available, w.currency)}` };
  const e = pushEvent(a, ctx, { type: 'transfer.send', origin: 'user', actor: 'user', payload: { transfer: newId('tf'), to: personId, amount: cents, note: note.trim().slice(0, 40) }, opId });
  const conv = ensureDmConv(a, personId);
  conv.hidden = false;
  conv.readSeq = e.seq;
  return ok(e);
}

/** 确认正文里提到、尚待确认的转账：按最新余额重新校验。 */
export function userConfirmTransfer(a: Archive, ctx: ApplyContext, eventId: string): OpResult {
  const e = a.events.find(x => x.id === eventId);
  if (!e || e.type !== 'transfer.send' || e.status !== 'needs_info' || e.actor !== 'user') return { ok: false, reason: '这笔转账不需要确认' };
  const pid = String(e.payload.to);
  const contact = a.contacts[pid];
  if (!contact || contact.blocked) return { ok: false, reason: '对方不是可转账的联系人' };
  const w = walletState(a, ctx.chat);
  if (!w.initialized) return { ok: false, reason: '先在钱包里设置初始余额' };
  if (Number(e.payload.amount) > w.available) return { ok: false, reason: `余额不足，可用 ${formatMoney(w.available, w.currency)}` };
  e.status = 'committed';
  delete e.reason;
  ensureDmConv(a, pid).hidden = false;
  return ok(e);
}

export function userRespondTransfer(a: Archive, ctx: ApplyContext, opId: string, transferId: string, action: 'accept' | 'return'): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const t = transferStates(a, ctx.chat).get(transferId);
  if (!t || t.to !== 'user') return { ok: false, reason: '找不到这笔转账' };
  if (t.status !== 'pending') return { ok: false, reason: '这笔转账已经处理过了' };
  return ok(pushEvent(a, ctx, { type: action === 'accept' ? 'transfer.accept' : 'transfer.return', origin: 'user', actor: 'user', payload: { transfer: t.id }, opId }));
}

/** 移出群成员：只有群主可以。被移出的人此前的消息保留。 */
export function userKickFromGroup(a: Archive, ctx: ApplyContext, opId: string, groupId: string, members: string[]): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: '你不在这个群里' };
  if (g.owner !== 'user') return { ok: false, reason: '只有群主可以移出成员' };
  const out = members.filter(m => g.members.includes(m));
  if (!out.length) return { ok: false, reason: '没有选择要移出的成员' };
  return ok(pushEvent(a, ctx, { type: 'group.kick', origin: 'user', actor: 'user', payload: { group: groupId, members: out }, opId }));
}

/** 改群公告（4.3）：群主才能改；没有群主的群（正文里建的）谁都能改。空的 = 清空。 */
export function userSetGroupNotice(a: Archive, ctx: ApplyContext, opId: string, groupId: string, text: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: '你不在这个群里' };
  if (g.owner !== 'user' && g.owner !== null) return { ok: false, reason: '只有群主可以改群公告' };
  const t = text.trim().slice(0, MAX_NOTICE);
  if (t === (g.notice?.text ?? '')) return { ok: false, reason: '群公告没有变化' };
  return ok(pushEvent(a, ctx, { type: 'group.notice', origin: 'user', actor: 'user', payload: { group: groupId, text: t }, opId }));
}

export function userRenameGroup(a: Archive, ctx: ApplyContext, opId: string, groupId: string, name: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const g = groupStates(a, ctx.chat).get(groupId);
  if (!g || !g.userIn) return { ok: false, reason: '你不在这个群里' };
  const n = name.trim().slice(0, MAX_NAME);
  if (!n || n === g.name) return { ok: false, reason: '群名没有变化' };
  return ok(pushEvent(a, ctx, { type: 'group.rename', origin: 'user', actor: 'user', payload: { group: groupId, name: n }, opId }));
}

/** 玩家发好友申请：对方接受后才成为联系人（由人物按人设决定）。 */
export function userSendFriendRequest(a: Archive, ctx: ApplyContext, opId: string, personId: string, greeting: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  if (!a.people[personId]) return { ok: false, reason: '人物不存在' };
  if (a.contacts[personId]) return { ok: false, reason: '已经是联系人' };
  if (a.people[personId]!.status) return { ok: false, reason: '这个人已经联系不上了' };
  if (friendRequests(a, ctx.chat).some(r => r.status === 'pending' && (r.to === personId || r.from === personId))) return { ok: false, reason: '已经有一条待处理的申请' };
  return ok(pushEvent(a, ctx, { type: 'contact.request', origin: 'user', actor: 'user', payload: { to: personId, greeting: greeting.trim().slice(0, 60) }, opId }));
}

/** 玩家处理别人发来的好友申请 */
export function userRespondFriendRequest(a: Archive, ctx: ApplyContext, opId: string, requestId: string, accept: boolean): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const req = friendRequests(a, ctx.chat).find(r => r.eventId === requestId);
  if (!req || req.to !== 'user') return { ok: false, reason: '找不到这条申请' };
  if (req.status !== 'pending') return { ok: false, reason: '这条申请已经处理过' };
  const e = pushEvent(a, ctx, { type: 'contact.respond', origin: 'user', actor: 'user', payload: { request: requestId, action: accept ? 'accept' : 'decline' }, opId });
  if (accept) a.contacts[req.from] = { personId: req.from, app: 'messages', blocked: false, pinned: false, muted: false, addedSeq: e.seq, eventId: e.id };
  return ok(e);
}

/**
 * 谁看过 {{user}} 的这条动态（只给 {{user}} 自己看）：设了“只看不互动”的联系人，发出半小时以后大多会看到。
 * 不调用模型，不进剧情；只是让“TA 在默默看”这件事能被察觉。
 */
export function momentViewers(a: Archive, post: { id: string; actor: string; likes: string[]; comments: { actor: string }[]; scope?: MomentScope }, postedAt: number | undefined, now: number | null): string[] {
  if (post.actor !== 'user' || postedAt === undefined || now === null || now - postedAt < 30) return [];
  const touched = new Set([...post.likes, ...post.comments.map(c => c.actor)]);
  const out: string[] = [];
  for (const p of Object.values(a.people)) {
    if (p.status || !a.contacts[p.id] || a.contacts[p.id]!.blocked || touched.has(p.id) || p.online?.social !== 'lurk') continue;
    if (post.scope && !inScope(post.scope, p.id)) continue;
    let h = 0;
    for (const ch of `${post.id}|${p.id}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    if (h % 10 < 8) out.push(p.id);
  }
  return out;
}
