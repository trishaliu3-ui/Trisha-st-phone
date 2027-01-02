import { findPerson, normText } from './who.ts';
import { asleepFor, maxLen, maxPerReply } from './online.ts';
import { HARD_MAX, splitMessage } from './long-msg.ts';
import { likedSongs, resolveShare, type ShareCatalog } from './share-ref.ts';
import { isEventEffective, newId, type ChatView, idSet } from './archive.ts';
import type { Proposal } from './protocol.ts';
import { applySocial, groupStates } from './social.ts';
import type { Archive, Contact, Conversation, EventSource, EventStatus, MsgKind, PersonSource, PhoneEvent, Person, ShareContent } from './types.ts';
import { npcReactCheck } from './reactions.ts';
import { cleanShare, richFromProposal, richPayload, voiceSeconds, type StickerDef } from './wechat.ts';
import { applyEvolve } from './persona.ts';
import { applyClock, dmReadState, storyNow, timeline } from './clock.ts';
import { applyCalendar, applyCalendarCancel } from './calendar.ts';
import { applySquare, type SquareBatch } from './square.ts';
import { applyShop } from './shop.ts';
import { applyMail } from './mail.ts';
import { applyCall } from './calls.ts';
import { applyDatingStory } from './dating-story.ts';
import { applyStoryGame } from './story-media.ts';
import { recentTexts, styleAllowance, styleProblem } from './style.ts';
import { applyPeek } from './knowing.ts';
import { groupCap, mentions, overCapReason, type Voice } from './group-life.ts';
import { readSlip, SLIP_COOLDOWN_EVENTS, SLIPS_PER_BATCH, type Slip } from './slips.ts';
import { archiveGroupLife } from './group-life-archive.ts';
import { applyCouple, COUPLE_TYPES, type CoupleBatch } from './couple-story.ts';
import { applyTheirPhone } from './their-phone.ts';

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
  /** 本轮正文原文：正文里明确写了 {{user}} 在手机上回了什么，也照收（标“正文里发的”） */
  storyText?: string;
  limits: Limits;
  now: number;
  /** 可用的表情（含义 → 素材），模型按含义发表情时匹配 */
  stickers?: StickerDef[];
  /** 你音乐里、书架上的东西（人物分享歌时按 ID 找） */
  shareCatalog?: ShareCatalog;
  /** 这次是在等谁回你（被你叫醒的人可以回） */
  scopePerson?: string;
  /** 消息太长时：拆成几条连发（默认）/ 照原样发 / 拦下 */
  longMode?: 'split' | 'keep' | 'reject';
  /** 你手动叫醒的（群里）：在睡觉的人这次也可以说话 */
  wakeAll?: boolean;
  /** 只记正文里明确发生的（“只看不动”）：人物主动做的一律不收 */
  extractOnly?: boolean;
  /** 群像真的群（4.2）：潜水的人一批里最多冒一句 */
  groupLife?: boolean;
  /** 人物会手滑（4.6）：开着才收 slip 和 typing.abandon */
  humanSlips?: boolean;
  /** 表情回应（6.6）：开着才收 msg.react */
  reactions?: boolean;
  /** 情侣空间（6.2d）：设置开着时是世界观（出题用），关着是 undefined，不收 couple.* */
  couple?: import('./world-style.ts').WorldKind;
  /** 翻 TA 的手机（6.3）：这次请求就是翻这个人的手机，才收 their.phone */
  theirPhone?: { person: string; mode: import('./their-phone.ts').SnoopMode };
}

/** 4.6：能带 slip 的提议 */
const SLIP_TYPES = new Set(['dm.send', 'group.send', 'moment.post']);

/** 这个人最近手滑过（打错字、发错、深夜冲动、打了字没发）：频率克制，这次不再手滑 */
function slippedLately(a: Archive, id: string): boolean {
  return a.events.slice(-SLIP_COOLDOWN_EVENTS).some(e => e.actor === id && (!!e.payload.slip || e.type === 'typing.abandon'));
}

const ONLINE_GATED = new Set(['dm.send', 'call.ring', 'contact.request', 'moment.post', 'moment.like', 'moment.comment']);

