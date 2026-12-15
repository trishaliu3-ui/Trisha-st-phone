/**
 * 信件 / 邮件：比聊天慢、比聊天长的往来。
 * - 邮件（现代）：几乎立刻送到，对方有空看邮箱时才会读。
 * - 书信（任何世界观，古风用驿站 / 飞鸽）：按距离花剧情时间送达，送到之前对方不知道信里写了什么。
 * - 外部来信（ext）：学校、公司、平台、国外的朋友 / 合作方……不是手机联系人的人和机构。
 *   外文邮件可以带中文翻译。{{user}} 也可以给任意邮箱地址写信。
 * 都记成 mail.send 事件，跟着剧情分支走；送达时间按剧情时间推算。
 */
import { isAnchorActive, isEventEffective, newId, type ChatView, idSet } from './archive.ts';
import { normalizeForQuote, pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import { normText } from './who.ts';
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

/** 外部来信的分类 */
export type MailCat = 'personal' | 'school' | 'work' | 'service' | 'other';
export const MAIL_CATS: Record<MailCat, string> = { personal: '私人', school: '学校', work: '工作', service: '通知', other: '其他' };

/** 不在通讯录里的通信方（机构或个人） */
export interface MailParty {
  name: string;
  addr: string;
}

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
  /** from 或 to 为 'ext' 时：对方的名字和地址 */
  ext?: MailParty;
  cat: MailCat;
  /** 外文邮件：语言和中文翻译 */
  lang?: string;
  translation?: string;
  /** 正文里写到的（不是在手机上写的、也不是人物在手机上主动寄的） */
  fromStory?: boolean;
}

function party(v: unknown): MailParty | undefined {
  const o = v as { name?: unknown; addr?: unknown } | undefined;
  const name = String(o?.name ?? '').trim().slice(0, 40);
  const addr = String(o?.addr ?? '').trim().slice(0, 80);
  return name || addr ? { name: name || addr, addr } : undefined;
}

function catOf(v: unknown): MailCat {
  return v === 'school' || v === 'work' || v === 'service' || v === 'other' ? v : 'personal';
}

export function mailState(a: Archive, chat: ChatView): { mails: Mail[]; now: number } {
  const tl = timeline(a, chat);
  const now = tl.now.minutes;
  const mails: Mail[] = [];
  for (const e of a.events) {
    if (e.type !== 'mail.send' || !isEventEffective(a, e, chat) || idSet(a.deletedEvents).has(e.id)) continue;
    const p = e.payload;
    const at = tl.at.get(e.id) ?? now;
    // 邮件发出就到（对方什么时候看是另一回事）；书信按路程走
    const span = p.style === 'letter' ? Number(p.span) || 1 : 0;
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
      ...(party(p.ext) ? { ext: party(p.ext)! } : {}),
      cat: catOf(p.cat),
      ...(p.lang && p.translation ? { lang: String(p.lang), translation: String(p.translation) } : {}),
      ...(e.origin === 'extracted' ? { fromStory: true } : {}),
    });
  }
  mails.sort((x, y) => y.seq - x.seq);
  return { mails, now };
}

export function userSendMail(
  a: Archive,
  ctx: ApplyContext,
  opId: string,
  input: { to: string; style: MailStyle; subject: string; body: string; distance?: Distance; paper?: string; replyTo?: string; ext?: MailParty; cat?: MailCat },
): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const ext = input.to === 'ext' ? party(input.ext) : undefined;
  if (input.to === 'ext') {
    if (!ext) return { ok: false, reason: '写上收件人的名字或地址' };
    if (input.style === 'email' && ext.addr && !/^[^\s@]+@[^\s@]+$/.test(ext.addr)) return { ok: false, reason: '邮箱地址格式不对，例如 name@example.com' };
  } else {
    const p = a.people[input.to];
    if (!p || p.status) return { ok: false, reason: '收信人不存在或联系不上' };
  }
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
      ...(ext ? { ext, cat: input.cat ?? 'personal' } : {}),
    },
    opId,
  });
  return { ok: true, eventId: e.id, duplicate: false };
}

