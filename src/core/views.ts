import { atMe, countedUnread, noticeShort } from './group-extra.ts';
import { idSet, isEventEffective, type ChatView } from './archive.ts';
import { groupStates, transferStates, type GroupState, type TransferState } from './social.ts';
import type { Archive, Conversation, PhoneEvent, Person, ShareContent } from './types.ts';
import { recalledMap, redPacketStates, richLabel, type RedPacketState } from './wechat.ts';
import { strangerNumber, strangerThread } from './apply.ts';
import { luckiest, packetDoneText, refundText, transferBackText } from './money-extra.ts';
import { formatMoney } from './social.ts';

/** 陌生人对话的标题：正文写了号码就显示号码（像没存的号码），否则显示 TA 自报的名字 */
export function strangerTitle(a: Archive, chat: ChatView, personId: string): string {
  return strangerNumber(a, chat, personId) || a.people[personId]?.name || '陌生人';
}

export interface DisplayMessage {
  eventId: string;
  seq: number;
  mine: boolean;
  /** 发送者：'user' 或人物 ID */
  actor: string;
  text: string;
  kind: 'text' | 'image' | 'voice' | 'location' | 'sticker' | 'share' | 'transfer' | 'redpacket' | 'system';
  share?: ShareContent;
  /** 撤回后的提示（这条消息以系统提示显示） */
  recalled?: boolean;
  /** 被撤回的原文（只有自己撤回的能“重新编辑”） */
  recalledText?: string;
  duration?: number;
  sticker?: string;
  /** 共享实时位置（分钟，4.8） */
  live?: number;
  packet?: RedPacketState;
  status: PhoneEvent['status'];
  reason?: string;
  transfer?: TransferState;
  /** 转账事件里的原始金额（待确认的转账还没有转账状态） */
  amount?: number;
  replyTo?: { actor: string; text: string };
  /** 短信（不是聊天软件里的消息） */
  sms?: boolean;
  /** 从正文里收进来的：{{user}} 发的这句（不是在手机上打的字），或正文里写到的转账、红包 */
  fromStory?: boolean;
}

/** 能被引用、撤回、复制的普通消息 */
export function isPlainMessage(m: DisplayMessage): boolean {
  return ['text', 'image', 'voice', 'location', 'sticker', 'share'].includes(m.kind) && !m.recalled;
}

export interface ConvSummary {
  conv: Conversation;
  /** 私聊为人物 ID，群聊为群 ID */
  key: string;
  title: string;
  person?: Person;
  group?: GroupState;
  last?: DisplayMessage;
  unread: number;
  pinned: boolean;
  /** 不在通讯录里的人发来的（陌生人 / 未保存的号码） */
  stranger?: boolean;
  /** 正文里像是你回了、但没法确定原话的消息，等你确认（条数） */
  pending?: number;
  /** 开了消息免打扰（私聊看联系人，群聊看会话） */
  muted?: boolean;
  /** 没读的消息里有人 @ 了我（@所有人、@我的群昵称或手机昵称） */
  atMe?: boolean;
}

function anchorOk(e: PhoneEvent, chat: ChatView): boolean {
  const a = e.source.anchor;
  if (!a) return true;
  const m = chat.messages.find(x => x.mid === a.mid);
  return !!m && (a.swipe === undefined || a.swipe === m.swipe);
}

function shown(a: Archive, e: PhoneEvent, chat: ChatView): boolean {
  if ((a.deletedEvents.length && idSet(a.deletedEvents).has(e.id)) || (a.revokedEvents.length && idSet(a.revokedEvents).has(e.id))) return false;
  return isEventEffective(a, e, chat) || (e.status === 'needs_info' && e.actor === 'user' && anchorOk(e, chat));
}

function preview(m: DisplayMessage, cur = '¥'): string {
  if (m.recalled || m.kind === 'system') return m.text;
  if (m.kind === 'image') return '[图片]';
  if (m.kind === 'voice') return `[语音] ${m.duration ?? 1}″`;
  if (m.kind === 'location') return `[位置] ${m.text}`;
  if (m.kind === 'sticker') return m.text ? `[表情：${m.text}]` : '[表情]';
  if (m.kind === 'share') return `[分享] ${m.share?.title ?? m.text}`;
  if (m.kind === 'redpacket') return `[红包] ${m.packet?.note ?? m.text}`;
  if (m.kind === 'transfer') return `[转账] ${cur}${((m.transfer?.amount ?? m.amount ?? 0) / 100).toFixed(2)}`;
  return m.text;
}

