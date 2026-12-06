/**
 * 信件 / 邮件：比聊天慢、比聊天长的往来。
 * - 邮件（现代）：几乎立刻送到，对方有空看邮箱时才会读。
 * - 书信（任何世界观，古风用驿站 / 飞鸽）：按距离花剧情时间送达，送到之前对方不知道信里写了什么。
 * 都记成 mail.send 事件，跟着剧情分支走；送达时间按剧情时间推算。
 */
import { isEventEffective, newId, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import { timeline } from './clock.ts';
import type { Proposal } from './protocol.ts';
import type { Archive } from './types.ts';

export type MailStyle = 'email' | 'letter';
export type Distance = 'near' | 'far' | 'farther';
export const DISTANCE: Record<Distance, { label: string; minutes: number }> = {
  near: { label: '同城', minutes: 24 * 60 },
  far: { label: '外地', minutes: 3 * 24 * 60 },
  farther: { label: '很远', minutes: 7 * 24 * 60 },
};
export const PAPERS = [
  { id: 'plain', label: '素笺' },
  { id: 'lined', label: '横格' },
  { id: 'grid', label: '稿纸' },
  { id: 'floral', label: '花笺' },
  { id: 'kraft', label: '牛皮纸' },
];

export interface Mail {
  id: string;
  eventId: string;
  from: string;
  to: string;
  style: MailStyle;
  subject: string;
  body: string;
  paper: string;
  at: number;
  arrive: number;
  delivered: boolean;
  replyTo?: string;
  seq: number;
}

export function mailState(a: Archive, chat: ChatView): { mails: Mail[]; now: number } {
  const tl = timeline(a, chat);
  const now = tl.now.minutes;
  const mails: Mail[] = [];
  for (const e of a.events) {
    if (e.type !== 'mail.send' || !isEventEffective(a, e, chat) || a.deletedEvents.includes(e.id)) continue;
    const p = e.payload;
    const at = tl.at.get(e.id) ?? now;
    const span = Number(p.span) || 1;
    mails.push({
      id: String(p.mail),
      eventId: e.id,
      from: e.actor,
      to: String(p.to),
      style: p.style === 'letter' ? 'letter' : 'email',
      subject: String(p.subject ?? ''),
      body: String(p.text ?? ''),
      paper: String(p.paper ?? 'plain'),
      at,
      arrive: at + span,
      delivered: at + span <= now,
      ...(p.replyTo ? { replyTo: String(p.replyTo) } : {}),
      seq: e.seq,
    });
  }
  mails.sort((x, y) => y.seq - x.seq);
  return { mails, now };
}

export function userSendMail(
  a: Archive,
  ctx: ApplyContext,
  opId: string,
  input: { to: string; style: MailStyle; subject: string; body: string; distance?: Distance; paper?: string; replyTo?: string },
): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const p = a.people[input.to];
  if (!p || p.status) return { ok: false, reason: '收信人不存在或联系不上' };
  const body = input.body.trim().slice(0, 5000);
  if (!body) return { ok: false, reason: '信里还没写内容' };
  const span = input.style === 'email' ? 1 : DISTANCE[input.distance ?? 'near'].minutes;
  const e = pushEvent(a, ctx, {
    type: 'mail.send',
    origin: 'user',
    actor: 'user',
    payload: {
      mail: newId('ml'),
      to: input.to,
      style: input.style,
      subject: input.subject.trim().slice(0, 60),
      text: body,
      span,
      ...(input.style === 'letter' ? { paper: input.paper ?? 'plain', distance: input.distance ?? 'near' } : {}),
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    },
    opId,
  });
  return { ok: true, eventId: e.id, duplicate: false };
}

/** 人物写信 / 发邮件给 {{user}} */
export function applyMail(a: Archive, p: Proposal, ctx: ApplyContext, counts: Record<string, number>, resolvePerson: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  counts['mail.send'] = (counts['mail.send'] ?? 0) + 1;
  if (counts['mail.send']! > 2) return { outcome: 'rejected', reason: '一次最多两封' };
  if (p.actor === 'user') return { outcome: 'rejected', reason: '玩家的信要在手机里写' };
  const actor = resolvePerson(p.actor);
  if (!actor || actor === 'failed' || !a.people[actor]) return { outcome: 'rejected', reason: '写信的人不存在' };
  if (a.people[actor]!.status) return { outcome: 'rejected', reason: '这个人已经不能写信了' };
  if (a.contacts[actor]?.blocked) return { outcome: 'rejected', reason: '已被拉黑' };
  const q = p as Proposal & { subject?: string; style?: string; days?: number; replyTo?: string };
  const body = String(p.content?.text ?? '').trim().slice(0, 5000);
  if (body.length < 10) return { outcome: 'rejected', reason: '信太短了，短话请发消息' };
  const style: MailStyle = q.style === 'letter' ? 'letter' : 'email';
  const days = Number(q.days);
  const span = style === 'email' ? 1 : Math.max(60, Math.round((Number.isFinite(days) && days > 0 ? Math.min(30, days) : 2) * 1440));
  const e = pushEvent(a, ctx, {
    type: 'mail.send',
    origin: p.origin === 'extracted' ? 'extracted' : 'npc_initiative',
    actor,
    payload: { mail: newId('ml'), to: 'user', style, subject: String(q.subject ?? '').slice(0, 60), text: body, span, ...(style === 'letter' ? { paper: 'plain' } : {}), ...(q.replyTo ? { replyTo: String(q.replyTo) } : {}) },
  });
  return { outcome: 'committed', eventId: e.id };
}

/** 给模型看的一句话；没送到的信不给内容 */
export function describeMail(m: Mail, who: (id: string) => string, now: number): string {
  const kind = m.style === 'email' ? '邮件' : '信';
  const from = m.from === 'user' ? '{{user}}' : who(m.from);
  const to = m.to === 'user' ? '{{user}}' : who(m.to);
  if (!m.delivered) return `${from}给${to}寄了一封${kind}${m.subject ? `「${m.subject}」` : ''}，还在路上（约 ${Math.max(1, Math.ceil((m.arrive - now) / 60))} 小时后送到），${to}还不知道内容`;
  return `${from}给${to}的${kind}${m.subject ? `「${m.subject}」` : ''}已送到：${m.body.slice(0, 600)}${m.body.length > 600 ? '……' : ''}`;
}
