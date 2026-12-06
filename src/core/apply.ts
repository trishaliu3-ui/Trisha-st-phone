import { isEventEffective, newId, type ChatView } from './archive.ts';
import type { Proposal } from './protocol.ts';
import { applySocial, groupStates } from './social.ts';
import type { Archive, Contact, Conversation, EventSource, EventStatus, MsgKind, PersonSource, PhoneEvent, Person, ShareContent } from './types.ts';
import { cleanShare, richFromProposal, richPayload, voiceSeconds, type StickerDef } from './wechat.ts';
import { applyEvolve } from './persona.ts';
import { applyClock, dmReadState } from './clock.ts';
import { applyCalendar } from './calendar.ts';
import { applySquare, type SquareBatch } from './square.ts';
import { applyShop } from './shop.ts';
import { applyMail } from './mail.ts';
import { applyCall } from './calls.ts';
import { recentTexts, styleProblem } from './style.ts';

const STYLE_CHECKED: Record<string, 'chat' | 'post' | 'letter'> = { 'dm.send': 'chat', 'group.send': 'chat', 'moment.comment': 'chat', 'moment.post': 'post', 'sq.post': 'post', 'sq.dm': 'chat', 'mail.send': 'letter', 'call.ring': 'chat' };

export const MAX_TEXT = 1000;
export const MAX_NAME = 40;

export interface Limits {
  /** 每批最多新增的消息数（私聊 + 群聊） */
  maxMessages: number;
  /** 每批最多新增的人物数 */
  maxNewPeople: number;
  /** 每批最多新朋友圈 */
  maxPosts: number;
  /** 每批最多点赞 + 评论 */
  maxInteractions: number;
  /** 人物单笔转账上限（分） */
  maxNpcTransfer: number;
}

export const DEFAULT_LIMITS: Limits = { maxMessages: 6, maxNewPeople: 1, maxPosts: 2, maxInteractions: 8, maxNpcTransfer: 100_000 };

export interface ApplyContext {
  chat: ChatView;
  source: EventSource;
  /** 本轮玩家输入原文（用于核对“玩家明确说了什么”）；手动刷新时为空 */
  userInput?: string;
  limits: Limits;
  now: number;
  /** 可用的表情（含义 → 素材），模型按含义发表情时匹配 */
  stickers?: StickerDef[];
}

export type Outcome = 'committed' | 'needs_info' | 'rejected' | 'referenced' | 'noop';

export interface ProposalResult {
  ref: string;
  type: string;
  outcome: Outcome;
  eventId?: string;
  reason?: string;
}

// ---------- 读取工具 ----------

export function contactOf(a: Archive, personId: string): Contact | undefined {
  return a.contacts[personId];
}

export function dmConvId(personId: string): string {
  return `dm_${personId}`;
}

export function ensureDmConv(a: Archive, personId: string): Conversation {
  const id = dmConvId(personId);
  let c = a.convs[id];
  if (!c) {
    c = { id, app: 'messages', kind: 'dm', personId, readSeq: a.seq, clearedSeq: 0, hidden: false };
    a.convs[id] = c;
  }
  return c;
}

/** 当前生效的私聊消息事件（含本地删除的，用于知识/注入；显示另行过滤）。 */
export function effectiveDmEvents(a: Archive, chat: ChatView, personId: string): PhoneEvent[] {
  return a.events.filter(
    e =>
      e.type === 'dm.send' &&
      isEventEffective(a, e, chat) &&
      (e.actor === personId || e.payload.to === personId),
  );
}