/** 正文里同一封信的判断窗口（剧情时间，分钟） */
const SAME_MAIL_MIN = 3 * 24 * 60;

/**
 * 正文里写到的这封信 / 邮件是不是已经记过了：同一个写信人、同一个收信人（外部的比名字），
 * 正文一样（标点空白不算，或者一封是另一封的一部分），或者主题一样；三天（剧情时间）之内、还在这条剧情线上。
 * 正文常常下一楼再提“他昨天那封邮件里说……”，这时不该再收一封。
 */
export function sameStoryMail(a: Archive, chat: ChatView, k: { from: string; to: string; ext?: string; subject: string; body: string }, nowMs: number): boolean {
  const body = normText(k.body);
  const subject = normText(k.subject);
  const cands = a.events.filter(e => {
    if (e.type !== 'mail.send' || e.status === 'rejected' || e.actor !== k.from || String(e.payload.to) !== k.to) return false;
    if (k.ext !== undefined && normText(party(e.payload.ext)?.name ?? '') !== normText(k.ext)) return false;
    if (!(e.origin === 'extracted' ? isAnchorActive(e.source.anchor, chat) : isEventEffective(a, e, chat))) return false;
    const b = normText(String(e.payload.text ?? ''));
    const sameBody = !!body && !!b && (b === body || (Math.min(b.length, body.length) >= 12 && (b.includes(body) || body.includes(b))));
    const sameSubject = !!subject && normText(String(e.payload.subject ?? '')) === subject;
    return sameBody || sameSubject;
  });
  if (!cands.length) return false;
  const tl = timeline(a, chat);
  if (tl.now.source === 'real') return cands.some(e => Math.abs(nowMs - e.createdAt) < SAME_MAIL_MIN * 60000);
  const now = tl.now.minutes;
  return cands.some(e => {
    const at = tl.at.get(e.id);
    return at === undefined || Math.abs(now - at) < SAME_MAIL_MIN;
  });
}

/** 书信路上要几天 → 分钟；正文里写到的信默认已经送到（正文写“收到了信”） */
function spanOf(style: MailStyle, days: unknown, fromStory: boolean): number {
  if (style === 'email') return 1;
  const d = Number(days);
  if (Number.isFinite(d) && d > 0) return Math.max(60, Math.round(Math.min(30, d) * 1440));
  return fromStory ? 1 : 2 * 1440;
}

/** 人物写信 / 发邮件给 {{user}}；正文里写到的（origin extracted）也走这里，{{user}} 在正文里写的信见 applyUserStoryMail */
export function applyMail(a: Archive, p: Proposal, ctx: ApplyContext, counts: Record<string, number>, resolvePerson: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  const story = p.origin === 'extracted';
  if (p.actor === 'user') return story ? applyUserStoryMail(a, p, ctx, counts, resolvePerson) : { outcome: 'rejected', reason: '玩家的信要在手机里写' };
  const q = p as Proposal & { subject?: string; style?: string; days?: number; replyTo?: string; from?: unknown; cat?: string; lang?: string; translation?: string };
  if (p.actor === 'ext' || (!p.actor && q.from)) return applyExtMail(a, p, ctx, counts);
  const key = story ? 'mail.story' : 'mail.send';
  counts[key] = (counts[key] ?? 0) + 1;
  if (counts[key]! > (story ? 3 : 2)) return { outcome: 'rejected', reason: story ? '一次最多记三封' : '一次最多两封' };
  const actor = resolvePerson(p.actor);
  if (!actor || actor === 'failed' || !a.people[actor]) return { outcome: 'rejected', reason: '写信的人不存在' };
  if (!story && a.people[actor]!.status) return { outcome: 'rejected', reason: '这个人已经不能写信了' };
  if (a.contacts[actor]?.blocked) return { outcome: 'rejected', reason: '已被拉黑' };
  const body = String(p.content?.text ?? '').trim().slice(0, 5000);
  // 正文里写到的信常常只转述了一两句，照收；人物主动写的太短就该发消息
  if (body.length < (story ? 4 : 10)) return { outcome: 'rejected', reason: story ? '信的内容太少了' : '信太短了，短话请发消息' };
  const style: MailStyle = q.style === 'letter' ? 'letter' : 'email';
  const subject = String(q.subject ?? '').slice(0, 60);
  if (story && sameStoryMail(a, ctx.chat, { from: actor, to: 'user', subject, body }, ctx.now)) return { outcome: 'noop', reason: '这封已经记过了' };
  const span = spanOf(style, q.days, story);
  const e = pushEvent(a, ctx, {
    type: 'mail.send',
    origin: story ? 'extracted' : 'npc_initiative',
    actor,
    payload: { mail: newId('ml'), to: 'user', style, subject, text: body, span, ...(style === 'letter' ? { paper: 'plain' } : {}), ...(q.replyTo ? { replyTo: String(q.replyTo) } : {}) },
  });
  return { outcome: 'committed', eventId: e.id };
}

