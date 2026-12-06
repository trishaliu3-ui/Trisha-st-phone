/**
 * 天气：按“地点 + 剧情日期”生成，同一天打开多少次都一样；正文里写了天气就以正文为准。
 * 气温按北半球温带的月平均值估算，只求合理，不求真实。
 */
import { dayIndex, parts } from './clock.ts';

export type Cond = '晴' | '多云' | '阴' | '小雨' | '中雨' | '雷阵雨' | '雪' | '雾';

export interface DayWeather {
  day: number;
  cond: Cond | string;
  hi: number;
  lo: number;
  /** 来自正文 / MVU */
  fromStory: boolean;
}

const AVG = [4, 6, 11, 17, 22, 26, 29, 29, 25, 19, 13, 7];
const RAIN = [0.15, 0.2, 0.3, 0.35, 0.35, 0.45, 0.4, 0.35, 0.3, 0.2, 0.15, 0.15];

function rng(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function weatherOn(place: string, minutes: number, story?: string): DayWeather {
  const p = parts(minutes);
  const r = rng(`${place}|${p.y}-${p.m}-${p.d}`);
  const avg = AVG[p.m - 1]!;
  const hi = Math.round(avg + 3 + (r() - 0.5) * 6);
  const lo = Math.round(hi - 6 - r() * 4);
  const x = r();
  const rain = RAIN[p.m - 1]!;
  let cond: Cond = x < rain * 0.6 ? '小雨' : x < rain * 0.85 ? (p.m >= 6 && p.m <= 8 ? '雷阵雨' : '中雨') : x < rain ? '阴' : x < rain + 0.25 ? '多云' : x < rain + 0.3 && (p.m <= 2 || p.m >= 11) ? '雾' : '晴';
  if ((cond === '小雨' || cond === '中雨') && hi <= 3) cond = '雪';
  return { day: dayIndex(minutes), cond: story || cond, hi, lo, fromStory: !!story };
}

export function forecast(place: string, minutes: number, days: number, storyToday?: string): DayWeather[] {
  const start = dayIndex(minutes) * 1440;
  return Array.from({ length: days }, (_, i) => weatherOn(place, start + i * 1440, i === 0 ? storyToday : undefined));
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
