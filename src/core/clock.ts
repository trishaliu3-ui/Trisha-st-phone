/**
 * 剧情时间：手机上的日期、时间、地点和天气都跟着剧情走，而不是现实时钟。
 *
 * - 每次知道了“现在是什么时候”（MVU 变量、正文判断、玩家手动设置），记一条 clock.set 事件，
 *   和其他事件一样挂在楼层上：重新生成、回退剧情后自动回到当时的时间。
 * - 两段正文之间，手机上每条消息让时间往前走一点（玩家 1 分钟，人物 1–3 分钟），下一段正文再校准。
 * - 时间统一用“分钟数”计算（UTC 毫秒 / 60000，不带时区），显示时再换成年月日时分。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import type { Proposal } from './protocol.ts';
import { cityOf } from './climate.ts';
import type { Archive, PhoneEvent } from './types.ts';

export interface StoryTime {
  /** 分钟数（UTC 计算，不代表真实时区） */
  minutes: number;
  /** 架空世界的日期写法，例如“天启三年三月初七”；有它时界面优先显示它 */
  label?: string;
  place?: string;
  /** 所在城市（天气只认城市；具体在哪儿写在 place） */
  city?: string;
  weather?: string;
  /** 昨天正文写的天气（下过雨，今天多半还阴着） */
  prevWeather?: string;
  /** 时间从哪里来：mvu / story（正文判断）/ user（手动）/ real（还没有剧情时间，用现实时间） */
  source: 'mvu' | 'story' | 'user' | 'real';
}

export const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

const DATE_RE = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

export function toMinutes(date: string, time = '00:00'): number | null {
  const d = DATE_RE.exec(date.trim());
  const t = TIME_RE.exec(time.trim());
  if (!d || !t) return null;
  const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const [hh, mm] = [Number(t[1]), Number(t[2])];
  if (m < 1 || m > 12 || day < 1 || day > 31 || hh > 23 || mm > 59) return null;
  const ms = Date.UTC(y, m - 1, day, hh, mm);
  const check = new Date(ms);
  if (check.getUTCDate() !== day) return null; // 2 月 30 日之类
  return Math.round(ms / 60000);
}

export interface Parts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  /** 0 = 星期日 */
  wd: number;
}

export function parts(minutes: number): Parts {
  const dt = new Date(minutes * 60000);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), hh: dt.getUTCHours(), mm: dt.getUTCMinutes(), wd: dt.getUTCDay() };
}

const pad = (n: number) => String(n).padStart(2, '0');
export const dateStr = (p: Parts) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;
export const timeStr = (p: Parts) => `${pad(p.hh)}:${pad(p.mm)}`;
export const dayIndex = (minutes: number) => Math.floor(minutes / 1440);

/** 现实时间（本地时区）换成同样写法的分钟数 */
export function realMinutes(now = new Date()): number {
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes()) / 60000);
}

/** 聊天里的时间分隔：今天只显示时分，昨天、本周、更早依次加前缀 */
export function chatTimeLabel(t: number, now: number): string {
  const p = parts(t);
  const diff = dayIndex(now) - dayIndex(t);
  const hm = timeStr(p);
  if (diff === 0) return hm;
  if (diff === 1) return `昨天 ${hm}`;
  if (diff > 1 && diff < 7) return `${WEEKDAYS[p.wd]} ${hm}`;
  const n = parts(now);
  return p.y === n.y ? `${p.m}月${p.d}日 ${hm}` : `${p.y}年${p.m}月${p.d}日 ${hm}`;
}

// ---------- 时间线 ----------

/** 会让手机时间往前走的事件 */
const TICKS = new Set(['dm.send', 'group.send', 'transfer.send', 'transfer.accept', 'transfer.return', 'redpacket.send', 'redpacket.grab', 'pat', 'moment.post', 'moment.comment', 'contact.request', 'contact.respond']);

function hash(s: string): number {
  let n = 0;
  for (const ch of s) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return n;
}

export interface Timeline {
  /** 事件 ID → 发生时间（分钟） */
  at: Map<string, number>;
  now: StoryTime;
}

/**
 * 按事件顺序推出每条事件的时间和“现在”。
 * 还没有任何剧情时间时，事件用它被创建时的现实时间。
 */
