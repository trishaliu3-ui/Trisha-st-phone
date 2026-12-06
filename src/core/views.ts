import { isEventEffective, type ChatView } from './archive.ts';
import { groupStates, transferStates, type GroupState, type TransferState } from './social.ts';
import type { Archive, Conversation, PhoneEvent, Person } from './types.ts';

export interface DisplayMessage {
  eventId: string;
  seq: number;
  mine: boolean;
  /** 发送者：'user' 或人物 ID */
  actor: string;
  text: string;
  kind: 'text' | 'image' | 'transfer' | 'system';
  status: PhoneEvent['status'];
  reason?: string;
  transfer?: TransferState;
  /** 转账事件里的原始金额（待确认的转账还没有转账状态） */
  amount?: number;
  replyTo?: { actor: string; text: string };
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
  if (m.kind === 'image') return '[图片]';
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
  const out: DisplayMessage[] = [];
  for (const e of a.events) {
    if (e.seq <= conv.clearedSeq || !shown(a, e, chat)) continue;
    let belongs = false;
    if (conv.kind === 'dm') {
      belongs = (e.type === 'dm.send' || e.type === 'transfer.send') && (e.actor === key || e.payload.to === key);
    } else {
      belongs = ['group.send', 'group.create', 'group.invite', 'group.leave', 'group.kick', 'group.rename'].includes(e.type) && e.payload.group === key;
    }
    if (!belongs) continue;
    const base = { eventId: e.id, seq: e.seq, mine: e.actor === 'user', actor: e.actor, status: e.status, ...(e.reason ? { reason: e.reason } : {}) };
    if (e.type === 'transfer.send') {
      const t = transfers.get(String(e.payload.transfer));
      out.push({ ...base, kind: 'transfer', text: String(e.payload.note ?? ''), amount: Number(e.payload.amount), ...(t ? { transfer: t } : {}) });
    } else if (e.type !== 'group.send' && e.type.startsWith('group.')) {
      const name = (id: string) => (id === 'user' ? '你' : (a.people[id]?.name ?? '某人'));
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
      out.push({
        ...base,
        kind: e.payload.kind === 'image' ? 'image' : 'text',
        text: String(e.payload.text ?? ''),
        ...(r && !a.deletedEvents.includes(r.id) ? { replyTo: { actor: r.actor, text: String(r.payload.text ?? '') } } : {}),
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
    const last = [...msgs].reverse().find(m => m.kind !== 'system') ?? msgs.at(-1);
    out.push({ ...summary, ...(last ? { last: { ...last, text: preview(last) } } : {}), unread });
  }
  return out.sort((x, y) => Number(y.pinned) - Number(x.pinned) || (y.last?.seq ?? y.conv.readSeq) - (x.last?.seq ?? x.conv.readSeq));
}

export function totalUnread(a: Archive, chat: ChatView): number {
  return convList(a, chat).reduce((n, c) => n + (c.person && a.contacts[c.person.id]?.muted ? 0 : c.unread), 0);
}

export function displayName(a: Archive, personId: string): string {
  if (personId === 'user') return '我';
  const p = a.people[personId];
  if (!p) return '未知';
  return a.contacts[personId]?.remark || p.name;
}
