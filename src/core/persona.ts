/**
 * 人设随剧情变化：每次变化记成一条 person.evolve 事件（和消息一样跟着剧情分支走）。
 * 显示和提示词里用的人设 = 人物的初始设定 + 最近一条生效的变化。
 * 重新生成、回退剧情后，对应的变化自动失效；玩家也可以单独撤销某次变化。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import type { Proposal } from './protocol.ts';
import type { Archive, PhoneEvent } from './types.ts';

export const MAX_PERSONA = 300;
export const MAX_STYLE = 120;

export interface Persona {
  summary: string;
  speechStyle: string;
}

export interface PersonaChange {
  eventId: string;
  seq: number;
  origin: PhoneEvent['origin'];
  basis: string;
  before: Persona;
  after: Persona;
  /** 依附的楼层（手动修改为空） */
  anchored: boolean;
}

function evolveEvents(a: Archive, chat: ChatView, personId?: string): PhoneEvent[] {
  return a.events.filter(e => e.type === 'person.evolve' && (!personId || e.payload.person === personId) && isEventEffective(a, e, chat));
}

/** 当前分支下人物的人设 */
export function personaOf(a: Archive, chat: ChatView, personId: string): Persona {
  const p = a.people[personId];
  let cur: Persona = { summary: p?.summary ?? '', speechStyle: p?.speechStyle ?? '' };
  for (const e of evolveEvents(a, chat, personId)) {
    cur = {
      summary: typeof e.payload.summary === 'string' ? e.payload.summary : cur.summary,
      speechStyle: typeof e.payload.speechStyle === 'string' ? e.payload.speechStyle : cur.speechStyle,
    };
  }
  return cur;
}

/** 把生效的人设变化叠加到人物上（返回新对象，不改原存档） */
export function applyPersonas(a: Archive, chat: ChatView): Archive {
  const evs = evolveEvents(a, chat);
  if (!evs.length) return a;
  const people = { ...a.people };
  for (const id of new Set(evs.map(e => String(e.payload.person)))) {
    const p = people[id];
    if (!p) continue;
    const cur = personaOf(a, chat, id);
    people[id] = { ...p, summary: cur.summary, ...(cur.speechStyle ? { speechStyle: cur.speechStyle } : {}) };
  }
  return { ...a, people };
}

/** 人设变化记录（新 → 旧） */
export function personaHistory(a: Archive, chat: ChatView, personId: string): PersonaChange[] {
  return evolveEvents(a, chat, personId)
    .map(e => {
      const before = (e.payload.before as Persona | undefined) ?? { summary: '', speechStyle: '' };
      return {
        eventId: e.id,
        seq: e.seq,
        origin: e.origin,
        basis: String(e.payload.basis ?? ''),
        before,
        after: { summary: typeof e.payload.summary === 'string' ? e.payload.summary : before.summary, speechStyle: typeof e.payload.speechStyle === 'string' ? e.payload.speechStyle : before.speechStyle },
        anchored: !!e.source.anchor,
      };
    })
    .reverse();
}

/** 玩家在资料卡里手动改人设：不挂楼层（剧情回退不会撤掉），之后的自动变化接着它继续 */
export function userEditPersona(a: Archive, ctx: ApplyContext, opId: string, personId: string, next: Partial<Persona>): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  if (!a.people[personId]) return { ok: false, reason: '人物不存在' };
  const before = personaOf(a, ctx.chat, personId);
  const summary = next.summary === undefined ? before.summary : next.summary.trim().slice(0, MAX_PERSONA);
  const speechStyle = next.speechStyle === undefined ? before.speechStyle : next.speechStyle.trim().slice(0, MAX_STYLE);
  if (summary === before.summary && speechStyle === before.speechStyle) return { ok: false, reason: '没有变化' };
  const e = pushEvent(a, { ...ctx, source: { ...ctx.source, anchor: null } }, { type: 'person.evolve', origin: 'user', actor: 'user', payload: { person: personId, summary, speechStyle, before, basis: '手动修改' }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

/** 模型提议的人设变化：要有依据，内容要真的不同，每批每人最多一次 */
export function applyEvolve(a: Archive, p: Proposal, ctx: ApplyContext, resolvePerson: (k: string | undefined) => string | undefined | 'failed', done: Set<string>): { outcome: Outcome; eventId?: string; reason?: string } {
  const pid = resolvePerson(p.actor ?? p.to);
  if (!pid || pid === 'failed') return { outcome: 'rejected', reason: '人物不存在' };
  if (done.has(pid)) return { outcome: 'rejected', reason: '同一批里已经更新过这个人' };
  if (done.size >= 2) return { outcome: 'rejected', reason: '超过本轮人设变化上限' };
  const basis = String(p.basis ?? '').trim();
  if (!basis) return { outcome: 'rejected', reason: '人设变化需要写明剧情依据' };
  const before = personaOf(a, ctx.chat, pid);
  const s = p.person?.summary;
  const st = p.person?.speechStyle;
  const summary = typeof s === 'string' && s.trim() ? s.trim().slice(0, MAX_PERSONA) : before.summary;
  const speechStyle = typeof st === 'string' && st.trim() ? st.trim().slice(0, MAX_STYLE) : before.speechStyle;
  if (summary === before.summary && speechStyle === before.speechStyle) return { outcome: 'noop', reason: '人设没有变化' };
  done.add(pid);
  const e = pushEvent(a, ctx, { type: 'person.evolve', origin: p.origin === 'extracted' ? 'extracted' : 'npc_initiative', actor: pid, payload: { person: pid, summary, speechStyle, before, basis: basis.slice(0, 120) } });
  return { outcome: 'committed', eventId: e.id };
}