const tlCache = new WeakMap<Archive, { key: string; tl: Timeline }>();
const chatSigCache = new WeakMap<ChatView, { n: number; s: string }>();
function chatSig(chat: ChatView): string {
  const c = chatSigCache.get(chat);
  if (c && c.n === chat.messages.length) return c.s;
  const s = chat.messages.map(m => `${m.mid}:${m.swipe ?? ''}`).join(',');
  chatSigCache.set(chat, { n: chat.messages.length, s });
  return s;
}

/**
 * 时间线：同一份存档、同一个聊天状态，结果一样，算过就直接用（很多地方都要用，聊天长了很耗时）。
 * 存档有任何新事件、撤销、楼层切换都会重新算。
 */
export function timeline(a: Archive, chat: ChatView, real = realMinutes()): Timeline {
  const key = `${a.rev}|${a.seq}|${a.events.length}|${a.revokedEvents.length}|${a.deletedEvents.length}|${real}|${chatSig(chat)}`;
  const hit = tlCache.get(a);
  if (hit && hit.key === key) return hit.tl;
  const tl = timelineRaw(a, chat, real);
  tlCache.set(a, { key, tl });
  return tl;
}

function timelineRaw(a: Archive, chat: ChatView, real: number): Timeline {
  const at = new Map<string, number>();
  let cur: number | null = null;
  let meta: Omit<StoryTime, 'minutes'> = { source: 'real' };
  /** 正文写的天气只管写的那一天 */
  let wx: { text: string; day: number } | null = null;
  /** 还没有剧情时间时发生的事（先用现实时间），第一次知道剧情时间后挪到它前面 */
  const before: [string, number][] = [];
  for (const e of a.events) {
    if (!isEventEffective(a, e, chat)) continue;
    if (e.type === 'clock.set') {
      const m = Number(e.payload.minutes);
      if (!Number.isFinite(m)) continue;
      if (cur === null && before.length) {
        // 先聊了几句、后来才设了剧情时间：这几句算在剧情时间之前，保留它们之间的间隔
        const last = before.at(-1)![1];
        for (const [id, t] of before) at.set(id, Math.min(m, m - 1 - (last - t)));
        before.length = 0;
      }
      cur = m;
      meta = {
        source: (e.payload.source as StoryTime['source']) ?? 'story',
        ...(e.payload.label ? { label: String(e.payload.label) } : {}),
        // 换了城市又没说在哪儿：之前的具体位置不算了
        ...(e.payload.place ? { place: String(e.payload.place) } : meta.place && !(e.payload.city && e.payload.city !== meta.city) ? { place: meta.place } : {}),
        // 城市：写了就用；没写从地点里认；都没有就沿用之前的（从宿舍走到食堂，城市不变）
        ...((() => {
          const c = e.payload.city ? String(e.payload.city) : (cityOf(e.payload.place ? String(e.payload.place) : '') ?? meta.city);
          return c ? { city: c } : {};
        })()),
      };
      if (e.payload.weather) wx = { text: String(e.payload.weather), day: dayIndex(m) };
      at.set(e.id, cur);
      continue;
    }
    if (cur === null) {
      const t = realMinutes(new Date(e.createdAt));
      at.set(e.id, t);
      before.push([e.id, t]);
      continue;
    }
    if (TICKS.has(e.type) && !e.payload.auto) cur += e.actor === 'user' ? 1 : 1 + (hash(e.id) % 3);
    // 打电话也要花时间：按通话时长往前走
    else if (e.type === 'call.log' && !e.payload.summary) cur += Math.max(1, Math.round((Number(e.payload.secs) || 0) / 60));
    at.set(e.id, cur);
  }
  if (cur === null) return { at, now: { minutes: real, source: 'real' } };
  const today = dayIndex(cur);
  const w = wx as { text: string; day: number } | null;
  return { at, now: { minutes: cur, ...meta, ...(w && w.day === today ? { weather: w.text } : {}), ...(w && w.day === today - 1 ? { prevWeather: w.text } : {}) } };
}

export function storyNow(a: Archive, chat: ChatView): StoryTime {
  return timeline(a, chat).now;
}

