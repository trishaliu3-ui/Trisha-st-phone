/**
 * 回复节奏：你发了私聊以后，对方什么时候回、会不会回，由程序按作息和人设决定，不该回的时候不调用模型。
 * - 在睡觉：消息没看到（不显示“已读”），剧情时间到了 TA 醒来再回。
 * - 在上课 / 上班（日历里 TA 的课表、排班）：忙完再回。
 * - 经常已读不回：看了（显示“已读”）但不回，过一阵可能补一句。
 * - 秒回 / 正常 / 回得慢：只是等的时间不同。
 */
import type { ChatView } from './archive.ts';
import { itemsOn } from './calendar.ts';
import { asleepFor } from './online.ts';
import { groupStates } from './social.ts';
import type { Archive, Person } from './types.ts';

export type ReplyPlan =
  | { kind: 'now'; delayMs: number }
  | { kind: 'later'; at: number; why: 'sleep' | 'busy'; reason: string; note: string }
  | { kind: 'ghost'; note: string; followAt: number | null };

const HM = (t: string | undefined) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** 这一刻 TA 是不是在上课 / 上班（日历里 TA 自己的课表、排班），是的话返回结束时间和名称 */
export function busyNow(a: Archive, chat: ChatView, pid: string, now: number): { until: number; title: string } | null {
  const day = Math.floor(now / 1440) * 1440;
  const mod = now - day;
  for (const it of itemsOn(a, chat, day, { real: false })) {
    if (it.owner !== pid || !['class', 'shift', 'work', 'exam'].includes(it.kind)) continue;
    const s = HM(it.time);
    const e = HM(it.end) ?? (s !== null ? s + 45 : null);
    if (s === null || e === null) continue;
    if (mod >= s && mod < e) return { until: day + e, title: it.title };
  }
  return null;
}

export function replyPlan(a: Archive, chat: ChatView, p: Person, now: number | null, baseDelaySec: number, rnd: () => number = Math.random): ReplyPlan {
  const o = p.online;
  const name = p.name;
  if (now !== null) {
    const sleep = asleepFor(o, ((now % 1440) + 1440) % 1440);
    if (sleep > 0) return { kind: 'later', at: now + sleep + Math.round(rnd() * 40), why: 'sleep', reason: `剧情时间 ${fmt(now)}，${name}在睡觉`, note: `${name}可能睡了` };
    const busy = busyNow(a, chat, p.id, now);
    if (busy) return { kind: 'later', at: busy.until + 2 + Math.round(rnd() * 10), why: 'busy', reason: `${name}在${busy.title}`, note: `${name}在忙（${busy.title}）` };
  }
  if (o?.speed === 'ghost' && rnd() < 0.6) {
    const follow = rnd() < 0.5 && now !== null ? now + 60 + Math.round(rnd() * 180) : null;
    return { kind: 'ghost', note: `${name}看了消息，没回`, followAt: follow };
  }
  const base = Math.max(1, baseDelaySec);
  const sec = o?.speed === 'instant' ? 1.5 + rnd() * 1.5 : o?.speed === 'slow' ? Math.min(45, base * (2.5 + rnd())) : base * (0.8 + rnd() * 0.4);
  return { kind: 'now', delayMs: Math.round(sec * 1000) };
}