/**
 * {{user}} 在正文里写信、发邮件：正文（或玩家输入）里找得到信的原文才记，标“正文里”。
 * 找不到原文就不记——手机里你写的信只能是你写过的话，不替你编。
 */
function applyUserStoryMail(a: Archive, p: Proposal, ctx: ApplyContext, counts: Record<string, number>, resolvePerson: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  const q = p as Proposal & { subject?: string; style?: string; days?: number; replyTo?: string; ext?: unknown; cat?: string };
  counts['mail.story'] = (counts['mail.story'] ?? 0) + 1;
  if (counts['mail.story']! > 3) return { outcome: 'rejected', reason: '一次最多记三封' };
  const ext = p.to === 'ext' ? party(q.ext) : undefined;
  let to = 'ext';
  if (p.to === 'ext') {
    if (!ext) return { outcome: 'rejected', reason: '缺少收件人' };
  } else {
    const pid = resolvePerson(p.to);
    if (!pid || pid === 'failed' || !a.people[pid]) return { outcome: 'rejected', reason: '收信人不存在' };
    to = pid;
  }
  const body = String(p.content?.text ?? '').trim().slice(0, 5000);
  if (body.length < 4) return { outcome: 'rejected', reason: '信的内容太少了' };
  const quote = normalizeForQuote(body);
  if (!(normalizeForQuote(ctx.storyText ?? '').includes(quote) || normalizeForQuote(ctx.userInput ?? '').includes(quote))) return { outcome: 'rejected', reason: '正文里没找到这封信的原文，没有记' };
  const style: MailStyle = q.style === 'letter' ? 'letter' : 'email';
  const subject = String(q.subject ?? '').trim().slice(0, 60);
  if (sameStoryMail(a, ctx.chat, { from: 'user', to, ...(ext ? { ext: ext.name } : {}), subject, body }, ctx.now)) return { outcome: 'noop', reason: '这封已经记过了' };
  // 你寄出的书信照样要走几天（正文没写就算同城一天）；邮件立刻到
  const days = Number(q.days);
  const span = style === 'email' ? 1 : Number.isFinite(days) && days > 0 ? Math.max(60, Math.round(Math.min(30, days) * 1440)) : DISTANCE.near.minutes;
  const e = pushEvent(a, ctx, {
    type: 'mail.send',
    origin: 'extracted',
    actor: 'user',
    payload: { mail: newId('ml'), to, style, subject, text: body, span, ...(style === 'letter' ? { paper: 'plain' } : {}), ...(q.replyTo ? { replyTo: String(q.replyTo) } : {}), ...(ext ? { ext, cat: catOf(q.cat) } : {}) },
  });
  return { outcome: 'committed', eventId: e.id };
}

