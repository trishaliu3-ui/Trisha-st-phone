/**
 * 5.1 MVU（楼层变量 stat_data）里读剧情时间、地点、天气、城市（纯逻辑，从 host/st.ts 搬来，行为不变）。
 * host 负责拿到变量树（酒馆助手 getVariables 或楼层 variables），这里只管在树里找。
 */

/** MVU 的值常是 [值, 说明]；取出可读的文字 */
export function mvuPlain(v: unknown): string | null {
  if (Array.isArray(v)) return mvuPlain(v[0]);
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  return null;
}

/** 按路径读（例如 世界.当前时间）；路径中间遇到数组时进第一项 */
export function mvuByPath(data: any, path: string): string | null {
  let cur = data;
  for (const k of path.split('.').map(x => x.trim()).filter(Boolean)) {
    if (cur === null || typeof cur !== 'object') return null;
    cur = Array.isArray(cur) && !(k in cur) ? cur[0]?.[k] : cur[k];
  }
  return mvuPlain(cur);
}

/** 在变量树里按键名找第一个文字值（广度优先，越浅越优先） */
export function mvuFindKey(data: any, re: RegExp, avoid?: RegExp): string | null {
  const queue: any[] = [data];
  let guard = 0;
  while (queue.length && guard++ < 2000) {
    const cur = queue.shift();
    if (!cur || typeof cur !== 'object') continue;
    for (const [k, v] of Object.entries(cur)) {
      if (re.test(k) && !(avoid && avoid.test(k))) {
        const p = mvuPlain(v);
        if (p) return p;
      }
    }
    for (const v of Object.values(cur)) if (v && typeof v === 'object' && !Array.isArray(v)) queue.push(v);
  }
  return null;
}

export interface MvuPaths {
  time?: string;
  place?: string;
  weather?: string;
}

export interface MvuClock {
  text: string;
  place?: string;
  city?: string;
  weather?: string;
}

/**
 * 从变量树里读剧情时间、地点、天气。设置里填了变量路径就按路径读，否则按常见的键名自动找。
 * 没有时间就返回 null（地点、天气单独没有意义）。
 */
export function mvuClockOf(data: any, paths: MvuPaths): MvuClock | null {
  if (!data || typeof data !== 'object') return null;
  const pick = (path: string | undefined, re: RegExp, avoid?: RegExp) => (path?.trim() ? mvuByPath(data, path) : mvuFindKey(data, re, avoid));
  const time = pick(paths.time, /^(当前时间|时间|现在时间|current_?time|time|datetime)$/i);
  const date = paths.time?.trim() ? null : mvuFindKey(data, /^(当前日期|日期|date|current_?date)$/i);
  const text = [date, time].filter(Boolean).join(' ');
  if (!text) return null;
  const place = pick(paths.place, /^(当前地点|地点|当前位置|位置|所在地|location|place)$/i);
  const weather = pick(paths.weather, /^(天气|当前天气|weather)$/i);
  const city = mvuFindKey(data, /^(城市|所在城市|当前城市|city)$/i);
  return { text, ...(place ? { place } : {}), ...(city ? { city } : {}), ...(weather ? { weather } : {}) };
}