/** 会话里给玩家看的消息（私聊或群聊）。 */
interface Shared {
  transfers: Map<string, TransferState>;
  byId: Map<string, PhoneEvent>;
  recalled: ReturnType<typeof recalledMap>;
  packets: ReturnType<typeof redPacketStates>;
}

function sharedOf(a: Archive, chat: ChatView): Shared {
  return { transfers: transferStates(a, chat), byId: new Map(a.events.map(e => [e.id, e])), recalled: recalledMap(a, chat), packets: redPacketStates(a, chat) };
}

export function convMessages(a: Archive, chat: ChatView, convId: string, shared?: Shared): DisplayMessage[] {
  const conv = a.convs[convId];
  if (!conv) return [];
  const key = conv.personId;
  const sh = shared ?? sharedOf(a, chat);
  const transfers = sh.transfers;
  const byId = sh.byId;
  const recalled = sh.recalled;
  const packets = sh.packets;
  const name = (id: string) => (id === 'user' ? '你' : (a.people[id]?.name ?? '某人'));
  const out: DisplayMessage[] = [];
  for (const e of a.events) {
    if (e.seq <= conv.clearedSeq || !shown(a, e, chat)) continue;
    let belongs = false;
    if (e.type === 'redpacket.grab') {
      // 领红包提示：只显示和自己有关的（自己领了别人的，或别人领了自己的）
      const p = packets.get(String(e.payload.packet));
      if (!p || !p.grabs.some(g => g.eventId === e.id)) continue;
      const inConv = conv.kind === 'dm' ? !p.group && (p.from === key || p.to === key) : p.group === key;
      if (!inConv || (e.actor !== 'user' && p.from !== 'user')) continue;
      const text = e.actor === 'user' ? (p.from === 'user' ? '你领取了自己发的红包' : `你领取了${name(p.from)}的红包`) : `${name(e.actor)}领取了你的红包`;
      out.push({ eventId: e.id, seq: e.seq, mine: false, actor: e.actor, status: e.status, kind: 'system', text });
      // 你的红包被领完（群红包、多个的）：最后一个人领完时多一行（4.4）
      const finished = p.grabs.length >= p.shares.length && p.grabs.at(-1)?.eventId === e.id;
      if (finished && p.from === 'user' && (p.group || p.count > 1)) {
        const best = luckiest(p.grabs, true, p.mode === 'lucky', p.count);
        out.push({ eventId: `${e.id}:done`, seq: e.seq, mine: false, actor: 'system', status: e.status, kind: 'system', text: packetDoneText(p.count, !!p.group, best ? name(best.actor) : undefined) });
      }
      continue;
    }
    if (e.type === 'redpacket.refund') {
      // 红包过期退回（4.4）：你发的显示退回多少；别人发给你、你没领的说一声
      const p = packets.get(String(e.payload.packet));
      if (!p || p.refundEventId !== e.id) continue;
      const inConv = conv.kind === 'dm' ? !p.group && (p.from === key || p.to === key) : p.group === key;
      if (!inConv || (p.from !== 'user' && (p.group || p.grabs.some(g => g.actor === 'user')))) continue;
      out.push({ eventId: e.id, seq: e.seq, mine: false, actor: 'system', status: e.status, kind: 'system', text: refundText(p.from === 'user', formatMoney(p.refunded ?? 0), name(p.from)) });
      continue;
    }
    if (e.type === 'transfer.return' && e.payload.auto) {
      // 转账 24 小时没收款自动退回（4.4）
      const t = transfers.get(String(e.payload.transfer));
      if (!t || t.doneEventId !== e.id || conv.kind !== 'dm' || (t.from !== key && t.to !== key)) continue;
      const mine = t.from === 'user';
      out.push({ eventId: e.id, seq: e.seq, mine: false, actor: 'system', status: e.status, kind: 'system', text: transferBackText(mine, formatMoney(t.amount), name(mine ? t.to : t.from)) });
      continue;
    }
    if (conv.kind === 'dm') {
      belongs = ['dm.send', 'transfer.send', 'redpacket.send', 'pat', 'loc.stop'].includes(e.type) && !e.payload.group && (e.actor === key || e.payload.to === key);
    } else {
      belongs = ['group.send', 'group.create', 'group.invite', 'group.leave', 'group.kick', 'group.rename', 'group.notice', 'redpacket.send', 'pat', 'loc.stop'].includes(e.type) && e.payload.group === key;
      // 群里发的“群公告：……”本身就是一条消息，不再多一行系统提示
      if (e.type === 'group.notice' && e.payload.via) belongs = false;
    }
    if (!belongs) continue;
    const base = { eventId: e.id, seq: e.seq, mine: e.actor === 'user', actor: e.actor, status: e.status, ...(e.reason ? { reason: e.reason } : {}) };
    const rc = recalled.get(e.id);
    if (rc) {
      out.push({ ...base, kind: 'system', recalled: true, text: `${e.actor === 'user' ? '你' : `“${name(e.actor)}”`}撤回了一条消息`, ...(e.actor === 'user' && !e.payload.kind ? { recalledText: String(e.payload.text ?? '') } : {}) });
      continue;
    }
    if (e.type === 'pat') {
      const t = String(e.payload.target);
      const text = `${e.actor === 'user' ? '我' : `“${name(e.actor)}”`}拍了拍${t === e.actor ? '自己' : t === 'user' ? '我' : `“${name(t)}”`}`;
      out.push({ ...base, mine: false, kind: 'system', text });
      continue;
    }
    if (e.type === 'loc.stop') {
      out.push({ ...base, mine: false, kind: 'system', text: `${e.actor === 'user' ? '你' : `“${name(e.actor)}”`}结束了实时位置共享` });
      continue;
    }
    if (e.type === 'redpacket.send') {
      const p = packets.get(String(e.payload.packet));
      out.push({ ...base, kind: 'redpacket', text: String(e.payload.note ?? ''), amount: Number(e.payload.amount), ...(p ? { packet: p } : {}), ...(e.origin === 'extracted' ? { fromStory: true } : {}) });
      continue;
    }
    if (e.type === 'transfer.send') {
      const t = transfers.get(String(e.payload.transfer));
      out.push({ ...base, kind: 'transfer', text: String(e.payload.note ?? ''), amount: Number(e.payload.amount), ...(t ? { transfer: t } : {}), ...(e.origin === 'extracted' ? { fromStory: true } : {}) });
    } else if (e.type !== 'group.send' && e.type.startsWith('group.')) {
      const who = e.actor === 'user' ? '你' : e.actor === 'system' ? '' : name(e.actor);
      const members = ((e.payload.members as string[]) ?? []).map(name).join('、');
      const text =
        e.type === 'group.create'
          ? `${who ? `${who}创建了群聊` : '群聊已建立'}，成员：${members}`
          : e.type === 'group.invite'
            ? `${who}邀请 ${members} 加入了群聊`
            : e.type === 'group.kick'
              ? `${who}将 ${members} 移出了群聊`
              : e.type === 'group.rename'
                ? `${who}将群名改为「${String(e.payload.name ?? '')}」`
                : e.type === 'group.notice'
                  ? String(e.payload.text ?? '').trim()
                    ? `${who || '群主'}修改了群公告：${noticeShort(String(e.payload.text ?? ''), 30)}`
                    : `${who || '群主'}清空了群公告`
                  : `${who}退出了群聊`;
      out.push({ ...base, mine: false, kind: 'system', text });
    } else {
      const rid = e.payload.replyTo ? String(e.payload.replyTo) : '';
      const r = rid ? byId.get(rid) : undefined;
      const k = String(e.payload.kind ?? 'text');
      out.push({
        ...base,
        kind: (['image', 'voice', 'location', 'sticker', 'share'].includes(k) ? k : 'text') as DisplayMessage['kind'],
        ...(k === 'share' && e.payload.share ? { share: e.payload.share as ShareContent } : {}),
        text: String(e.payload.text ?? ''),
        ...(e.payload.duration ? { duration: Number(e.payload.duration) } : {}),
        ...(e.payload.sticker ? { sticker: String(e.payload.sticker) } : {}),
        ...(k === 'location' && e.payload.live ? { live: Number(e.payload.live) } : {}),
        ...(e.payload.via === 'sms' ? { sms: true } : {}),
        ...(e.payload.fromStory ? { fromStory: true } : {}),
        ...(r && !idSet(a.deletedEvents).has(r.id) && !recalled.has(r.id) ? { replyTo: { actor: r.actor, text: richLabel(r.payload, false) } } : {}),
      });
    }
  }
  return out;
}