// ---------- 解析时间文字（MVU 变量、正文、手动输入） ----------

const CN: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

/** “十二”“二十三”“三” → 数字 */
function cnNum(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  if (!s || [...s].some(c => !(c in CN))) return null;
  if (s.length === 1) return CN[s]!;
  if (s[0] === '十') return 10 + (CN[s[1]!] ?? 0);
  if (s[1] === '十') return CN[s[0]!]! * 10 + (s[2] ? CN[s[2]]! : 0);
  return null;
}

/**
 * 从一段文字里认出日期和时间。认不出来的部分沿用 prev。
 * 支持：2026-03-07 / 2026年3月7日 / 3月7日 / 21:30 / 晚上九点半 / 下午3点15分 等。
 * 只有时间、没有日期，并且时间早于之前的时间时，算作第二天。
 */
export function parseStoryTime(raw: string, prev: number | null): number | null {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const base = prev !== null ? parts(prev) : null;
  let y: number | undefined;
  let mo: number | undefined;
  let d: number | undefined;
  let hh: number | undefined;
  let mm = 0;
  let m: RegExpExecArray | null;
  if ((m = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/.exec(s))) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /(\d{1,2}|[一二三四五六七八九十]{1,3})月(\d{1,2}|[一二三四五六七八九十]{1,3})[日号]/.exec(s))) {
    mo = cnNum(m[1]!) ?? undefined;
    d = cnNum(m[2]!) ?? undefined;
  }
  if ((m = /(\d{1,2}):(\d{2})/.exec(s))) [hh, mm] = [Number(m[1]), Number(m[2])];
  else if ((m = /(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})[点時时](半|(\d{1,2}|[零〇一二三四五六七八九十]{1,3})分?)?/.exec(s))) {
    hh = cnNum(m[1]!) ?? undefined;
    if (m[2] === '半') mm = 30;
    else if (m[3]) mm = cnNum(m[3]) ?? 0;
  }
  if (hh !== undefined) {
    const pm = /下午|傍晚|晚上|夜里|夜晚|今晚|晚间/.test(s);
    const late = /深夜|半夜|凌晨/.test(s);
    if (pm && hh < 12) hh += 12;
    if (late && hh === 12) hh = 0;
    if (/中午/.test(s) && hh < 6) hh += 12;
    if (/\b(PM|P\.M\.)\b/i.test(s) && hh < 12) hh += 12;
    else if (/\b(AM|A\.M\.)\b/i.test(s) && hh === 12) hh = 0;
  }
  const hasDate = mo !== undefined && d !== undefined;
  if (!hasDate && hh === undefined) return null;
  const year = y ?? base?.y ?? new Date().getFullYear();
  const month = mo ?? base?.m ?? new Date().getMonth() + 1;
  const day = d ?? base?.d ?? new Date().getDate();
  const hour = hh ?? (hasDate ? (base?.hh ?? 8) : 8);
  const minute = hh === undefined ? (base?.mm ?? 0) : mm;
  let out = toMinutes(`${year}-${month}-${day}`, `${hour}:${pad(minute)}`);
  if (out === null) return null;
  if (!hasDate && prev !== null && out < prev) out += 1440; // 只说了时间且比刚才早：已经是第二天
  return out;
}

// ---------- 写入 ----------

export interface ClockInput {
  minutes: number;
  label?: string;
  place?: string;
  city?: string;
  weather?: string;
  source: 'mvu' | 'story' | 'user';
}

function clockPayload(c: ClockInput): Record<string, unknown> {
  return {
    minutes: c.minutes,
    source: c.source,
    ...(c.label?.trim() ? { label: c.label.trim().slice(0, 40) } : {}),
    ...(c.place?.trim() ? { place: c.place.trim().slice(0, 30) } : {}),
    ...(c.city?.trim() ? { city: c.city.trim().slice(0, 20) } : {}),
    ...(c.weather?.trim() ? { weather: c.weather.trim().slice(0, 20) } : {}),
  };
}