/** 按“手机上的样子”这件事该不该发生；不该的返回原因 */
function onlineGate(a: Archive, ctx: ApplyContext, type: string, id: string, o: import('./online.ts').OnlineStyle | undefined): string {
  if (!o) return '';
  if ((type === 'dm.send' || type === 'call.ring' || type === 'contact.request') && o.initiative && id !== ctx.scopePerson) {
    // 是在回你的消息就不算主动
    let last: string | undefined;
    for (const e of a.events) if (e.type === 'dm.send' && !e.payload.group && ((e.actor === 'user' && e.payload.to === id) || e.actor === id) && isEventEffective(a, e, ctx.chat)) last = e.actor;
    const replying = last === 'user';
    if (!replying) {
      if (o.initiative === 'never') return '几乎从不主动找人';
      if (o.initiative === 'rarely' && Math.random() < 0.75) return '很少主动找人（这次没有）';
    }
  }
  if (type === 'moment.post' && o.posts) {
    if (o.posts === 'never') return '从不发动态';
    if (o.posts === 'rarely') {
      const t = storyNow(a, ctx.chat);
      const tl = timeline(a, ctx.chat);
      const lastPost = [...a.events].reverse().find(e => e.type === 'moment.post' && e.actor === id && isEventEffective(a, e, ctx.chat));
      const at = lastPost ? tl.at.get(lastPost.id) : undefined;
      if (lastPost && (t.source === 'real' || at === undefined || t.minutes - at < 14 * 1440)) return '很少发动态（最近已经发过）';
    }
  }
  if ((type === 'moment.like' || type === 'moment.comment') && o.social) {
    if (o.social === 'none' || o.social === 'lurk') return o.social === 'lurk' ? '只看别人的动态，不点赞不评论' : '不碰别人的动态';
    if (o.social === 'likes' && type === 'moment.comment') return '只点赞，不评论';
  }
  return '';
}

/** 在睡觉时不会主动做的事 */
const ASLEEP_GATED = new Set(['typing.abandon', 'dm.send', 'group.send', 'moment.post', 'moment.comment', 'moment.like', 'call.ring', 'transfer.send', 'redpacket.send', 'pat', 'msg.react', 'sq.post', 'sq.dm', 'mail.send', 'contact.request']);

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

/** 陌生人对话：不在通讯录里的人在正文里给 {{user}} 发过消息（还没加联系人时，双方可以接着聊） */
export function strangerThread(a: Archive, chat: ChatView, personId: string): boolean {
  if (a.contacts[personId] || !a.people[personId] || a.people[personId]!.status) return false;
  return a.events.some(e => e.type === 'dm.send' && e.actor === personId && e.payload.stranger === true && isEventEffective(a, e, chat));
}

/** 陌生人最后一次是用短信还是聊天软件发来的 */
export function lastStrangerVia(a: Archive, chat: ChatView, personId: string): string {
  for (let i = a.events.length - 1; i >= 0; i--) {
    const e = a.events[i]!;
    if (e.type === 'dm.send' && e.actor === personId && isEventEffective(a, e, chat)) return String(e.payload.via ?? 'app');
  }
  return 'app';
}

