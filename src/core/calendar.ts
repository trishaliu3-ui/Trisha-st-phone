/**
 * 日历：现实节日（含农历，离线计算）、世界书节日、人物生日、约定和纪念日。
 * 约定和纪念日记成 calendar.add / calendar.remove 事件，跟着剧情分支走。
 */
import { isEventEffective, newId, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import { dayIndex, parts, toMinutes } from './clock.ts';
import { normText } from './who.ts';
import type { Proposal } from './protocol.ts';
import type { Archive } from './types.ts';

export type CalKind = 'plan' | 'anniversary' | 'festival' | 'birthday' | 'reminder' | 'activity' | 'date' | 'exam' | 'work' | 'class' | 'shift';
export type CalRepeat = 'none' | 'weekly' | 'monthly' | 'yearly';
/** 玩家可以选的类型 */
export const USER_KINDS: [CalKind, string][] = [['activity', '活动'], ['date', '约会'], ['plan', '安排'], ['exam', '考试'], ['work', '工作'], ['reminder', '提醒'], ['anniversary', '纪念日'], ['class', '课程'], ['shift', '班次']];
/** 课表 / 排班：每周固定的时间段 */
export const SCHEDULE_KINDS: CalKind[] = ['class', 'shift'];

export interface CalItem {
  id: string;
  title: string;
  /** YYYY-MM-DD；每年重复的为 MM-DD */
  date: string;
  /** 纪念日当初那天 YYYY-MM-DD（每年重复的 date 只留月日，年份记在这里，用来算第几天、几周年） */
  start?: string;
  time?: string;
  /** 结束时间 HH:mm */
  end?: string;
  place?: string;
  note?: string;
  kind: CalKind;
  yearly: boolean;
  /** 重复：每周 / 每月 / 每年（yearly 为旧字段，等同每年） */
  repeat: CalRepeat;
  /** 课表 / 排班是谁的：user 或人物 ID */
  owner?: string;
  people?: string[];
  /** 来源：玩家添加 / 正文里约好的 / 节日 / 生日 */
  from: 'user' | 'story' | 'real' | 'world' | 'person';
}

// ---------- 农历（用浏览器内置的中国历法，离线） ----------

const LUNAR_DAYS = ['', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十', '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十', '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'];
let fmt: Intl.DateTimeFormat | null | undefined;

export interface Lunar {
  month: string;
  day: string;
  monthNum: number;
  dayNum: number;
  leap: boolean;
  yearName: string;
}

export function lunarOf(minutes: number): Lunar | null {
  if (fmt === undefined) {
    try {
      fmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      fmt = null;
    }
  }
  if (!fmt) return null;
  try {
    const ps = fmt.formatToParts(new Date(minutes * 60000));
    const month = ps.find(p => p.type === 'month')?.value ?? '';
    const dayNum = Number(ps.find(p => p.type === 'day')?.value ?? 0);
    const names = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
    const leap = month.startsWith('闰');
    const core = month.replace('闰', '').replace('月', '');
    const idx = names.indexOf(core.replace('十一', '冬').replace('十二', '腊'));
    const monthNum = idx >= 0 ? idx + 1 : core === '十一' ? 11 : core === '十二' ? 12 : 0;
    return { month, day: LUNAR_DAYS[dayNum] ?? String(dayNum), monthNum, dayNum, leap, yearName: ps.find(p => (p.type as string) === 'yearName')?.value ?? '' };
  } catch {
    return null;
  }
}

// ---------- 现实节日 ----------

const SOLAR: Record<string, string> = {
  '01-01': '元旦',
  '02-14': '情人节',
  '03-08': '妇女节',
  '03-12': '植树节',
  '04-01': '愚人节',
  '05-01': '劳动节',
  '05-04': '青年节',
  '06-01': '儿童节',
  '09-10': '教师节',
  '10-01': '国庆节',
  '10-31': '万圣夜',
  '11-11': '双十一',
  '12-24': '平安夜',
  '12-25': '圣诞节',
};
const LUNAR_FEST: Record<string, string> = { '1-1': '春节', '1-15': '元宵节', '2-2': '龙抬头', '5-5': '端午节', '7-7': '七夕', '7-15': '中元节', '8-15': '中秋节', '9-9': '重阳节', '12-8': '腊八节', '12-23': '小年' };

/** 第 n 个星期 wd（0=周日）是几号 */
function nthWeekday(y: number, m: number, wd: number, n: number): number {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return 1 + ((wd - first + 7) % 7) + (n - 1) * 7;
}

/** 清明（近似公式，1900–2099 误差不超过一天） */
function qingming(y: number): number {
  const yy = y % 100;
  const c = y >= 2000 ? 4.81 : 5.59;
  return Math.floor(yy * 0.2422 + c) - Math.floor((yy - 1) / 4) + (y >= 2000 && yy === 0 ? 1 : 0);
}

export function realFestivals(minutes: number): string[] {
  const p = parts(minutes);
  const key = `${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  const out: string[] = [];
  if (SOLAR[key]) out.push(SOLAR[key]!);
  if (p.m === 5 && p.d === nthWeekday(p.y, 5, 0, 2)) out.push('母亲节');
  if (p.m === 6 && p.d === nthWeekday(p.y, 6, 0, 3)) out.push('父亲节');
  if (p.m === 4 && p.d === qingming(p.y)) out.push('清明节');
  const l = lunarOf(minutes);
  if (l && !l.leap) {
    const f = LUNAR_FEST[`${l.monthNum}-${l.dayNum}`];
    if (f) out.push(f);
    const next = lunarOf(minutes + 1440);
    if (next && next.monthNum === 1 && next.dayNum === 1 && !next.leap) out.push('除夕');
  }
  return out;
}

// ---------- 日历条目 ----------

export function calendarItems(a: Archive, chat: ChatView): CalItem[] {
  const items = new Map<string, CalItem>();
  for (const e of a.events) {
    if ((e.type !== 'calendar.add' && e.type !== 'calendar.remove') || !isEventEffective(a, e, chat)) continue;
    const id = String(e.payload.item);
    if (e.type === 'calendar.remove') {
      items.delete(id);
      continue;
    }
    items.set(id, {
      id,
      title: String(e.payload.title ?? ''),
      date: String(e.payload.date ?? ''),
      ...(typeof e.payload.start === 'string' && DATE_FULL.test(e.payload.start) ? { start: e.payload.start } : {}),
      ...(e.payload.time ? { time: String(e.payload.time) } : {}),
      ...(e.payload.end ? { end: String(e.payload.end) } : {}),
      ...(e.payload.place ? { place: String(e.payload.place) } : {}),
      ...(e.payload.note ? { note: String(e.payload.note) } : {}),
      kind: (e.payload.kind as CalKind) ?? 'plan',
      yearly: !!e.payload.yearly || e.payload.repeat === 'yearly',
      repeat: (['weekly', 'monthly', 'yearly'].includes(String(e.payload.repeat)) ? e.payload.repeat : e.payload.yearly ? 'yearly' : 'none') as CalRepeat,
      ...(e.payload.owner ? { owner: String(e.payload.owner) } : {}),
      ...(Array.isArray(e.payload.people) ? { people: (e.payload.people as string[]).filter(x => a.people[x]) } : {}),
      from: e.origin === 'user' ? (e.payload.kind === 'festival' ? 'world' : 'user') : 'story',
    });
  }
  return [...items.values()];
}

/** 某一天的全部条目（节日、生日、约定） */
export function itemsOn(a: Archive, chat: ChatView, minutes: number, opts: { real: boolean }): CalItem[] {
  const p = parts(minutes);
  const md = `${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  const full = `${p.y}-${md}`;
  const out: CalItem[] = [];
  if (opts.real) for (const f of realFestivals(minutes)) out.push({ id: `real:${f}`, title: f, date: full, kind: 'festival', yearly: true, repeat: 'yearly', from: 'real' });
  for (const person of Object.values(a.people)) {
    if (person.birthday === md && !person.status) out.push({ id: `bd:${person.id}`, title: `${a.contacts[person.id]?.remark || person.name}的生日`, date: md, kind: 'birthday', yearly: true, repeat: 'yearly', people: [person.id], from: 'person' });
  }
  if (a.me?.birthday === md) out.push({ id: 'bd:user', title: '我的生日', date: md, kind: 'birthday', yearly: true, repeat: 'yearly', from: 'person' });
  for (const it of calendarItems(a, chat)) {
    const d = it.date.length === 5 ? it.date : it.date.slice(5);
    if (it.repeat === 'yearly' || it.yearly) {
      if (d === md) out.push(it);
      continue;
    }
    if (it.repeat === 'weekly' || it.repeat === 'monthly') {
      const start = toMinutes(it.date);
      if (start === null || dayIndex(minutes) < dayIndex(start)) continue;
      const sp = parts(start);
      if (it.repeat === 'weekly' ? sp.wd === p.wd : sp.d === p.d) out.push(it);
      continue;
    }
    if (it.date === full) out.push(it);
  }
  return out;
}

/** 从今天起 days 天内的条目 */
export function upcoming(a: Archive, chat: ChatView, now: number, days: number, opts: { real: boolean }): { minutes: number; inDays: number; item: CalItem }[] {
  const out: { minutes: number; inDays: number; item: CalItem }[] = [];
  const start = dayIndex(now) * 1440;
  for (let i = 0; i <= days; i++) for (const item of itemsOn(a, chat, start + i * 1440, opts)) out.push({ minutes: start + i * 1440, inDays: i, item });
  return out;
}

const DATE_FULL = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MD = /^\d{2}-\d{2}$/;

export interface CalInput {
  /** 修改已有日程时给出原 ID */
  item?: string;
  title?: string;
  date?: string;
  time?: string;
  end?: string;
  place?: string;
  note?: string;
  kind?: string;
  yearly?: boolean;
  repeat?: string;
  people?: string[];
  owner?: string;
}

const HM = /^\d{1,2}:\d{2}$/;

function cleanItem(input: CalInput): Record<string, unknown> | string {
  const title = String(input.title ?? '').trim().slice(0, 40);
  if (!title) return '请填写标题';
  const date = String(input.date ?? '').trim();
  const yearly = !!input.yearly || input.repeat === 'yearly' || DATE_MD.test(date);
  const repeat = yearly ? 'yearly' : input.repeat === 'weekly' || input.repeat === 'monthly' ? input.repeat : 'none';
  if (repeat !== 'none' && repeat !== 'yearly' && !DATE_FULL.test(date)) return '重复的日程需要完整的开始日期';
  if (!(DATE_FULL.test(date) && toMinutes(date) !== null) && !(yearly && (DATE_MD.test(date) || DATE_FULL.test(date)))) return '日期格式应为 YYYY-MM-DD';
  const kind = ['plan', 'anniversary', 'festival', 'reminder', 'activity', 'date', 'exam', 'work', 'class', 'shift'].includes(String(input.kind)) ? String(input.kind) : 'plan';
  if ((kind === 'class' || kind === 'shift') && (!input.time || !input.end)) return '课程和班次要填开始和结束时间';
  const time = input.time && HM.test(input.time) ? input.time : '';
  const end = time && input.end && HM.test(input.end) ? input.end : '';
  return {
    item: input.item || newId('cal'),
    title,
    date: yearly && DATE_FULL.test(date) ? date.slice(5) : date,
    ...(kind === 'anniversary' && yearly && DATE_FULL.test(date) ? { start: date } : {}),
    ...(time ? { time } : {}),
    ...(end ? { end } : {}),
    ...(input.place?.trim() ? { place: input.place.trim().slice(0, 40) } : {}),
    ...(repeat === 'weekly' || repeat === 'monthly' ? { repeat } : {}),
    ...(input.note?.trim() ? { note: input.note.trim().slice(0, 120) } : {}),
    kind,
    ...(yearly ? { yearly: true } : {}),
    ...(input.people?.length ? { people: input.people.slice(0, 8) } : {}),
    ...(input.owner ? { owner: String(input.owner).slice(0, 40) } : {}),
  };
}

/** 玩家添加日程：不挂楼层（剧情回退不删除） */
export function userAddCalendar(a: Archive, ctx: ApplyContext, opId: string, input: CalInput): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  if (input.item && !calendarItems(a, ctx.chat).some(i => i.id === input.item)) return { ok: false, reason: '日程不存在' };
  const payload = cleanItem(input);
  if (typeof payload === 'string') return { ok: false, reason: payload };
  const e = pushEvent(a, { ...ctx, source: { ...ctx.source, anchor: null } }, { type: 'calendar.add', origin: 'user', actor: 'user', payload, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

export function userRemoveCalendar(a: Archive, ctx: ApplyContext, opId: string, itemId: string): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  if (!calendarItems(a, ctx.chat).some(i => i.id === itemId)) return { ok: false, reason: '日程不存在' };
  const e = pushEvent(a, { ...ctx, source: { ...ctx.source, anchor: null } }, { type: 'calendar.remove', origin: 'user', actor: 'user', payload: { item: itemId }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

/** 两个标题算不算同一件事：标点空白不算，一个包含另一个也算（“看电影”和“和林澈看电影”） */
function sameTitle(x: string, y: string): boolean {
  const a = normText(x);
  const b = normText(y);
  if (!a || !b) return false;
  return a === b || (Math.min(a.length, b.length) >= 2 && (a.includes(b) || b.includes(a)));
}

/**
 * 正文里约好的事是不是已经在日历上（或者你删过）：
 * 同一天、标题说的是同一件事；或者同一天同一时间、有同一个人参与。
 * 你在日历里删掉的、正文后来又提起，不再加回来（删过就是不想要）。
 */
export function sameCalendarItem(a: Archive, chat: ChatView, item: { title: string; date: string; time?: string; people?: string[] }): CalItem | 'removed' | null {
  const hit = (i: { title: string; date: string; time?: string; people?: string[] }) =>
    i.date === item.date && (sameTitle(i.title, item.title) || (!!item.time && i.time === item.time && !!item.people?.length && !!i.people?.some(x => item.people!.includes(x))));
  const found = calendarItems(a, chat).find(hit);
  if (found) return found;
  const removed = new Set(a.events.filter(e => e.type === 'calendar.remove' && e.origin === 'user' && isEventEffective(a, e, chat)).map(e => String(e.payload.item)));
  if (!removed.size) return null;
  const gone = a.events.some(e => e.type === 'calendar.add' && removed.has(String(e.payload.item)) && isEventEffective(a, e, chat) && hit({ title: String(e.payload.title ?? ''), date: String(e.payload.date ?? ''), ...(e.payload.time ? { time: String(e.payload.time) } : {}), ...(Array.isArray(e.payload.people) ? { people: e.payload.people as string[] } : {}) }));
  return gone ? 'removed' : null;
}

/**
 * 正文里约好的事（“周六一起看比赛”）：模型换算成具体日期后提议。
 * 带 item（日历里已有的那条的 ID）时是改时间、改地点：只改正文里记下的约定，你自己记的日程不动。
 */
export function applyCalendar(a: Archive, p: Proposal, ctx: ApplyContext, resolvePerson: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  const people = (p.members ?? []).map(resolvePerson).filter((x): x is string => !!x && x !== 'failed');
  const itemId = String((p as { item?: unknown }).item ?? '').trim();
  const origin = p.origin === 'extracted' ? 'extracted' : 'npc_initiative';
  if (itemId) {
    const old = calendarItems(a, ctx.chat).find(i => i.id === itemId);
    if (!old) return { outcome: 'rejected', reason: '日历里没有这一条' };
    if (old.from !== 'story') return { outcome: 'rejected', reason: '这是{{user}}自己记的日程，只有{{user}}能改' };
    const payload = cleanItem({
      item: old.id,
      title: p.title ?? old.title,
      date: p.date ?? old.date,
      ...((p.time ?? old.time) ? { time: p.time ?? old.time } : {}),
      ...((p.place ?? old.place) ? { place: p.place ?? old.place } : {}),
      ...((p.note ?? old.note) ? { note: p.note ?? old.note } : {}),
      kind: old.kind,
      ...(old.repeat !== 'none' ? { repeat: old.repeat } : {}),
      people: people.length ? people : (old.people ?? []),
    });
    if (typeof payload === 'string') return { outcome: 'rejected', reason: payload };
    if (payload.title === old.title && payload.date === old.date && (payload.time ?? '') === (old.time ?? '') && (payload.place ?? '') === (old.place ?? '') && (payload.note ?? '') === (old.note ?? '')) return { outcome: 'noop', reason: '没有变化' };
    const e = pushEvent(a, ctx, { type: 'calendar.add', origin, actor: 'system', payload: { ...payload, changed: true } });
    return { outcome: 'committed', eventId: e.id };
  }
  const payload = cleanItem({ title: p.title ?? p.name ?? '', date: p.date ?? '', ...(p.time ? { time: p.time } : {}), ...(p.place ? { place: p.place } : {}), ...(p.note ? { note: p.note } : {}), kind: 'plan', people });
  if (typeof payload === 'string') return { outcome: 'rejected', reason: payload };
  const dup = sameCalendarItem(a, ctx.chat, { title: String(payload.title), date: String(payload.date), ...(payload.time ? { time: String(payload.time) } : {}), people });
  if (dup === 'removed') return { outcome: 'noop', reason: '{{user}}从日历里删过这一条' };
  if (dup) return { outcome: 'noop', reason: '已经记在日历上了' };
  const e = pushEvent(a, ctx, { type: 'calendar.add', origin, actor: 'system', payload });
  return { outcome: 'committed', eventId: e.id };
}

/** 正文里约好的事取消了：只取消正文里记下的约定，你自己记的日程不动 */
export function applyCalendarCancel(a: Archive, p: Proposal, ctx: ApplyContext): { outcome: Outcome; eventId?: string; reason?: string } {
  if (p.origin !== 'extracted') return { outcome: 'rejected', reason: '只有正文里写明取消了，才从日历上划掉' };
  const itemId = String((p as { item?: unknown }).item ?? '').trim();
  const old = calendarItems(a, ctx.chat).find(i => i.id === itemId);
  if (!old) return { outcome: 'noop', reason: '日历里没有这一条' };
  if (old.from !== 'story') return { outcome: 'rejected', reason: '这是{{user}}自己记的日程，只有{{user}}能删' };
  const e = pushEvent(a, ctx, { type: 'calendar.remove', origin: 'extracted', actor: 'system', payload: { item: old.id } });
  return { outcome: 'committed', eventId: e.id };
}

const hm = (t: string) => {
  const [a, b] = t.split(':').map(Number);
  return (a ?? 0) * 60 + (b ?? 0);
};

/** 某人某一天的课表 / 排班（按开始时间排序） */
export function scheduleOn(a: Archive, chat: ChatView, owner: string, minutes: number): CalItem[] {
  return itemsOn(a, chat, minutes, { real: false })
    .filter(i => SCHEDULE_KINDS.includes(i.kind) && (i.owner ?? 'user') === owner && i.time && i.end)
    .sort((x, y) => hm(x.time!) - hm(y.time!));
}

/** 这个人此刻在不在上课 / 上班；顺便给出今天接下来的安排 */
export function busyNow(a: Archive, chat: ChatView, owner: string, now: number): { now?: CalItem; next?: CalItem } {
  const day = Math.floor(now / 1440) * 1440;
  const t = now - day;
  const list = scheduleOn(a, chat, owner, now);
  return {
    ...(list.find(i => hm(i.time!) <= t && t < hm(i.end!)) ? { now: list.find(i => hm(i.time!) <= t && t < hm(i.end!))! } : {}),
    ...(list.find(i => hm(i.time!) > t) ? { next: list.find(i => hm(i.time!) > t)! } : {}),
  };
}

/** 给模型看的一句话：TA 现在在干什么 */
export function busyLine(a: Archive, chat: ChatView, owner: string, now: number): string {
  const b = busyNow(a, chat, owner, now);
  const label = (i: CalItem) => `${i.kind === 'shift' ? '上班' : '上课'}「${i.title}」${i.place ? `@${i.place}` : ''}`;
  if (b.now) return `此刻在${label(b.now)}，到 ${b.now.end} 结束`;
  if (b.next) return `今天接下来 ${b.next.time} ${label(b.next)}`;
  return '';
}

/** 刚过去的约定（不重复的、有参与人物的，过去 3 天里到时间的）：给模型，让人物记得“说好的事” */
export function overduePlans(a: Archive, chat: ChatView, now: number): { item: CalItem; minutes: number }[] {
  const out: { item: CalItem; minutes: number }[] = [];
  for (const it of calendarItems(a, chat)) {
    if (it.repeat !== 'none' || it.yearly || !it.people?.length || !['plan', 'date', 'activity', 'reminder'].includes(it.kind)) continue;
    const m = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(it.date);
    if (!m) continue;
    const [hh, mm] = (it.time ?? '19:00').split(':').map(Number);
    const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hh ?? 19, mm ?? 0) / 60000;
    if (t < now && now - t < 3 * 1440) out.push({ item: it, minutes: t });
  }
  return out;
}

/** 给别的模块用：整理一条日程（心动里约的见面记进日历时用） */
export const cleanCalItem = cleanItem;