export function convList(a: Archive, chat: ChatView): ConvSummary[] {
  const groups = groupStates(a, chat);
  const sh = sharedOf(a, chat);
  const out: ConvSummary[] = [];
  for (const conv of Object.values(a.convs)) {
    if (conv.hidden) continue;
    let summary: Omit<ConvSummary, 'last' | 'unread'>;
    if (conv.kind === 'group') {
      const g = groups.get(conv.personId);
      if (!g) continue; // 建群事件已失效（例如剧情回退）
      summary = { conv, key: g.id, title: g.name, group: g, pinned: false };
    } else {
      const person = a.people[conv.personId];
      if (!person) continue;
      const stranger = !a.contacts[person.id] && strangerThread(a, chat, person.id);
      summary = { conv, key: person.id, title: stranger ? strangerTitle(a, chat, person.id) : displayName(a, person.id), person, pinned: a.contacts[person.id]?.pinned ?? false, ...(stranger ? { stranger: true } : {}) };
    }
    const msgs = convMessages(a, chat, conv.id, sh);
    const unread = msgs.filter(m => !m.mine && m.kind !== 'system' && m.status === 'committed' && m.seq > conv.readSeq).length;
    const last = [...msgs].reverse().find(m => m.kind !== 'system' || m.recalled) ?? msgs.at(-1);
    const pending = msgs.filter(m => m.mine && m.status === 'needs_info').length;
    const muted = conv.kind === 'group' ? !!conv.muted : !!(summary.person && a.contacts[summary.person.id]?.muted);
    const names = myNames(a, conv.kind === 'group' ? conv.personId : '');
    const mentioned = conv.kind === 'group' && unread > 0 && msgs.some(m => !m.mine && m.kind === 'text' && m.status === 'committed' && m.seq > conv.readSeq && atMe(m.text, names));
    out.push({ ...summary, ...(last ? { last: { ...last, text: preview(last) } } : {}), unread, ...(pending ? { pending } : {}), ...(muted ? { muted: true } : {}), ...(mentioned ? { atMe: true } : {}) });
  }
  return out.sort((x, y) => Number(y.pinned) - Number(x.pinned) || (y.last?.seq ?? y.conv.readSeq) - (x.last?.seq ?? x.conv.readSeq));
}

export function totalUnread(a: Archive, chat: ChatView): number {
  return convList(a, chat).reduce((n, c) => n + countedUnread(c.unread, !!c.muted, !!c.atMe), 0);
}

let userNames: () => string[] = () => [];
/** 界面启动时告诉这里酒馆的用户名（core 里拿不到），用来认“有人 @ 我” */
export function setUserNames(fn: () => string[]): void {
  userNames = fn;
}

/** 群里别人 @ 我时可能用的名字：我在这个群的群昵称、手机里的昵称（酒馆用户名由界面另外补上） */
export function myNames(a: Archive, groupId: string, extra: readonly string[] = []): string[] {
  return [groupId ? a.groupNicks?.[groupId] : '', a.me?.nickname, ...userNames(), ...extra].filter((x): x is string => !!x && !!x.trim());
}

export function displayName(a: Archive, personId: string): string {
  if (personId === 'user') return a.me?.nickname || '我';
  const p = a.people[personId];
  if (!p) return '未知';
  return a.contacts[personId]?.remark || p.name;
}