/** 陌生人对话里看到的号码（正文写了的话） */
export function strangerNumber(a: Archive, chat: ChatView, personId: string): string {
  for (let i = a.events.length - 1; i >= 0; i--) {
    const e = a.events[i]!;
    if (e.type === 'dm.send' && e.actor === personId && e.payload.number && isEventEffective(a, e, chat)) return String(e.payload.number);
  }
  return '';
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
  /** 这一批里你发给谁的话没能记进手机（待确认）：人物 → 那条待确认的事件。TA 之后的回复先压着，等你确认了一起出现 */
  const held = new Map<string, string>();
  const failedRefs = new Set<string>();
  let messages = 0;
  const perPerson = new Map<string, number>();
  let newPeople = 0;
  /** 这一批里墙（4.7）发了几条 */
  let wallPosts = 0;
  const counters = { messages: () => messages, addMessage: () => void (messages += 1), posts: 0, interactions: 0 };
  /** 本批内 ref → 新建群 ID */
  const refGroups = new Map<string, string>();
  const evolved = new Set<string>();
  const clockDone = { clock: false };
  const readDone = new Set<string>();
  const sqBatch: SquareBatch = { refAccounts: new Map(), counts: {} };
  /** 群像真的群：每个群里每个人的样子（按需算一次）、这一批说了几条 */
  const lifeCache = new Map<string, Map<string, Voice> | null>();
  const groupSaid = new Map<string, number>();
  let slipsUsed = 0;
  let reactsUsed = 0;
  const coupleBatch: CoupleBatch = { seen: new Set() };

  const resolvePerson = (key: string | undefined): string | undefined | 'failed' => {
    if (!key) return undefined;
    if (key.startsWith('$')) {
      const r = key.slice(1);
      if (failedRefs.has(r)) return 'failed';
      return refPeople.get(r);
    }
    return a.people[key] ? key : undefined;
  };

  let nowMin: number | null | undefined;
  /** 一批提议的队列：太长的消息拆成几条以后，后面几条插到原来那条后面 */
  const queue = [...proposals];
  const handle = (p: Proposal, i: number): void => {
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
    // 表白墙这类公共账号（4.7）：只发墙上的投稿，一批最多一条；私聊回复由程序发
    if (actorId && a.people[actorId]?.wall && type !== 'person.evolve') {
      if (type !== 'moment.post') return done('rejected', { reason: `「${a.people[actorId]!.name}」是公共账号，只发墙上的投稿` });
      if (wallPosts >= 1) return done('rejected', { reason: '墙一批最多发一条' });
      wallPosts += 1;
    }
    const targetId = typeof p.to === 'string' && !p.to.startsWith('$') ? p.to : undefined;
    if (targetId && a.people[targetId]?.status && (type === 'contact.add' || type === 'dm.send' || type === 'transfer.send')) {
      done('rejected', { reason: `${a.people[targetId]!.name} 已联系不上` });
      return;
    }

    if (ctx.extractOnly && p.origin !== 'extracted' && type !== 'clock.set' && type !== 'calendar.add') {
      done('rejected', { reason: '只看不动：只记正文里写了的，人物不主动' });
      return;
    }
    // 作息：在睡觉的人不会主动发消息、发圈、打电话（你叫醒的、正在回你的那个人除外；正文里写了的照样记）
    if (p.origin !== 'extracted' && ASLEEP_GATED.has(type) && p.actor && p.actor !== 'user') {
      const who = resolvePerson(p.actor);
      const id = who && who !== 'failed' ? who : p.actor;
      const person = a.people[id];
      if (person?.online?.sleep && id !== ctx.scopePerson && !ctx.wakeAll) {
        if (nowMin === undefined) {
          const t = storyNow(a, ctx.chat);
          nowMin = t.source === 'real' ? null : t.minutes;
        }
        const nm = nowMin;
        if (nm !== null && asleepFor(person.online, ((nm % 1440) + 1440) % 1440) > 0) {
          done('rejected', { reason: `${person.name}这会儿在睡觉（${person.online.sleep}）` });
          return;
        }
      }
    }

    // 手机上的样子：会不会主动找你、发不发动态、在别人动态下互不互动（程序把关，不全靠模型临场判断）
    if (p.origin !== 'extracted' && p.actor && p.actor !== 'user' && ONLINE_GATED.has(type)) {
      const who = resolvePerson(p.actor);
      const id = who && who !== 'failed' ? who : p.actor;
      const o = a.people[id]?.online;
      const name = a.people[id]?.name ?? '';
      const why = onlineGate(a, ctx, type, id, o);
      if (why) {
        done('rejected', { reason: `${name}${why}` });
        return;
      }
    }

    // 群像真的群：潜水、隔很久冒一句的人一批里在一个群最多一条，爱发表情的两条；被 @ 到的多一条
    if (ctx.groupLife && type === 'group.send' && p.origin !== 'extracted' && p.actor && p.actor !== 'user' && !((p as { __part?: number }).__part! > 1)) {
      const gid = String(p.group ?? '');
      const who = resolvePerson(p.actor);
      const id = who && who !== 'failed' ? who : p.actor;
      if (!lifeCache.has(gid)) lifeCache.set(gid, archiveGroupLife(a, ctx.chat, gid)?.voices ?? null);
      const v = lifeCache.get(gid)?.get(id);
      if (v && groupCap(v) !== Infinity) {
        const k = `${gid}|${id}`;
        const n = (groupSaid.get(k) ?? 0) + 1;
        groupSaid.set(k, n);
        if (n > groupCap(v) + (mentionedLately(a, ctx.chat, gid, id) ? 1 : 0)) {
          done('rejected', { reason: `${a.people[id]?.name ?? ''}${overCapReason(v)}` });
          return;
        }
      }
    }

    // 4.6 人物会手滑：开关开着、人物主动做的、一批最多一次、同一个人最近没手滑过，才留下 slip；不合规矩只是去掉 slip，消息照发
    if ((p as { slip?: unknown }).slip !== undefined) {
      const sp = p as Proposal & { slip?: unknown; fix?: unknown; __part?: number };
      const who = sp.actor && sp.actor !== 'user' ? resolvePerson(sp.actor) : undefined;
      const id = who && who !== 'failed' ? who : '';
      let slip: Slip | null = null;
      if (ctx.humanSlips && id && sp.origin !== 'extracted' && !sp.__part && slipsUsed < SLIPS_PER_BATCH && SLIP_TYPES.has(type) && !slippedLately(a, id)) {
        if (nowMin === undefined) {
          const t = storyNow(a, ctx.chat);
          nowMin = t.source === 'real' ? null : t.minutes;
        }
        const minute = nowMin ?? (() => { const d = new Date(ctx.now); return d.getHours() * 60 + d.getMinutes(); })();
        const msgKind = sp.content?.text ? 'text' : 'other';
        slip = readSlip(sp.slip, { where: type === 'moment.post' ? 'moment' : type === 'group.send' ? 'group' : 'dm', text: String(sp.content?.text ?? ''), msgKind, minuteOfDay: minute, fix: sp.fix, seed: `${id}|${String(sp.content?.text ?? '')}|${ctx.now}` });
      }
      const { slip: _s, fix: _f, ...rest } = sp;
      p = (slip ? { ...rest, __slip: slip } : rest) as Proposal;
      if (slip) slipsUsed += 1;
    }

    // 风格检查：人物主动发的内容不能有动作描写、太长、表情太多或和自己最近说的话几乎一样
    if (p.origin !== 'extracted' && p.actor && p.actor !== 'user' && STYLE_CHECKED[type]) {
      const text = String(p.content?.text ?? p.content?.voice ?? '');
      const who = resolvePerson(p.actor);
      const id = who && who !== 'failed' ? who : p.actor;
      const person = a.people[id];
      const kind = STYLE_CHECKED[type]!;
      const limit = Math.round(maxLen(person) * (styleAllowance(person?.online).foreign || /[A-Za-z\u0400-\u04FF]{3}/.test(text) ? 1.8 : 1));
      const pp = p as Proposal & { long?: unknown; __part?: number };
      // 太长：认真的长消息（标了 long，同一个人不常用）整段发；其他的按句子拆成几条连发；你设成“拦下”时才拦
      let skipLength = !!pp.__part || kind !== 'chat';
      if (!skipLength && text.length > limit && (type === 'dm.send' || type === 'group.send' || type === 'sq.dm') && p.content?.text) {
        const mode = ctx.longMode ?? 'split';
        const recentLong = a.events.slice(-60).some(e => e.actor === id && String(e.payload.text ?? '').length > limit * 1.5);
        if (mode === 'keep' || (pp.long === true && !recentLong)) {
          skipLength = true;
          if (text.length > HARD_MAX) p = { ...p, content: { ...p.content, text: text.slice(0, HARD_MAX) } };
        } else if (mode === 'split') {
          const pieces = splitMessage(text, limit);
          if (pieces.length > 1) {
            p = { ...p, content: { ...p.content, text: pieces[0]! } };
            (p as typeof pp).__part = 1;
            queue.splice(i + 1, 0, ...pieces.slice(1).map((t, k) => ({ ...p, ref: `${ref}~${k + 2}`, content: { ...p.content, text: t }, __part: k + 2 }) as Proposal));
            skipLength = true;
          }
        }
      }
      const problem = styleProblem(String(p.content?.text ?? p.content?.voice ?? ''), recentTexts(a, ctx.chat, id), kind, skipLength ? HARD_MAX : maxLen(person), person?.online);
      if (problem) {
        done('rejected', { reason: `风格检查：${problem}` });
        return;
      }
      // 话多话少：一次回复里这个人最多发几条
      if ((type === 'dm.send' || type === 'group.send') && !((p as { __part?: number }).__part! > 1)) {
        const n = (perPerson.get(id) ?? 0) + 1;
        if (n > maxPerReply(person)) {
          done('rejected', { reason: `${person?.name ?? id}${person?.online?.talk === 'terse' ? '惜字如金' : '话少'}，这次最多发 ${maxPerReply(person)} 条` });
          return;
        }
        perPerson.set(id, n);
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
        // 正文里刚出场的人（发来消息的陌生人等）可以多建几个；人物主动“生成”的新人仍然克制
        if (newPeople >= (p.origin === 'extracted' ? Math.max(ctx.limits.maxNewPeople, 3) : ctx.limits.maxNewPeople)) return done('rejected', { reason: '超过本轮新人物上限' });
        // 认人：全名、别名、备注、简称（“托比”对“托比·莫兰”）只对得上一个人，就是他，后面的 $ref 都指向他；
        // 几个人都对得上，才等玩家确认
        const who = findPerson(a, name);
        if (who && 'id' in who) {
          refPeople.set(ref, who.id);
          return done('noop', { reason: `就是已有的「${a.people[who.id]!.name}」` });
        }
        if (who) {
          const names = who.ambiguous.map(id => a.people[id]!.name);
          const ev = pushEvent(a, ctx, {
            type: 'person.create',
            origin: p.origin === 'extracted' ? 'extracted' : 'npc_initiative',
            actor: 'system',
            payload: { name, summary: String(p.person?.summary ?? ''), possibleSame: who.ambiguous[0], candidates: who.ambiguous },
            status: 'needs_info',
            reason: `「${name}」可能是${names.map(n => `「${n}」`).join('或')}，需要确认是谁`,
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
        const rich = richFromProposal(p.content, ctx.stickers, sh => resolveShare(a, ctx.chat, sh, ctx.shareCatalog));
        const text = rich?.text ?? '';
        if (!rich || !text) return done('needs_info', { reason: p.missing || '缺少消息内容' });
        if (text.length > MAX_TEXT) return done('rejected', { reason: `消息超过 ${MAX_TEXT} 字` });
        if (messages >= ctx.limits.maxMessages && !((p as { __part?: number }).__part! > 1)) return done('rejected', { reason: '超过本轮消息上限' });

        let personId: string;
        let actor: string;
        let fromStory = false;
        if (p.actor === 'user') {
          if (p.origin !== 'extracted') return done('rejected', { reason: '模型不能替玩家主动发消息' });
          const pid = resolvePerson(p.to);
          if (pid === 'failed') return done('rejected', { reason: '依赖的提议未通过' });
          if (!pid) return done('needs_info', { reason: p.missing || '不清楚发给谁' });
          personId = pid;
          actor = 'user';
          // {{user}} 发的话要有出处：玩家输入里有这句原文，或者这段正文里明确写了这句；都没有才请玩家确认，不能代为编写
          const input = normalizeForQuote(ctx.userInput ?? '');
          const quote = normalizeForQuote(text);
          const inStory = !!quote && normalizeForQuote(ctx.storyText ?? '').includes(quote);
          if (inStory && !(input && input.includes(quote))) fromStory = true;
          if (!inStory && (!input || !input.includes(quote))) {
            ensureDmConv(a, personId).hidden = false; // 消息列表里要看得到“待确认”
            const ev = pushEvent(a, ctx, {
              type: 'dm.send',
              origin: 'extracted',
              actor,
              payload: { to: personId, text },
              status: 'needs_info',
              reason: '玩家输入中没有这段原文，请确认要发送的内容',
            });
            held.set(personId, ev.id);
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

        // 去重：同一个人、同一段对话里，最近说过同样的话（标点、括号、空白不算）就不再记一遍。
        // 发消息的是陌生人时，最近通讯录里有人说过一模一样的较长的话，也当作同一句（多半是正文用另一个名字又写了一遍）
        {
          const t = normText(text);
          if (t) {
            const recent = a.events.filter(e => e.type === 'dm.send' && isEventEffective(a, e, ctx.chat)).slice(-40);
            const same = recent.find(e => {
              if (normText(String(e.payload.text ?? '')) !== t) return false;
              if (actor === 'user') return e.actor === 'user' && e.payload.to === personId;
              // 人物自己在手机上回“嗯”“好”很正常，短句只在从正文提取时去重
              if (e.actor === actor) return p.origin === 'extracted' || t.length >= 6;
              return !a.contacts[personId] && e.actor !== 'user' && t.length >= 6 && recent.indexOf(e) >= recent.length - 20;
            });
            if (same) return done('noop', { eventId: same.id, reason: '同一句已经记过了' });
          }
        }

        const contact = a.contacts[personId];
        // 不是联系人：正文里明确写了 TA 发来消息（或你们已经在陌生人对话里聊上了）就照记，放进“陌生人”；人物不能凭空主动找陌生人
        const stranger = !contact;
        if (stranger && !(p.origin === 'extracted' || strangerThread(a, ctx.chat, personId))) return done('rejected', { reason: '双方还不是联系人' });
        if (contact?.blocked) return done('rejected', { reason: '该人物在本 App 中被拉黑' });
        const q = p as Proposal & { via?: unknown; number?: unknown };
        const sms = q.via === 'sms' || /短信|sms/i.test(String(q.via ?? ''));
        const number = String(q.number ?? '').replace(/[^\d+\-\s()]/g, '').trim().slice(0, 20);

        // 你那句还没进手机：TA 针对它的回复先不显示，等你确认那句以后一起出现；你说“没发过”就一起作废
        const waitFor = actor !== 'user' ? held.get(actor) : undefined;
        if (waitFor) {
          const ev = pushEvent(a, ctx, {
            type: 'dm.send',
            origin: p.origin === 'extracted' ? 'extracted' : 'npc_initiative',
            actor,
            payload: { to: 'user', ...richPayload(rich), ...(sms ? { via: 'sms' } : {}), ...(stranger ? { stranger: true } : {}), waitFor },
            status: 'needs_info',
            reason: '等你确认自己那句以后再显示',
          });
          return done('needs_info', { eventId: ev.id, reason: ev.reason });
        }
        const conv = ensureDmConv(a, personId);
        conv.hidden = false; // 真正的新消息让已删除的会话重新出现
        const ev = pushEvent(a, ctx, {
          type: 'dm.send',
          origin: actor === 'user' ? 'extracted' : p.origin === 'extracted' ? 'extracted' : 'npc_initiative',
          actor,
          payload: {
            ...(actor === 'user' ? { to: personId } : { to: 'user' }),
            ...richPayload(rich),
            ...(dmReply(a, p.replyTo, personId) ? { replyTo: p.replyTo } : {}),
            ...(sms ? { via: 'sms' } : {}),
            ...(fromStory ? { fromStory: true } : {}),
            ...(stranger ? { stranger: true } : {}),
            ...(stranger && number && /\d{3,}/.test(number) ? { number } : {}),
            ...((p as { __slip?: Slip }).__slip ? { slip: (p as { __slip?: Slip }).__slip } : {}),
          },
        });
        if (actor === 'user') conv.readSeq = ev.seq;
        messages += 1;
        return done('committed', { eventId: ev.id });
      }

      case 'msg.react': {
        // 6.6：人物点一个表情。开关开着才收；一批最多 REACTS_PER_BATCH 个
        if (p.origin === 'extracted') return done('rejected', { reason: '表情回应只用于人物在手机上的动作' });
        const pid = resolvePerson(p.actor);
        if (!pid || pid === 'failed' || p.actor === 'user') return done('rejected', { reason: '人物不存在' });
        const chk = npcReactCheck(a, ctx, pid, p.refers, p.emoji, reactsUsed);
        if ('reason' in chk) return done('rejected', { reason: chk.reason });
        reactsUsed += 1;
        const ev = pushEvent(a, ctx, { type: 'msg.react', origin: 'npc_initiative', actor: pid, payload: { target: chk.target, emoji: chk.key } });
        return done('committed', { eventId: ev.id });
      }

      case 'typing.abandon': {
        // 4.6：打了字又没发。开关开着才收；一批最多一次；只能在已是联系人的私聊、或自己在的群里
        if (!ctx.humanSlips) return done('rejected', { reason: '没开“人物会手滑”' });
        if (p.origin === 'extracted') return done('rejected', { reason: '只用于人物在手机上的犹豫' });
        const pid = resolvePerson(p.actor);
        if (!pid || pid === 'failed' || p.actor === 'user') return done('rejected', { reason: '人物不存在' });
        if (slipsUsed >= SLIPS_PER_BATCH || slippedLately(a, pid)) return done('rejected', { reason: '手滑太频繁了，这次不算' });
        const gid = typeof p.group === 'string' && p.group ? p.group : '';
        if (gid) {
          const g = groupStates(a, ctx.chat).get(gid);
          if (!g || !g.userIn || !g.members.includes(pid)) return done('rejected', { reason: '不在这个群里' });
        } else {
          const c = a.contacts[pid];
          if (!c || c.blocked) return done('rejected', { reason: '不是可聊天的联系人' });
          const conv = a.convs[dmConvId(pid)];
          if (!conv || conv.hidden) return done('rejected', { reason: '还没在聊天，没处“正在输入”' });
        }
        slipsUsed += 1;
        const ev = pushEvent(a, ctx, { type: 'typing.abandon', origin: 'npc_initiative', actor: pid, payload: gid ? { group: gid } : { to: 'user' } });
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

      case 'dating.story': {
        const r = applyDatingStory(a, p, ctx);
        return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
      }

      case 'game.result': {
        const r = applyStoryGame(a, p, ctx, resolvePerson);
        return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
      }

      case 'calendar.remove': {
        const r = applyCalendarCancel(a, p, ctx);
        return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
      }

      case 'music.like': {
        // 只能收藏 {{user}} 分享给 TA 的歌（TA 没听过的歌不会凭空出现在歌单里）
        const pid = resolvePerson(p.actor);
        const ref = String((p as { ref?: unknown }).ref ?? (p.content as { ref?: unknown } | undefined)?.ref ?? '').trim();
        if (!pid || pid === 'failed' || !a.people[pid]) return done('rejected', { reason: '人物不存在' });
        const sh = a.events.find(e => e.type === 'dm.send' && e.actor === 'user' && e.payload.to === pid && (e.payload.share as ShareContent | undefined)?.source === 'music' && (e.payload.share as ShareContent).ref === ref);
        if (!sh) return done('rejected', { reason: '{{user}} 没分享过这首歌给 TA' });
        if (likedSongs(a, ctx.chat, pid).some(x => x.ref === ref)) return done('noop', { reason: '已经收藏过了' });
        const ev = pushEvent(a, ctx, { type: 'music.like', origin: 'npc_initiative', actor: pid, payload: { ref, title: (sh.payload.share as ShareContent).title } });
        return done('committed', { eventId: ev.id });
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

      case 'peek': {
        const r = applyPeek(a, p, ctx, resolvePerson);
        return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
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
        if (COUPLE_TYPES.has(type)) {
          const r = applyCouple(a, p, ctx, resolvePerson, coupleBatch);
          return done(r.outcome, { ...(r.eventId ? { eventId: r.eventId } : {}), ...(r.reason ? { reason: r.reason } : {}) });
        }
        if (type === 'their.phone') {
          const r = applyTheirPhone(a, p, ctx, resolvePerson);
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
  };
  for (let i = 0; i < queue.length; i++) handle(queue[i]!, i);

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
  /** 共享实时位置多少分钟（只对位置消息有效，4.8） */
  live?: number;
}

export function sendPayload(text: string, kind: MsgKind, opts: SendOpts = {}): Record<string, unknown> {
  return {
    text,
    ...(kind !== 'text' ? { kind } : {}),
    ...(kind === 'voice' ? { duration: voiceSeconds(text) } : {}),
    ...(kind === 'sticker' && opts.sticker ? { sticker: opts.sticker } : {}),
    ...(kind === 'share' && opts.share ? { share: cleanShare(opts.share) } : {}),
    ...(kind === 'location' && opts.live ? { live: Math.min(480, Math.max(5, Math.round(opts.live))) } : {}),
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
  // 陌生人发来的消息可以直接回（像回一条没存的号码），但不能主动找一个陌生人
  const stranger = !contact && strangerThread(a, ctx.chat, personId);
  if (!contact && !stranger) return { ok: false, reason: '对方还不是联系人' };
  if (contact?.blocked) return { ok: false, reason: '你已在本 App 中拉黑对方' };
  const conv = ensureDmConv(a, personId);
  conv.hidden = false;
  const viaSms = stranger && lastStrangerVia(a, ctx.chat, personId) === 'sms';
  const ev = pushEvent(a, ctx, { type: 'dm.send', origin: 'user', actor: 'user', payload: { to: personId, ...sendPayload(text, kind, { ...opts, ...(dmReply(a, opts.replyTo, personId) ? {} : { replyTo: undefined }) }), ...(stranger ? { stranger: true } : {}), ...(viaSms ? { via: 'sms' } : {}) }, opId });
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
export function userCreatePerson(a: Archive, input: { name: string; summary: string; speechStyle?: string; aliases?: string[]; source?: PersonSource; signature?: string; status?: 'dead' | 'missing'; wall?: Person['wall'] }): Person | string {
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
    ...(input.wall ? { wall: input.wall } : {}),
    anchor: null,
  };
  a.people[person.id] = person;
  return person;
}

/** 本地删除单条消息：只影响显示，不撤销事件，也不影响 MVU。 */
export function userDeleteMessage(a: Archive, eventId: string): boolean {
  const e = a.events.find(x => x.id === eventId);
  if (!e || idSet(a.deletedEvents).has(eventId)) return false;
  // 你自己的朋友圈、评论、广场帖子；正文里写到的别人的也能“只从手机里删”（界面上一直给了这个选项）
  const own = (e.actor === 'user' || e.origin === 'extracted') && (e.type === 'moment.post' || e.type === 'moment.comment' || e.type === 'sq.post');
  if (!own && !['dm.send', 'group.send', 'transfer.send', 'redpacket.send', 'pat', 'mail.send', 'call.log', 'sq.dm'].includes(e.type)) return false;
  a.deletedEvents.push(eventId);
  const kind = e.type === 'mail.send' ? '信' : e.type === 'moment.comment' ? '评论' : e.type === 'moment.post' ? '朋友圈' : e.type === 'sq.post' ? '广场帖子' : e.type === 'call.log' ? '通话记录' : e.type === 'sq.dm' ? '广场私信' : '消息';
  const label = String(e.payload.subject || e.payload.text || e.payload.note || e.payload.summary || '').replace(/\s+/g, ' ').slice(0, 40);
  const now = Date.now();
  a.trash = [...(a.trash ?? []).filter(x => now - x.at < 7 * 86400000), { id: eventId, kind, label, at: now }].slice(-300);
  return true;
}

/** 从回收站恢复：重新显示 */
export function userRestoreDeleted(a: Archive, eventId: string): boolean {
  if (!idSet(a.deletedEvents).has(eventId)) return false;
  a.deletedEvents = a.deletedEvents.filter(x => x !== eventId);
  a.trash = (a.trash ?? []).filter(x => x.id !== eventId);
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
    if (!e || idSet(a.revokedEvents).has(id)) continue;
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
  if (e && (e.type === 'moment.post' || e.type === 'moment.comment') && e.status === 'needs_info' && e.actor === 'user') {
    // 正文里好像写了你发的朋友圈 / 评论：确认后记进手机（可以顺手改成正文里的原话）
    const finalText = (text ?? String(e.payload.text ?? '')).trim();
    if (finalText.length > (e.type === 'moment.post' ? MAX_TEXT : 500)) return { ok: false, reason: '内容太长了' };
    if (!finalText && !e.payload.image) return { ok: false, reason: '内容不能为空' };
    // 改过字的：记住当初正文里提取出的那句，下次再提取到同一句不再问
    const asked = String(e.payload.text ?? '');
    e.payload = { ...e.payload, text: finalText, ...(asked !== finalText ? { asked } : {}) };
    e.status = 'committed';
    delete e.reason;
    return { ok: true, eventId: e.id, duplicate: false };
  }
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
  // 压着等这句的回复，现在一起出现
  for (const x of a.events)
    if (x.status === 'needs_info' && x.payload.waitFor === e.id) {
      x.status = 'committed';
      delete x.reason;
    }
  return { ok: true, eventId: e.id, duplicate: false };
}

export function userDiscardPending(a: Archive, eventId: string): boolean {
  const e = a.events.find(x => x.id === eventId);
  if (!e || e.status !== 'needs_info') return false;
  e.status = 'cancelled';
  // 你没发过那句：针对它的回复也不算
  for (const x of a.events) if (x.status === 'needs_info' && x.payload.waitFor === e.id) x.status = 'cancelled';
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
  patch: { remark?: string; summary?: string; speechStyle?: string; pinned?: boolean; muted?: boolean; name?: string; signature?: string; avatar?: string | null; status?: 'dead' | 'missing' | null; birthday?: string; adult?: boolean },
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
  if (patch.adult !== undefined) {
    if (patch.adult === true) p.adult = true;
    else delete p.adult;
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

/** 群里最近你说的话 @ 到了这个人（最近 6 条群消息里你发的） */
function mentionedLately(a: Archive, chat: ChatView, gid: string, id: string): boolean {
  const p = a.people[id];
  if (!p) return false;
  const msgs = a.events.filter(e => e.type === 'group.send' && e.payload.group === gid && isEventEffective(a, e, chat)).slice(-6);
  return msgs.some(e => e.actor === 'user' && mentions(String(e.payload.text ?? ''), [p.name, ...p.aliases]));
}
