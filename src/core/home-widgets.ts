/**
 * 4b.5 主屏幕小组件里新加的两块：最近的消息、倒数日（纪念日、生日）。
 * 只做挑选和文字，界面在 src/ui/home.ts。
 */
import { calendarItems } from './calendar.ts';
import { dayIndex, parts, toMinutes } from './clock.ts';
import { countedUnread } from './group-extra.ts';
import type { ChatView } from './archive.ts';
import type { Archive } from './types.ts';
import type { ConvSummary } from './views.ts';

// ---------- 最近的消息 ----------

export interface RecentChat {
  key: string;
  group: boolean;
  title: string;
  text: string;
  /** 要显示的未读数（免打扰的群不算，除非有人 @ 我） */
  unread: number;
  atMe: boolean;
}

/** 按最后一条消息的先后挑最近的几个会话（不管置顶），没说过话的不放 */
export function recentChats(list: readonly ConvSummary[], n = 3): RecentChat[] {
  return list
    .filter(c => c.last && c.last.text)
    .sort((x, y) => (y.last?.seq ?? 0) - (x.last?.seq ?? 0))
    .slice(0, Math.max(0, n))
    .map(c => ({
      key: c.key,
      group: !!c.group,
      title: c.title,
      text: `${c.last!.mine && !c.group ? '我：' : ''}${c.last!.text}`.replace(/\s+/g, ' ').trim(),
      unread: countedUnread(c.unread, !!c.muted, !!c.atMe),
      atMe: !!c.atMe,
    }));
}

// ---------- 倒数日 ----------

export interface Countdown {
  id: string;
  title: string;
  kind: 'anniversary' | 'birthday';
  /** 还有几天（0 = 今天） */
  inDays: number;
  /** 下一次是哪天 YYYY-MM-DD */
  next: string;
  /** 纪念日写了年份、而且那天已经过去：从那天到今天是第几天（那天算第 1 天） */
  since?: number;
  /** 那一次是第几周年（写了年份才有） */
  years?: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 每年一次的日子下一次在哪天。date 可以是 MM-DD 或 YYYY-MM-DD（只看月日）。
 * 2 月 29 日在平年算 2 月 28 日。日期写错了给 null。
 */
export function nextYearly(date: string, today: number): { inDays: number; next: string } | null {
  const md = /^(?:\d{4}-)?(\d{2})-(\d{2})$/.exec(date.trim());
  if (!md) return null;
  const [m, d] = [Number(md[1]), Number(md[2])];
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = dayIndex(today);
  const y0 = parts(today).y;
  for (let y = y0; y <= y0 + 1; y++) {
    let at = toMinutes(`${y}-${pad(m)}-${pad(d)}`);
    if (at === null && m === 2 && d === 29) at = toMinutes(`${y}-02-28`);
    if (at === null) return null;
    const di = dayIndex(at) - t;
    if (di >= 0) {
      const p = parts(at);
      return { inDays: di, next: `${p.y}-${pad(p.m)}-${pad(p.d)}` };
    }
  }
  return null;
}

/** 一个纪念日的完整信息：下一次、第几周年、从那天起第几天 */
export function countdownOf(id: string, title: string, kind: Countdown['kind'], date: string, today: number): Countdown | null {
  const n = nextYearly(date, today);
  if (!n) return null;
  const out: Countdown = { id, title, kind, ...n };
  if (/^\d{4}-/.test(date)) {
    const start = toMinutes(date);
    if (start !== null) {
      const passed = dayIndex(today) - dayIndex(start);
      if (passed >= 0) out.since = passed + 1;
      const years = Number(n.next.slice(0, 4)) - Number(date.slice(0, 4));
      if (years > 0) out.years = years;
      // 那天还没到：只是一次性的将来的日子，按倒数算
      if (passed < 0) return { id, title, kind, inDays: -passed, next: date };
    }
  }
  return out;
}

/** 按天数先后排，同一天纪念日在前，再按标题 */
export function sortCountdowns(list: Countdown[]): Countdown[] {
  return [...list].sort((x, y) => x.inDays - y.inDays || (x.kind === y.kind ? 0 : x.kind === 'anniversary' ? -1 : 1) || x.title.localeCompare(y.title));
}

/**
 * 主屏幕上的倒数日：日历里的纪念日、通讯录里的人和我的生日。
 * 只看一年以内的；节日已经在“接下来”里，这里不放。
 */
export function countdowns(a: Archive, chat: ChatView, today: number, max = 3): Countdown[] {
  const out: Countdown[] = [];
  for (const it of calendarItems(a, chat)) {
    if (it.kind !== 'anniversary') continue;
    const c = countdownOf(it.id, it.title, 'anniversary', it.start ?? it.date, today);
    if (c) out.push(c);
  }
  for (const p of Object.values(a.people)) {
    const ct = a.contacts[p.id];
    if (!p.birthday || p.status || !ct || ct.blocked) continue;
    const c = countdownOf(`bd:${p.id}`, `${ct.remark || p.name}的生日`, 'birthday', p.birthday, today);
    if (c) out.push(c);
  }
  if (a.me?.birthday) {
    const c = countdownOf('bd:user', '我的生日', 'birthday', a.me.birthday, today);
    if (c) out.push(c);
  }
  return sortCountdowns(out.filter(c => c.inDays <= 366)).slice(0, Math.max(0, max));
}

/** 大字：今天 / 明天 / N 天 */
export function countdownBig(c: Countdown): string {
  return c.inDays === 0 ? '就是今天' : c.inDays === 1 ? '明天' : `${c.inDays} 天`;
}

/** 小字：第几周年、第几天 */
export function countdownSub(c: Countdown): string {
  const bits: string[] = [];
  if (c.years && c.kind === 'anniversary') bits.push(`${c.inDays === 0 ? '' : '将满 '}${c.years} 周年`);
  if (c.since && c.kind === 'anniversary') bits.push(`今天是第 ${c.since} 天`);
  if (!bits.length) bits.push(`${Number(c.next.slice(5, 7))}月${Number(c.next.slice(8))}日`);
  return bits.join(' · ');
}

/** 读屏用的一句话 */
export function countdownSay(c: Countdown): string {
  return `${c.title}，${c.inDays === 0 ? '就是今天' : `还有 ${c.inDays} 天`}${c.years && c.kind === 'anniversary' ? `，${c.years} 周年` : ''}`;
}