/** 学校、公司、平台、国外的人等外部来信 */
function applyExtMail(a: Archive, p: Proposal, ctx: ApplyContext, counts: Record<string, number>): { outcome: Outcome; eventId?: string; reason?: string } {
  counts['mail.ext'] = (counts['mail.ext'] ?? 0) + 1;
  if (counts['mail.ext']! > 3) return { outcome: 'rejected', reason: '一次最多三封外部邮件' };
  const story = p.origin === 'extracted';
  const q = p as Proposal & { subject?: string; style?: string; days?: number; replyTo?: string; from?: unknown; cat?: string; lang?: string; translation?: string };
  const from = party(q.from);
  if (!from) return { outcome: 'rejected', reason: '缺少发件人' };
  // 通讯录里的人要用自己的身份写，不能冒充成外部来信
  if (Object.values(a.people).some(x => x.name === from.name)) return { outcome: 'rejected', reason: '这是人物列表里的人，应该用人物 ID 写信' };
  const body = String(p.content?.text ?? '').trim().slice(0, 5000);
  if (body.length < (story ? 4 : 10)) return { outcome: 'rejected', reason: '邮件太短了' };
  const subject = String(q.subject ?? '').trim().slice(0, 60);
  if (story && sameStoryMail(a, ctx.chat, { from: 'ext', to: 'user', ext: from.name, subject, body }, ctx.now)) return { outcome: 'noop', reason: '这封已经记过了' };
  const style: MailStyle = q.style === 'letter' ? 'letter' : 'email';
  const span = spanOf(style, q.days, story);
  const lang = String(q.lang ?? '').trim().slice(0, 20);
  const translation = String(q.translation ?? '').trim().slice(0, 5000);
  const e = pushEvent(a, ctx, {
    type: 'mail.send',
    origin: story ? 'extracted' : 'npc_initiative',
    actor: 'ext',
    payload: { mail: newId('ml'), to: 'user', style, subject, text: body, span, ext: from, cat: catOf(q.cat), ...(lang && translation && !/^zh/i.test(lang) ? { lang, translation } : {}), ...(style === 'letter' ? { paper: 'plain' } : {}), ...(q.replyTo ? { replyTo: String(q.replyTo) } : {}) },
  });
  return { outcome: 'committed', eventId: e.id };
}

/** 信件里通信方的名字 */
export function mailPartyName(m: Mail, side: 'from' | 'to', who: (id: string) => string, me = '{{user}}'): string {
  const id = side === 'from' ? m.from : m.to;
  if (id === 'user') return me;
  if (id === 'ext') return m.ext?.name ?? '（外部）';
  return who(id);
}

/** 给模型看的一句话；没送到的信不给内容 */
export function describeMail(m: Mail, who: (id: string) => string, now: number): string {
  const kind = m.style === 'email' ? '邮件' : '信';
  const from = mailPartyName(m, 'from', who) + (m.from === 'ext' ? `（${MAIL_CATS[m.cat]}${m.ext?.addr ? ` ${m.ext.addr}` : ''}）` : '');
  const to = mailPartyName(m, 'to', who) + (m.to === 'ext' && m.ext?.addr ? `（${m.ext.addr}）` : '');
  if (!m.delivered) return `${from}给${to}寄了一封${kind}${m.subject ? `「${m.subject}」` : ''}，还在路上（约 ${Math.max(1, Math.ceil((m.arrive - now) / 60))} 小时后送到），${to}还不知道内容`;
  return `${from}给${to}的${kind}${m.subject ? `「${m.subject}」` : ''}已送到：${m.body.replace(/\s*\n\s*/g, ' / ').slice(0, 600)}${m.body.length > 600 ? '……' : ''}${m.translation ? `（中文意思：${m.translation.replace(/\s*\n\s*/g, ' / ').slice(0, 300)}）` : ''}`;
}
