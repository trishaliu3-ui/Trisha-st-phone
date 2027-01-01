/**
 * 只玩手机（任务 6.5）：不写酒馆正文、只玩小手机时，剧情时间靠手机推进，人物照样按作息主动找你。
 * 这里只放纯逻辑：让时间过去的选项、跳到几点、谁会主动找你、给模型的那句理由。设计见 docs/只玩手机设计.md。
 */
import type { ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult } from './apply.ts';
import { parts, storyNow, timeStr } from './clock.ts';
import { asleepFor } from './online.ts';
import { busyNow } from './rhythm.ts';
import { lastContact } from './style.ts';
import type { Archive } from './types.ts';

export type PlayMode = 'story' | 'phone';

/** 设置里存的值 → 模式（没设过、写坏了都算联动正文） */
export function playModeOf(v: unknown): PlayMode {
  return v === 'phone' ? 'phone' : 'story';
}

/** 只玩手机时没有正文可等：“跟正文一起”按自动回复处理 */
export function effectiveReplyMode<M extends 'auto' | 'manual' | 'story'>(mode: M, play: PlayMode): M | 'auto' {
  return play === 'phone' && mode === 'story' ? 'auto' : mode;
}

export type SkipKind = 'm15' | 'h1' | 'h3' | 'evening' | 'morning';

const DAY = 1440;
const mod = (m: number) => ((m % DAY) + DAY) % DAY;

/** 让时间过去：跳到几点（分钟数）。“到晚上”已经过了 19:30 时返回 null */
export function skipTarget(now: number, kind: SkipKind): number | null {
  const day = now - mod(now);
  switch (kind) {
    case 'm15':
      return now + 15;
    case 'h1':
      return now + 60;
    case 'h3':
      return now + 180;
    case 'evening':
      return mod(now) < 19 * 60 + 30 ? day + 20 * 60 : null;
    case 'morning':
      return mod(now) < 5 * 60 ? day + 8 * 60 : day + DAY + 8 * 60;
  }
}

export interface SkipOption {
  kind: SkipKind;
  label: string;
  /** 跳到几点 */
  to: number;
  /** 按钮下面的小字：跳过去是几点 */
  sub: string;
}

const LABEL: Record<SkipKind, string> = { m15: '15 分钟', h1: '1 小时', h3: '3 小时', evening: '到晚上', morning: '到明早' };

/** 控制中心那一排按钮（现在能跳的） */
export function skipOptions(now: number): SkipOption[] {
  const out: SkipOption[] = [];
  for (const kind of Object.keys(LABEL) as SkipKind[]) {
    const to = skipTarget(now, kind);
    if (to === null) continue;
    const next = Math.floor(to / DAY) > Math.floor(now / DAY);
    out.push({ kind, label: LABEL[kind], to, sub: `${next ? '明天 ' : ''}${timeStr(parts(to))}` });
  }
  return out;
}

/** 过去了多久，写给人看、也写给模型看：“15 分钟”“3 小时 20 分钟”“一天多” */
export function spanText(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m} 分钟`;
  if (m < DAY) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} 小时 ${r} 分钟` : `${h} 小时`;
  }
  const d = Math.floor(m / DAY);
  if (d === 1) return m % DAY < 120 ? '一天' : '一天多';
  return `${d} 天`;
}

const WEIGHT: Record<string, number> = { often: 3, sometimes: 2, rarely: 1, never: 0 };

export interface ReachPick {
  personId: string;
  /** 离上次和你说话过去多久（没说过为 null） */
  since: number | null;
}

export interface ReachOpts {
  /** 勿扰开着：谁都不主动 */
  dnd?: boolean;
  /** 已经排着“晚点回你”的人（TA 到点自己会回） */
  waiting?: readonly string[];
  rnd?: () => number;
}

/** 过去多久最多挑几个人来找你 */
export function reachCap(span: number): number {
  if (span <= 0) return 0;
  return span < 60 ? 1 : span < 360 ? 2 : 3;
}

/**
 * 时间从 from 跳到 to 以后，谁会主动找你（程序挑，不调用模型）。
 * 只看联系人：没拉黑、人物还在、跳到的那一刻醒着不忙、没排着晚点回；按“会不会主动找你”和过去多久算机会。
 */
export function reachOut(a: Archive, chat: ChatView, from: number, to: number, opts: ReachOpts = {}): ReachPick[] {
  const span = to - from;
  const cap = reachCap(span);
  if (!cap || opts.dnd) return [];
  const rnd = opts.rnd ?? Math.random;
  const waiting = new Set(opts.waiting ?? []);
  const cand: { pick: ReachPick; w: number }[] = [];
  for (const c of Object.values(a.contacts)) {
    const p = a.people[c.personId];
    if (!p || c.blocked || p.status || waiting.has(p.id)) continue;
    const w = p.online?.initiative ? (WEIGHT[p.online.initiative] ?? 1.5) : 1.5;
    if (w <= 0) continue;
    if (asleepFor(p.online, mod(to)) > 0 || busyNow(a, chat, p.id, to)) continue;
    const last = lastContact(a, chat, p.id);
    const since = last === null ? null : Math.max(0, to - last);
    let chance = Math.min(0.9, (w / 3) * Math.min(1, span / 120));
    if (last !== null && from - last < 30) chance /= 2;
    else if (since === null || since > DAY) chance = Math.min(0.9, chance * 1.2);
    if (rnd() < chance) cand.push({ pick: { personId: p.id, since }, w });
  }
  return cand.sort((x, y) => y.w - x.w).slice(0, cap).map(x => x.pick);
}

/** 挑中的人：给模型的那句理由（接在已有的“程序安排的回复”任务前面） */
export function reachNudge(name: string, now: number, since: number | null, span: number): string {
  const t = timeStr(parts(now));
  const gap = since === null ? `TA 还没在手机上和 {{user}} 说过话` : `离 {{user}} 上次和 TA 在手机上说话过去了 ${spanText(since)}`;
  return `${spanText(span)}过去了，现在是 ${t}，${gap}。${name}这会儿有空，想起了 {{user}}，可能会主动找 {{user}}：说说刚才在做什么、分享一件小事、问一句近况，或者只是很短的一句；也可以想了想还是没发。`;
}

/** 让时间过去：记一条手动的时间（不挂楼层），多记从几点跳过来的 */
export function skipClock(a: Archive, ctx: ApplyContext, opId: string, to: number): OpResult & { from?: number } {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const now = storyNow(a, ctx.chat);
  if (!(to > now.minutes)) return { ok: false, reason: '时间只能往后走' };
  const e = pushEvent(a, { ...ctx, source: { ...ctx.source, anchor: null } }, { type: 'clock.set', origin: 'user', actor: 'user', payload: { minutes: to, source: 'user', skip: now.minutes }, opId });
  return { ok: true, eventId: e.id, duplicate: false, from: now.minutes };
}