export function normalizeForQuote(s: string): string {
  return s.replace(/[\s"'“”‘’「」『』《》:：,，.。!！?？~～…]/g, '').toLowerCase();
}

// ---------- 事件构造 ----------

export function pushEvent(
  a: Archive,
  ctx: ApplyContext,
  partial: Pick<PhoneEvent, 'type' | 'origin' | 'actor' | 'payload'> & { status?: EventStatus; reason?: string; opId?: string },
): PhoneEvent {
  a.seq += 1;
  const e: PhoneEvent = {
    id: newId('ev'),
    seq: a.seq,
    type: partial.type,
    status: partial.status ?? 'committed',
    origin: partial.origin,
    actor: partial.actor,
    payload: partial.payload,
    source: ctx.source,
    createdAt: ctx.now,
    ...(partial.opId ? { opId: partial.opId } : {}),
    ...(partial.reason ? { reason: partial.reason } : {}),
  };
  // 从正文提取的动作已经写在那条正文里，视为已被它计入，不再作为“新事件”注入
  if (e.origin === 'extracted' && ctx.source.kind === 'reply' && ctx.source.anchor) e.countedBy = { ...ctx.source.anchor };
  a.events.push(e);
  if (partial.opId) a.ops[partial.opId] = e.id;
  return e;
}

// ---------- 模型提议的校验与应用 ----------

/**
 * 在存档副本 a 上依次校验并应用一批模型提议。调用方负责之后的持久化；
 * 持久化失败时丢弃副本即可，原存档不受影响。
 */
export function applyProposals(a: Archive, proposals: Proposal[], ctx: ApplyContext): ProposalResult[] {
  const results: ProposalResult[] = [];
  /** 本批内 ref → 新建人物 ID */
  const refPeople = new Map<string, string>();
  const failedRefs = new Set<string>();
  let messages = 0;
  let newPeople = 0;
  const counters = { messages: () => messages, addMessage: () => void (messages += 1), posts: 0, interactions: 0 };
  /** 本批内 ref → 新建群 ID */
  const refGroups = new Map<string, string>();
  const evolved = new Set<string>();
  const clockDone = { clock: false };
  const readDone = new Set<string>();
  const sqBatch: SquareBatch = { refAccounts: new Map(), counts: {} };

  const resolvePerson = (key: string | undefined): string | undefined | 'failed' => {
    if (!key) return undefined;
    if (key.startsWith('$')) {
      const r = key.slice(1);
      if (failedRefs.has(r)) return 'failed';
      return refPeople.get(r);
    }
    return a.people[key] ? key : undefined;
  };

  proposals.forEach((p, i) => {
    const ref = typeof p.ref === 'string' && p.ref ? p.ref : `#${i + 1}`;
    const type = String(p.type ?? '');
    const done = (outcome: Outcome, extra: Partial<ProposalResult> = {}) => {
      results.push({ ref, type, outcome, ...extra });
      if (outcome === 'rejected' || outcome === 'needs_info') failedRefs.add(ref);
    };

    // 已故 / 失踪的人不能发消息、发圈、转账或做任何手机上的事（人设变化除外，用于修正状态）
    const actorId = typeof p.actor === 'string' && !p.actor.startsWith('$') ? p.actor : undefined;
    if (actorId && a.people[actorId]?.status && type !== 'person.evolve') {
      done('rejected', { reason: `${a.people[actorId]!.name} ${a.people[actorId]!.status === 'dead' ? '已故' : '已失踪'}，不能在手机上行动` });
      return;
    }
    const targetId = typeof p.to === 'string' && !p.to.startsWith('$') ? p.to : undefined;
    if (targetId && a.people[targetId]?.status && (type === 'contact.add' || type === 'dm.send' || type === 'transfer.send')) {
      done('rejected', { reason: `${a.people[targetId]!.name} 已联系不上` });
      return;
    }

    // 风格检查：人物主动发的内容不能有动作描写、太长、表情太多或和自己最近说的话几乎一样
    if (p.origin !== 'extracted' && p.actor && p.actor !== 'user' && STYLE_CHECKED[type]) {
      const text = String(p.content?.text ?? p.content?.voice ?? '');
      const who = resolvePerson(p.actor);
      const id = who && who !== 'failed' ? who : p.actor;
      const problem = styleProblem(text, recentTexts(a, ctx.chat, id), STYLE_CHECKED[type]!);
      if (problem) {
        done('rejected', { reason: `风格检查：${problem}` });
        return;
      }
    }

    if (p.kind === 'unsure') {
      done('needs_info', { reason: p.missing || '无法确定是新操作还是复述' });
      return;
    }

    switch (type) {
      case 'person.create': {
        const name = String(p.person?.name ?? '').trim();
        if (!name || name.length > MAX_NAME) return done('rejected', { reason: '人物名称为空或过长' });
        if (newPeople >= ctx.limits.maxNewPeople) return done('rejected', { reason: '超过本轮新人物上限' });
        const same = Object.values(a.people).find(x => x.name === name || x.aliases.includes(name));
        if (same) {
          // 同名不自动合并，也不重复创建：等待玩家确认是否同一人
          const ev = pushEvent(a, ctx, {
            type: 'person.create',
            origin: p.origin === 'extracted' ? 'extracted' : 'npc_initiative',
            actor: 'system',
            payload: { name, summary: String(p.person?.summary ?? ''), possibleSame: same.id },
            status: 'needs_info',
            reason: `已有同名人物「${same.name}」，需要确认是否同一人`,
          });
          return done('needs_info', { eventId: ev.id, reason: ev.reason });
        }
        const person: Person = {
          id: newId('p'),
          name,
          aliases: (p.person?.aliases ?? []).filter(s => typeof s === 'string').slice(0, 8),
          source: p.origin === 'extracted' ? 'story' : 'generated',
          summary: String(p.person?.summary ?? '').slice(0, 300),
          anchor: ctx.source.anchor,
        };
        a.people[person.id] = person;
        refPeople.set(ref, person.id);
        newPeople += 1;
        const ev = pushEvent(a, ctx, {
          type: 'person.create',
          origin: p.origin === 'extracted' ? 'extracted' : 'npc_initiative',
          actor: 'system',
          payload: { personId: person.id, name },
        });
        return done('committed', { eventId: ev.id });
      }

      case 'contact.add': {
        // 只接受从正文提取的“交换联系方式”，不允许模型凭空建立联系
        if (p.origin !== 'extracted') return done('rejected', { reason: '建立联系必须来自正文中明确发生的事件' });
        const pid = resolvePerson(p.to);
        if (pid === 'failed') return done('rejected', { reason: '依赖的提议未通过' });
        if (!pid) return done('rejected', { reason: '人物不存在' });
        if (a.contacts[pid]) return done('noop', { reason: '已经是联系人' });
        const ev = pushEvent(a, ctx, { type: 'contact.add', origin: 'extracted', actor: 'user', payload: { personId: pid } });
        a.contacts[pid] = { personId: pid, app: 'messages', blocked: false, pinned: false, muted: false, addedSeq: ev.seq, eventId: ev.id };
        return done('committed', { eventId: ev.id });
      }

      case 'dm.send': {
        if (p.kind === 'refers') {
          const target = a.events.find(e => e.id === p.refers);
          if (target && target.type === 'dm.send' && isEventEffective(a, target, ctx.chat)) {
            return done('referenced', { eventId: target.id });
          }
          return done('needs_info', { reason: '提到了过去发送的消息，但找不到对应记录' });
        }
        const rich = richFromProposal(p.content, ctx.stickers);
        const text = rich?.text ?? '';
        if (!rich || !text) return done('needs_info', { reason: p.missing || '缺少消息内容' });
        if (text.length > MAX_TEXT) return done('rejected', { reason: `消息超过 ${MAX_TEXT} 字` });
        if (messages >= ctx.limits.maxMessages) return done('rejected', { reason: '超过本轮消息上限' });

        let personId: string;
        let actor: string;
        if (p.actor === 'user') {
          if (p.origin !== 'extracted') return done('rejected', { reason: '模型不能替玩家主动发消息' });
          const pid = resolvePerson(p.to);
          if (pid === 'failed') return done('rejected', { reason: '依赖的提议未通过' });
          if (!pid) return done('needs_info', { reason: p.missing || '不清楚发给谁' });
          personId = pid;
          actor = 'user';
          // 玩家明确给出的原文必须能在玩家输入里找到，否则请玩家确认，不能代为编写
          const input = normalizeForQuote(ctx.userInput ?? '');
          if (!input || !input.includes(normalizeForQuote(text))) {
            const ev = pushEvent(a, ctx, {
              type: 'dm.send',
              origin: 'extracted',
              actor,
              payload: { to: personId, text },
              status: 'needs_info',
              reason: '玩家输入中没有这段原文，请确认要发送的内容',
            });
            return done('needs_info', { eventId: ev.id, reason: ev.reason });
          }
        } else {
          const pid = resolvePerson(p.actor);
          if (pid === 'failed') return done('rejected', { reason: '依赖的提议未通过' });
          if (!pid) return done('rejected', { reason: '发送者不存在' });
          if (p.to !== undefined && p.to !== 'user') return done('rejected', { reason: '首版只支持人物发给玩家的私聊' });
          personId = pid;
          actor = pid;
        }

        const contact = a.contacts[personId];
        if (!contact) return done('rejected', { reason: '双方还不是联系人' });
        if (contact.blocked) return done('rejected', { reason: '该人物在本 App 中被拉黑' });

        const conv = ensureDmConv(a, personId);
        conv.hidden = false; // 真正的新消息让已删除的会话重新出现
        const ev = pushEvent(a, ctx, {
          type: 'dm.send',
          origin: actor === 'user' ? 'extracted' : p.origin === 'extracted' ? 'extracted' : 'npc_initiative',
          actor,
          payload: { ...(actor === 'user' ? { to: personId } : { to: 'user' }), ...richPayload(rich), ...(dmReply(a, p.replyTo, personId) ? { replyTo: p.replyTo } : {}) },
        });
        if (actor === 'user') conv.readSeq = ev.seq;
        messages += 1;
        return done('committed', { eventId: ev.id });
      }

      case 'clock.set': {
        const r = applyClock(a, p, ctx, clockDone);
        return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
      }

      case 'calendar.add': {
        const r = applyCalendar(a, p, ctx, resolvePerson);
        return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
      }

      case 'dm.read': {
        // 人物看了消息但暂时不回（已读不回）
        const pid = resolvePerson(p.actor);
        if (!pid || pid === 'failed' || !a.contacts[pid] || a.contacts[pid]!.blocked) return done('rejected', { reason: '不是可聊天的联系人' });
        if (readDone.has(pid)) return done('noop');
        const st = dmReadState(a, ctx.chat, pid);
        if (!st.lastMine || st.read) return done('noop', { reason: '没有未读的消息' });
        readDone.add(pid);
        const ev = pushEvent(a, ctx, { type: 'dm.read', origin: 'npc_initiative', actor: pid, payload: { to: 'user' } });
        return done('committed', { eventId: ev.id });
      }

      case 'person.evolve': {
        const r = applyEvolve(a, p, ctx, resolvePerson, evolved);
        return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
      }

      default: {
        if (type === 'call.ring' || type === 'call.log') {
          const r = applyCall(a, p, ctx, sqBatch.counts, resolvePerson);
          return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
        }
        if (type === 'mail.send') {
          const r = applyMail(a, p, ctx, sqBatch.counts, resolvePerson);
          return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
        }
        if (type.startsWith('shop.')) {
          const r = applyShop(a, p, ctx, sqBatch.counts, resolvePerson);
          return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
        }
        if (type.startsWith('sq.')) {
          const r = applySquare(a, p, ctx, sqBatch, ref);
          return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
        }
        const r = applySocial(a, p, ctx, counters, resolvePerson, refGroups, ref);
        return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
      }
    }
  });

  return results;
}

/** 私聊引用：只能引用同一私聊里的消息 */
function dmReply(a: Archive, id: string | undefined, personId: string): boolean {
  if (!id) return false;
  const e = a.events.find(x => x.id === id);
  return !!e && e.type === 'dm.send' && (e.actor === personId || e.payload.to === personId);
}

// ---------- 玩家按钮操作（不经模型） ----------

/** 玩家发送的消息附加信息 */
export interface SendOpts {
  replyTo?: string;
  sticker?: string;
  share?: ShareContent;
}

export function sendPayload(text: string, kind: MsgKind, opts: SendOpts = {}): Record<string, unknown> {
  return {
    text,
    ...(kind !== 'text' ? { kind } : {}),
    ...(kind === 'voice' ? { duration: voiceSeconds(text) } : {}),
    ...(kind === 'sticker' && opts.sticker ? { sticker: opts.sticker } : {}),
    ...(kind === 'share' && opts.share ? { share: cleanShare(opts.share) } : {}),
    ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
  };
}

export type OpResult = { ok: true; eventId: string; duplicate: boolean } | { ok: false; reason: string };

export function userSendDm(a: Archive, ctx: ApplyContext, opId: string, personId: string, rawText: string, kind: MsgKind = 'text', opts: SendOpts = {}): OpResult {
  const existing = a.ops[opId];
  if (existing) return { ok: true, eventId: existing, duplicate: true };
  const text = rawText.trim();
  if (!text) return { ok: false, reason: '消息不能为空' };
  if (text.length > MAX_TEXT) return { ok: false, reason: `消息超过 ${MAX_TEXT} 字` };
  if (!a.people[personId]) return { ok: false, reason: '人物不存在' };
  const contact = a.contacts[personId];
  if (!contact) return { ok: false, reason: '对方还不是联系人' };
  if (contact.blocked) return { ok: false, reason: '你已在本 App 中拉黑对方' };
  const conv = ensureDmConv(a, personId);
  conv.hidden = false;
  const ev = pushEvent(a, ctx, { type: 'dm.send', origin: 'user', actor: 'user', payload: { to: personId, ...sendPayload(text, kind, { ...opts, ...(dmReply(a, opts.replyTo, personId) ? {} : { replyTo: undefined }) }) }, opId });
  conv.readSeq = ev.seq;
  return { ok: true, eventId: ev.id, duplicate: false };
}

export function userSetBlocked(a: Archive, ctx: ApplyContext, opId: string, personId: string, blocked: boolean): OpResult {
  const existing = a.ops[opId];
  if (existing) return { ok: true, eventId: existing, duplicate: true };
  const contact = a.contacts[personId];
  if (!contact) return { ok: false, reason: '对方还不是联系人' };
  if (contact.blocked === blocked) return { ok: false, reason: blocked ? '已经拉黑' : '没有拉黑' };
  contact.blocked = blocked;
  const ev = pushEvent(a, ctx, {
    type: blocked ? 'contact.block' : 'contact.unblock',
    origin: 'user',
    actor: 'user',
    payload: { personId, app: 'messages' },
    opId,
  });
  return { ok: true, eventId: ev.id, duplicate: false };
}

/** 手动添加联系人（玩家明确操作）。 */
export function userAddContact(a: Archive, ctx: ApplyContext, opId: string, personId: string): OpResult {
  const existing = a.ops[opId];
  if (existing) return { ok: true, eventId: existing, duplicate: true };
  if (!a.people[personId]) return { ok: false, reason: '人物不存在' };
  if (a.contacts[personId]) return { ok: false, reason: '已经是联系人' };
  if (a.people[personId]!.status) return { ok: false, reason: a.people[personId]!.status === 'dead' ? '这个人已经不在了' : '这个人已经联系不上了' };
  const ev = pushEvent(a, ctx, { type: 'contact.add', origin: 'user', actor: 'user', payload: { personId }, opId });
  a.contacts[personId] = { personId, app: 'messages', blocked: false, pinned: false, muted: false, addedSeq: ev.seq, eventId: ev.id };
  return { ok: true, eventId: ev.id, duplicate: false };
}

/** 手动创建人物：属于玩家明确设定，不挂楼层，重新生成不会删除。 */
export function userCreatePerson(a: Archive, input: { name: string; summary: string; speechStyle?: string; aliases?: string[]; source?: PersonSource; signature?: string; status?: 'dead' | 'missing' }): Person | string {
  const name = input.name.trim();
  if (!name || name.length > MAX_NAME) return '名称为空或过长';
  const person: Person = {
    id: newId('p'),
    name,
    aliases: (input.aliases ?? []).map(s => s.trim()).filter(Boolean).slice(0, 8),
    source: input.source ?? 'manual',
    summary: input.summary.trim().slice(0, 300),
    ...(input.signature?.trim() ? { signature: input.signature.trim().slice(0, 60) } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.speechStyle ? { speechStyle: input.speechStyle.trim().slice(0, 300) } : {}),
    anchor: null,
  };
  a.people[person.id] = person;
  return person;
}

/** 本地删除单条消息：只影响显示，不撤销事件，也不影响 MVU。 */
export function userDeleteMessage(a: Archive, eventId: string): boolean {
  const e = a.events.find(x => x.id === eventId);
  if (!e || a.deletedEvents.includes(eventId)) return false;
  const own = e.actor === 'user' && (e.type === 'moment.post' || e.type === 'moment.comment' || e.type === 'sq.post');
  if (!own && !['dm.send', 'group.send', 'transfer.send', 'redpacket.send', 'pat'].includes(e.type)) return false;
  a.deletedEvents.push(eventId);
  return true;
}

/** 本地删除会话：隐藏会话并清空此前记录的显示。 */
export function userDeleteConversation(a: Archive, convId: string): boolean {
  const c = a.convs[convId];
  if (!c) return false;
  c.hidden = true;
  c.clearedSeq = a.seq;
  c.readSeq = Math.max(c.readSeq, a.seq);
  return true;
}

/**
 * 撤销一段手机互动：把指定事件标记作废。
 * 已被有效正文计入的事件返回 needsRollback，由界面提示玩家回退剧情。
 */
export function userRevokeEvents(
  a: Archive,
  chat: ChatView,
  eventIds: string[],
  opts: { force?: boolean } = {},
): { revoked: string[]; needsRollback: string[] } {
  const revoked: string[] = [];
  const needsRollback: string[] = [];
  for (const id of eventIds) {
    const e = a.events.find(x => x.id === id);
    if (!e || a.revokedEvents.includes(id)) continue;
    if (e.countedBy && isAnchorActiveSafe(e, chat)) {
      needsRollback.push(id);
      // 已计入的事件：除非玩家明确选择“只作废手机记录”，否则不动，提示回退剧情
      if (!opts.force) continue;
    }
    a.revokedEvents.push(id);
    revoked.push(id);
  }
  return { revoked, needsRollback };
}

function isAnchorActiveSafe(e: PhoneEvent, chat: ChatView): boolean {
  const c = e.countedBy;
  if (!c) return false;
  const m = chat.messages.find(x => x.mid === c.mid);
  return !!m && (c.swipe === undefined || c.swipe === m.swipe);
}

export function markConvRead(a: Archive, convId: string): boolean {
  const c = a.convs[convId];
  if (!c || c.readSeq >= a.seq) return false;
  c.readSeq = a.seq;
  return true;
}

/** 玩家确认一条“待补充”的消息：确认后才正式发送（重新校验联系人与拉黑状态）。 */
export function userConfirmPending(a: Archive, eventId: string, text?: string, chat?: ChatView): OpResult {
  const e = a.events.find(x => x.id === eventId);
  if (!e || (e.type !== 'dm.send' && e.type !== 'group.send') || e.status !== 'needs_info' || e.actor !== 'user') return { ok: false, reason: '这条消息不需要确认' };
  if (e.type === 'group.send') {
    // 群消息：确认时重新检查玩家是否仍在群里
    const finalText = (text ?? String(e.payload.text ?? '')).trim();
    if (!finalText || finalText.length > MAX_TEXT) return { ok: false, reason: '消息内容无效' };
    const g = chat ? groupStates(a, chat).get(String(e.payload.group)) : undefined;
    const inGroup = !!g?.userIn;
    if (!inGroup) return { ok: false, reason: '你已不在这个群里' };
    e.payload = { ...e.payload, text: finalText };
    e.status = 'committed';
    delete e.reason;
    return { ok: true, eventId: e.id, duplicate: false };
  }
  const personId = String(e.payload.to);
  const contact = a.contacts[personId];
  if (!contact) return { ok: false, reason: '对方还不是联系人' };
  if (contact.blocked) return { ok: false, reason: '你已在本 App 中拉黑对方' };
  const finalText = (text ?? String(e.payload.text ?? '')).trim();
  if (!finalText || finalText.length > MAX_TEXT) return { ok: false, reason: '消息内容无效' };
  e.payload = { ...e.payload, text: finalText };
  e.status = 'committed';
  delete e.reason;
  const conv = ensureDmConv(a, personId);
  conv.hidden = false;
  conv.readSeq = Math.max(conv.readSeq, e.seq);
  return { ok: true, eventId: e.id, duplicate: false };
}

export function userDiscardPending(a: Archive, eventId: string): boolean {
  const e = a.events.find(x => x.id === eventId);
  if (!e || e.status !== 'needs_info') return false;
  e.status = 'cancelled';
  return true;
}

/** 找到或创建对应当前角色卡的人物。 */
export function ensureCharacterPerson(a: Archive, name: string, summary: string): Person {
  const found = Object.values(a.people).find(p => p.source === 'character' && p.name === name);
  if (found) return found;
  const person: Person = { id: newId('p'), name, aliases: [], source: 'character', summary: summary.slice(0, 300), anchor: null };
  a.people[person.id] = person;
  return person;
}

export function userUpdatePerson(
  a: Archive,
  personId: string,
  patch: { remark?: string; summary?: string; speechStyle?: string; pinned?: boolean; muted?: boolean; name?: string; signature?: string; avatar?: string | null; status?: 'dead' | 'missing' | null; birthday?: string },
): boolean {
  const p = a.people[personId];
  if (!p) return false;
  if (patch.name !== undefined && patch.name.trim() && patch.name.trim().length <= MAX_NAME && patch.name.trim() !== p.name) {
    if (!p.aliases.includes(p.name)) p.aliases = [...p.aliases, p.name].slice(-8);
    p.name = patch.name.trim();
  }
  if (patch.status !== undefined) {
    if (patch.status) p.status = patch.status;
    else delete p.status;
  }
  if (patch.birthday !== undefined) {
    const b = patch.birthday.trim();
    if (/^\d{2}-\d{2}$/.test(b)) p.birthday = b;
    else if (!b) delete p.birthday;
  }
  if (patch.signature !== undefined) p.signature = patch.signature.trim().slice(0, 60);
  if (patch.avatar !== undefined) {
    if (patch.avatar) p.avatar = patch.avatar;
    else delete p.avatar;
  }
  if (patch.summary !== undefined) p.summary = patch.summary.trim().slice(0, 300);
  if (patch.speechStyle !== undefined) p.speechStyle = patch.speechStyle.trim().slice(0, 300);
  const c = a.contacts[personId];
  if (c) {
    if (patch.remark !== undefined) c.remark = patch.remark.trim().slice(0, 40);
    if (patch.pinned !== undefined) c.pinned = patch.pinned;
    if (patch.muted !== undefined) c.muted = patch.muted;
  }
  return true;
}

/**
 * 删除人物（读取错误、不想要的人物）：
 * - 'contact'：只从通讯录删除，资料留在“其他人物”里，会话隐藏；
 * - 'all'：连资料一起删除，之后提示词里也不再有这个人。已经发生的消息记录保留在存档里，但不再显示。
 */
export function userDeletePerson(a: Archive, personId: string, mode: 'contact' | 'all'): boolean {
  if (!a.people[personId]) return false;
  delete a.contacts[personId];
  const conv = a.convs[dmConvId(personId)];
  if (conv) userDeleteConversation(a, conv.id);
  if (mode === 'all') delete a.people[personId];
  return true;
}