function fmt(m: number): string {
  const d = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(d / 60)).padStart(2, '0')}:${String(d % 60).padStart(2, '0')}`;
}

/** 群里的人是不是都在睡觉（有作息的成员都睡了，且没有不睡觉的成员）；是的话返回最早醒来的剧情时间 */
export function groupAsleep(a: Archive, chat: ChatView, gid: string, now: number | null): number | null {
  if (now === null) return null;
  const g = groupStates(a, chat).get(gid);
  if (!g) return null;
  const mod = ((now % 1440) + 1440) % 1440;
  const members = g.members.filter(m => m !== 'user' && a.people[m] && !a.people[m]!.status);
  if (!members.length) return null;
  let wake = Infinity;
  for (const m of members) {
    const left = asleepFor(a.people[m]!.online, mod);
    if (!left) return null;
    wake = Math.min(wake, now + left);
  }
  return wake;
}

export type GroupPace =
  | { kind: 'now'; delayMs: number; away: { id: string; why: 'sleep' | 'busy' }[] }
  | { kind: 'later'; at: number; why: 'sleep' | 'busy'; reason: string; note: string };

/**
 * 群里的回复节奏（4.3）：
 * - 有作息的成员都在睡觉 → 等第一个人醒（和原来一样）；
 * - 醒着的人都在上课 / 上班 → 等第一个人忙完；
 * - 有人能回：热闹的群回得快、冷清的群慢一点，能回的人只剩一个时也慢一点。
 * heat 来自 group-life 的 groupHeat（不知道时当“平常”）。
 */
export function groupPace(a: Archive, chat: ChatView, gid: string, now: number | null, baseDelaySec: number, heat: 'hot' | 'normal' | 'cold' = 'normal', rnd: () => number = Math.random): GroupPace {
  const base = Math.max(1, baseDelaySec);
  const g = groupStates(a, chat).get(gid);
  const members = g ? g.members.filter(m => m !== 'user' && a.people[m] && !a.people[m]!.status) : [];
  const away: { id: string; why: 'sleep' | 'busy' }[] = [];
  let free = members.length;
  if (now !== null && members.length) {
    const mod = ((now % 1440) + 1440) % 1440;
    let wake = Infinity;
    let done = Infinity;
    let busyTitle = '';
    for (const m of members) {
      const left = asleepFor(a.people[m]!.online, mod);
      if (left) {
        away.push({ id: m, why: 'sleep' });
        wake = Math.min(wake, now + left);
        continue;
      }
      const b = busyNow(a, chat, m, now);
      if (b) {
        away.push({ id: m, why: 'busy' });
        if (b.until < done) {
          done = b.until;
          busyTitle = b.title;
        }
      }
    }
    free = members.length - away.length;
    if (!free) {
      if (done === Infinity || wake <= done) return { kind: 'later', at: wake + 5, why: 'sleep', reason: '群里的人都在睡觉', note: '群里的人好像都睡了' };
      return { kind: 'later', at: done + 2 + Math.round(rnd() * 8), why: 'busy', reason: `群里醒着的人都在忙（${busyTitle}）`, note: '群里的人好像都在忙' };
    }
  }
  const k = heat === 'hot' ? 0.6 : heat === 'cold' ? 1.5 : 1;
  const lone = free === 1 && members.length > 1 ? 1.3 : 1;
  const sec = Math.min(45, base * k * lone * (0.8 + rnd() * 0.4));
  return { kind: 'now', delayMs: Math.round(sec * 1000), away };
}

/** 写给模型的一句：这会儿谁在睡觉、谁在忙（这一批不说话） */
export function awayLine(away: readonly { id: string; why: 'sleep' | 'busy' }[], nameOf: (id: string) => string): string {
  if (!away.length) return '';
  const s = away.filter(x => x.why === 'sleep').map(x => nameOf(x.id));
  const b = away.filter(x => x.why === 'busy').map(x => nameOf(x.id));
  return `这会儿${[s.length ? `在睡觉：${s.join('、')}` : '', b.length ? `在忙：${b.join('、')}` : ''].filter(Boolean).join('；')}（这一批由其他醒着的人说话）`;
}

/**
 * 聊天顶上的一行状态：TA 现在在干嘛（按作息、日历里的课表排班、最近有没有说话）。
 * 不知道剧情时间、或者没什么可说的时候返回空。
 */
export function personStatus(a: Archive, chat: ChatView, pid: string, now: number | null, lastFromThem: number | null): string {
  const p = a.people[pid];
  if (!p || now === null) return '';
  if (p.status) return p.status === 'dead' ? '' : '联系不上';
  const mod = ((now % 1440) + 1440) % 1440;
  const sleep = asleepFor(p.online, mod);
  if (sleep > 0) return `在睡觉 · ${fmt(now + sleep)} 醒`;
  const busy = busyNow(a, chat, pid, now);
  if (busy) return `在${busy.title} · ${fmt(busy.until)} 结束`;
  if (lastFromThem !== null && now - lastFromThem <= 10) return '在线';
  return '';
}
