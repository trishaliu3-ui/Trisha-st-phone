import { isEventEffective, type ChatView } from './archive.ts';
import { groupStates, transferStates, type GroupState, type TransferState } from './social.ts';
import type { Archive, Conversation, PhoneEvent, Person, ShareContent } from './types.ts';
import { recalledMap, redPacketStates, richLabel, type RedPacketState } from './wechat.ts';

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
  packet?: RedPacketState;
  status: PhoneEvent['status'];
  reason?: string;
  transfer?: TransferState;
  /** 转账事件里的原始金额（待确认的转账还没有转账状态） */
  amount?: number;
  replyTo?: { actor: string; text: string };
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
}

function anchorOk(e: PhoneEvent, chat: ChatView): boolean {
  const a = e.source.anchor;
  if (!a) return true;
  const m = chat.messages.find(x => x.mid === a.mid);
  return !!m && (a.swipe === undefined || a.swipe === m.swipe);
}

function shown(a: Archive, e: PhoneEvent, chat: ChatView): boolean {
  if (a.deletedEvents.includes(e.id) || a.revokedEvents.includes(e.id)) return false;
  return isEventEffective(a, e, chat) || (e.status === 'needs_info' && e.actor === 'user' && anchorOk(e, chat));
}

function preview(m: DisplayMessage, cur = '¥'): string {
  if (m.recalled || m.kind === 'system') return m.text;
  if (m.kind === 'image') return '[图片]';
  if (m.kind === 'voice') return `[语音] ${m.duration ?? 1}″`;
  if (m.kind === 'location') return `[位置] ${m.text}`;
  if (m.kind === 'sticker') return '[表情]';
  if (m.kind === 'share') return `[分享] ${m.share?.title ?? m.text}`;
  if (m.kind === 'redpacket') return `[红包] ${m.packet?.note ?? m.text}`;
  if (m.kind === 'transfer') return `[转账] ${cur}${((m.transfer?.amount ?? m.amount ?? 0) / 100).toFixed(2)}`;
  return m.text;
}

/** 会话里给玩家看的消息（私聊或群聊）。 */
export function convMessages(a: Archive, chat: ChatView, convId: string): DisplayMessage[] {
  const conv = a.convs[convId];
  if (!conv) return [];
  const key = conv.personId;
  const transfers = conv.kind === 'dm' ? transferStates(a, chat) : new Map<string, TransferState>();
  const byId = new Map(a.events.map(e => [e.id, e]));
  const recalled = recalledMap(a, chat);
  const packets = redPacketStates(a, chat);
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
      continue;
    }
    if (conv.kind === 'dm') {
      belongs = ['dm.send', 'transfer.send', 'redpacket.send', 'pat'].includes(e.type) && !e.payload.group && (e.actor === key || e.payload.to === key);
    } else {
      belongs = ['group.send', 'group.create', 'group.invite', 'group.leave', 'group.kick', 'group.rename', 'redpacket.send', 'pat'].includes(e.type) && e.payload.group === key;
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
    if (e.type === 'redpacket.send') {
      const p = packets.get(String(e.payload.packet));
      out.push({ ...base, kind: 'redpacket', text: String(e.payload.note ?? ''), amount: Number(e.payload.amount), ...(p ? { packet: p } : {}) });
      continue;
    }
    if (e.type === 'transfer.send') {
      const t = transfers.get(String(e.payload.transfer));
      out.push({ ...base, kind: 'transfer', text: String(e.payload.note ?? ''), amount: Number(e.payload.amount), ...(t ? { transfer: t } : {}) });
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
        ...(r && !a.deletedEvents.includes(r.id) && !recalled.has(r.id) ? { replyTo: { actor: r.actor, text: richLabel(r.payload, false) } } : {}),
      });
    }
  }
  return out;
}

export function convList(a: Archive, chat: ChatView): ConvSummary[] {
  const groups = groupStates(a, chat);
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
      summary = { conv, key: person.id, title: displayName(a, person.id), person, pinned: a.contacts[person.id]?.pinned ?? false };
    }
    const msgs = convMessages(a, chat, conv.id);
    const unread = msgs.filter(m => !m.mine && m.kind !== 'system' && m.status === 'committed' && m.seq > conv.readSeq).length;
    const last = [...msgs].reverse().find(m => m.kind !== 'system' || m.recalled) ?? msgs.at(-1);
    out.push({ ...summary, ...(last ? { last: { ...last, text: preview(last) } } : {}), unread });
  }
  return out.sort((x, y) => Number(y.pinned) - Number(x.pinned) || (y.last?.seq ?? y.conv.readSeq) - (x.last?.seq ?? x.conv.readSeq));
}

export function totalUnread(a: Archive, chat: ChatView): number {
  return convList(a, chat).reduce((n, c) => n + (c.person && a.contacts[c.person.id]?.muted ? 0 : c.unread), 0);
}

export function displayName(a: Archive, personId: string): string {
  if (personId === 'user') return a.me?.nickname || '我';
  const p = a.people[personId];
  if (!p) return '未知';
  return a.contacts[personId]?.remark || p.name;
}