/** 和当前时间几乎一样（2 分钟内、地点天气没变）就不重复记录 */
function same(a: Archive, chat: ChatView, c: ClockInput): boolean {
  const now = storyNow(a, chat);
  if (now.source === 'real') return false;
  return Math.abs(now.minutes - c.minutes) <= 2 && (!c.place || c.place === now.place) && (!c.city || c.city === now.city) && (!c.weather || c.weather === now.weather) && (!c.label || c.label === now.label);
}

/** 程序写入（MVU 变量读到的时间）：挂在本条回复上 */
export function setClock(a: Archive, ctx: ApplyContext, c: ClockInput): PhoneEvent | null {
  if (same(a, ctx.chat, c)) return null;
  return pushEvent(a, ctx, { type: 'clock.set', origin: 'system', actor: 'system', payload: clockPayload(c) });
}

/** 玩家手动设置：不挂楼层，回退剧情也保留；之后的正文时间会接着覆盖它 */
export function userSetClock(a: Archive, ctx: ApplyContext, opId: string, c: Omit<ClockInput, 'source'>): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const e = pushEvent(a, { ...ctx, source: { ...ctx.source, anchor: null } }, { type: 'clock.set', origin: 'user', actor: 'user', payload: clockPayload({ ...c, source: 'user' }), opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

/** 模型提议的时间（从正文判断）：date / time 可以只给一部分 */
export function applyClock(a: Archive, p: Proposal & { date?: string; time?: string; label?: string; place?: string; city?: string; weather?: string }, ctx: ApplyContext, done: { clock: boolean }): { outcome: Outcome; eventId?: string; reason?: string } {
  if (done.clock) return { outcome: 'rejected', reason: '一批里只能设置一次时间' };
  const prev = storyNow(a, ctx.chat);
  const prevMin = prev.source === 'real' ? null : prev.minutes;
  const text = [p.date ?? '', p.time ?? ''].join(' ').trim();
  let minutes: number | null = prevMin;
  if (text) {
    const pd = p.date && DATE_RE.test(p.date) ? p.date : null;
    minutes = pd ? toMinutes(pd, p.time && TIME_RE.test(p.time) ? p.time : prevMin !== null ? timeStr(parts(prevMin)) : '08:00') : parseStoryTime(text, prevMin);
  }
  if (minutes === null) return { outcome: 'rejected', reason: '看不懂这个时间' };
  done.clock = true;
  const e = setClock(a, ctx, { minutes, source: 'story', ...(p.label ? { label: p.label } : {}), ...(p.place ? { place: p.place } : {}), ...(p.city ? { city: p.city } : {}), ...(p.weather ? { weather: p.weather } : {}) });
  return e ? { outcome: 'committed', eventId: e.id } : { outcome: 'noop', reason: '时间没有变化' };
}

// ---------- 已读 ----------

/** 私聊里玩家最后一条消息是否已被对方看到：对方在那之后有任何动作（回复、转账、拍一拍、已读） */
export function dmReadState(a: Archive, chat: ChatView, personId: string): { lastMine?: string; read: boolean } {
  let lastMine: PhoneEvent | undefined;
  let read = false;
  for (const e of a.events) {
    if (!isEventEffective(a, e, chat) || e.payload.group) continue;
    if (e.actor === 'user' && e.payload.to === personId && ['dm.send', 'transfer.send', 'redpacket.send'].includes(e.type)) {
      lastMine = e;
      read = false;
    } else if (lastMine && e.actor === personId && ['dm.send', 'dm.read', 'transfer.send', 'transfer.accept', 'transfer.return', 'redpacket.send', 'redpacket.grab', 'pat'].includes(e.type)) {
      read = true;
    }
  }
  return { ...(lastMine ? { lastMine: lastMine.id } : {}), read };
}

/** 离现在多久：给模型看的相对时间（“3 天前”“上个月”），让它分清新事和旧事 */
export function agoText(t: number, now: number): string {
  const d = now - t;
  if (d < 0) return '';
  if (d < 60) return '刚刚';
  if (d < 24 * 60) return `${Math.round(d / 60)} 小时前`;
  const days = Math.floor(d / 1440);
  if (days < 7) return `${days} 天前`;
  if (days < 30) return `${Math.round(days / 7)} 周前`;
  if (days < 365) return `${Math.round(days / 30)} 个月前`;
  return `${Math.round(days / 365)} 年前`;
}
