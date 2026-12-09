/**
 * 天气：按“所在城市 + 剧情日期”生成，同一天打开多少次都一样；正文里写了天气就以正文为准（气温也跟着调）。
 * 气温和下雨概率按城市的气候类型估算（见 climate.ts），只求合理，不求真实。
 */
import { dayIndex, parts, storyNow, type StoryTime } from './clock.ts';
import type { ChatView } from './archive.ts';
import type { Archive } from './types.ts';
import { ZONES, zoneOf, type Zone } from './climate.ts';

export type Cond = '晴' | '多云' | '阴' | '小雨' | '中雨' | '雷阵雨' | '雪' | '雾';

export interface DayWeather {
  day: number;
  cond: Cond | string;
  hi: number;
  lo: number;
  /** 来自正文 / MVU */
  fromStory: boolean;
  /** 一天里的变化：几点以后变成什么（“下午转阴”“午后雷阵雨”） */
  turn?: { hour: number; cond: Cond };
}

/** 某个钟点的天气 */
export function condAt(d: DayWeather, hour: number): string {
  return d.turn && hour >= d.turn.hour ? d.turn.cond : String(d.cond);
}

/** 写成一句：“小雨转阴”“晴，午后雷阵雨” */
export function condText(d: DayWeather): string {
  if (!d.turn) return String(d.cond);
  return d.turn.cond === '雷阵雨' ? `${d.cond}，午后雷阵雨` : `${d.cond}转${d.turn.cond}`;
}

/** 一天里的气温曲线：下午两点最热 */
export function tempAt(lo: number, hi: number, hour: number): number {
  const x = Math.cos(((hour - 14) / 24) * 2 * Math.PI);
  return Math.round(lo + ((hi - lo) * (x + 1)) / 2);
}

function rng(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** 正文写的天气 → 把气温拉回合理范围（“暴雪，最高 15°”这种不会出现） */
export function fitTemps(cond: string, hi: number, lo: number): { hi: number; lo: number } {
  if (/雪/.test(cond)) {
    hi = Math.min(hi, 2);
    lo = Math.min(lo, hi - 5);
  } else if (/暴雨|大雨|雷/.test(cond)) hi -= 3;
  else if (/雨/.test(cond)) hi -= 2;
  if (/酷暑|高温|炎热|烈日|闷热/.test(cond)) hi = Math.max(hi, 33);
  if (/降温|寒潮|冷|冻/.test(cond)) {
    hi -= 5;
    lo -= 5;
  }
  if (lo > hi - 3) lo = hi - 3;
  return { hi: Math.round(hi), lo: Math.round(lo) };
}

const WET = /雨|雪|雷/;

/**
 * 某一天的天气。
 * @param city 所在城市（同一个城市一天里只有一种天气，换个房间不会变）
 * @param story 正文写的天气（只用于今天）
 * @param prevStory 前一天正文写的天气：下过雨，第二天多半还阴着
 */
export function weatherOn(city: string, minutes: number, story?: string, zone: Zone = 'temperate', prevStory?: string): DayWeather {
  const p = parts(minutes);
  const r = rng(`${city}|${p.y}-${p.m}-${p.d}`);
  const z = ZONES[zone];
  const avg = z.avg[p.m - 1]!;
  let hi = Math.round(avg + 4 + (r() - 0.5) * 6);
  let lo = Math.round(hi - 7 - r() * 3);
  const x = r();
  const rain = z.rain[p.m - 1]!;
  const summer = zone === 'southern' ? p.m <= 2 || p.m === 12 : p.m >= 6 && p.m <= 8;
  const winter = zone === 'southern' ? p.m >= 6 && p.m <= 8 : p.m <= 2 || p.m >= 11;
  let cond: Cond = x < rain * 0.6 ? '小雨' : x < rain * 0.85 ? (summer || zone === 'tropical' ? '雷阵雨' : '中雨') : x < rain ? '阴' : x < rain + 0.25 ? '多云' : x < rain + 0.3 && winter && zone !== 'desert' ? '雾' : '晴';
  if (prevStory && WET.test(prevStory) && !story) {
    // 昨天下雨 / 下雪：今天多半阴着或者接着下，也凉一点
    const y = r();
    cond = /雪/.test(prevStory) ? (y < 0.4 ? '雪' : y < 0.8 ? '阴' : '多云') : y < 0.35 ? '小雨' : y < 0.75 ? '阴' : '多云';
    hi -= 2;
    lo -= 1;
  }
  if ((cond === '小雨' || cond === '中雨') && hi <= 3) cond = '雪';
  if (story) ({ hi, lo } = fitTemps(story, hi, lo));
  else if (cond === '雪') ({ hi, lo } = fitTemps(cond, hi, lo));
  // 一天里的变化（正文写了天气就不自己加）
  let turn: DayWeather['turn'];
  if (!story) {
    const y = r();
    const hour = 12 + Math.floor(r() * 7);
    if ((cond === '小雨' || cond === '中雨') && y < 0.4) turn = { hour, cond: '阴' };
    else if (cond === '阴' && y < 0.25) turn = { hour, cond: '多云' };
    else if ((cond === '晴' || cond === '多云') && (summer || zone === 'tropical') && y < 0.3) turn = { hour: 14 + Math.floor(r() * 4), cond: '雷阵雨' };
    else if (cond === '晴' && y < 0.12) turn = { hour, cond: '多云' };
    else if (cond === '雾' && y < 0.7) turn = { hour: 10 + Math.floor(r() * 2), cond: '多云' };
  }
  return { day: dayIndex(minutes), cond: story || cond, hi, lo, fromStory: !!story, ...(turn ? { turn } : {}) };
}

export function forecast(city: string, minutes: number, days: number, storyToday?: string, zone: Zone = 'temperate'): DayWeather[] {
  const start = dayIndex(minutes) * 1440;
  return Array.from({ length: days }, (_, i) => weatherOn(city, start + i * 1440, i === 0 ? storyToday : undefined, zone, i === 1 ? storyToday : undefined));
}

/** 天气文字 → 图标名 */
export function weatherGlyph(cond: string): 'sun' | 'cloud' | 'rain' | 'snow' | 'storm' | 'fog' {
  if (/雪/.test(cond)) return 'snow';
  if (/雷/.test(cond)) return 'storm';
  if (/雨/.test(cond)) return 'rain';
  if (/雾|霾/.test(cond)) return 'fog';
  if (/云|阴/.test(cond)) return 'cloud';
  return 'sun';
}

/** 此刻所在城市的天气（今天起 days 天） */
export function weatherHere(a: Archive, chat: ChatView, days = 1, t: StoryTime = storyNow(a, chat)): { t: StoryTime; city?: string; zone: Zone; guessed: boolean; why?: string; days: DayWeather[] } {
  const { zone, guessed, why } = zoneOf(t.city, a.climate);
  const start = dayIndex(t.minutes) * 1440;
  const list = Array.from({ length: days }, (_, i) => weatherOn(t.city ?? '', start + i * 1440, i === 0 ? t.weather : undefined, zone, i === 0 ? t.prevWeather : i === 1 ? t.weather : undefined));
  return { t, ...(t.city ? { city: t.city } : {}), zone, guessed, ...(why ? { why } : {}), days: list };
}

/**
 * 给模型看的天气：今天（正文写了就用正文的）、此刻、明天。还不知道剧情时间时返回空。
 * @param city 不给就用 {{user}} 所在的城市
 */
export function weatherLine(a: Archive, chat: ChatView, t: StoryTime = storyNow(a, chat), city?: string): string {
  if (t.source === 'real') return '';
  const c = city ?? t.city;
  const tt = city ? { ...t, weather: undefined, prevWeather: undefined } : t;
  const w = weatherHere(a, chat, 2, tt.city === c ? tt : { ...tt, city: c, weather: undefined, prevWeather: undefined } as StoryTime);
  const [today, tomorrow] = w.days;
  if (!today || !tomorrow) return '';
  const hour = parts(t.minutes).hh;
  return `${c ? `${c}，` : ''}今天${condText(today)} ${today.lo}~${today.hi}°（此刻${condAt(today, hour)} ${tempAt(today.lo, today.hi, hour)}°），明天${condText(tomorrow)} ${tomorrow.lo}~${tomorrow.hi}°`;
}
