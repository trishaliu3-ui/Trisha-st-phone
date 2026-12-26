/**
 * 音乐打断规则（4b.4）：纯逻辑，不碰 audio 元素。
 * - 来电（真的在响铃时）、接通、打出去：先停音乐，挂断后只在“是电话停的、还是同一首、你中间没动过”时接着放。
 * - 通知提示音：音乐先调小，提示音响完再慢慢回来（duckGain 给出每个时刻的音量倍数）。
 * - 勿扰、静音：提示音和来电铃声都不响，音乐照放。
 */

/** 电话停音乐时记下的东西 */
export interface CallHold {
  /** 现在有几通电话占着（正常只有一通） */
  count: number;
  /** 是电话把歌停下的（不是本来就停着） */
  paused: boolean;
  /** 停下时放的是哪首 */
  track: string | null;
}

export const noHold = (): CallHold => ({ count: 0, paused: false, track: null });

/**
 * 电话开始占用声音。playing：现在导入的歌在出声（链接的歌程序控制不了，不算）。
 * 返回新的记录和要不要现在停。
 */
export function holdForCall(h: CallHold, now: { playing: boolean; track: string | null }): { hold: CallHold; pause: boolean } {
  if (h.count > 0) return { hold: { ...h, count: h.count + 1 }, pause: false };
  return now.playing ? { hold: { count: 1, paused: true, track: now.track }, pause: true } : { hold: { count: 1, paused: false, track: null }, pause: false };
}

/**
 * 电话结束。只有最后一通结束、是电话停的、还是同一首、现在还停着，才接着放。
 */
export function releaseCall(h: CallHold, now: { paused: boolean; track: string | null }): { hold: CallHold; resume: boolean } {
  if (h.count <= 0) return { hold: noHold(), resume: false };
  if (h.count > 1) return { hold: { ...h, count: h.count - 1 }, resume: false };
  return { hold: noHold(), resume: h.paused && !!h.track && h.track === now.track && now.paused };
}

/** 你自己按了播放 / 暂停 / 换歌：电话结束后就别替你做主了 */
export function userTouched(h: CallHold): CallHold {
  return h.count > 0 ? { ...h, paused: false, track: null } : h;
}

/** 来电该不该真的响铃：铃声开着、没静音、没勿扰 */
export function ringAllowed(s: { ringtone?: boolean; silent?: boolean; dnd?: boolean }): boolean {
  return s.ringtone !== false && !s.silent && !s.dnd;
}

/**
 * 通知提示音该不该响：开了提示音、没静音、没勿扰、不是“待确认”这种挂着的提醒，
 * 和上一声隔了至少 CHIME_GAP 毫秒（一批来好几条只响一声）。
 */
export const CHIME_GAP = 1500;
export function chimeAllowed(s: { chime?: boolean; silent?: boolean; dnd?: boolean }, appName: string, last: number, now: number): boolean {
  if (!s.chime || s.silent || s.dnd) return false;
  if (appName === '待确认') return false;
  return now - last >= CHIME_GAP;
}

/** 调小音乐的过程：120ms 降到 35%，停 1 秒，500ms 回到原来的音量 */
export const DUCK = { down: 120, hold: 1000, up: 500, low: 0.35 } as const;
export const DUCK_TOTAL = DUCK.down + DUCK.hold + DUCK.up;

/** 开始调小后 ms 毫秒时，音量是原来的几倍（0.35~1） */
export function duckGain(ms: number): number {
  if (!(ms >= 0) || ms >= DUCK_TOTAL) return 1;
  if (ms < DUCK.down) return 1 - (1 - DUCK.low) * (ms / DUCK.down);
  if (ms < DUCK.down + DUCK.hold) return DUCK.low;
  return DUCK.low + (1 - DUCK.low) * ((ms - DUCK.down - DUCK.hold) / DUCK.up);
}

/**
 * 正在调小时又来一声：已经降下去了就从“刚降到底”重新停一秒，免得一上一下来回晃；
 * 还在往下降就接着降。返回新的起点时间。
 */
export function duckRestart(start: number | null, now: number): number {
  if (start === null) return now;
  const ms = now - start;
  if (ms < 0 || ms >= DUCK_TOTAL) return now;
  if (ms < DUCK.down) return start;
  return now - DUCK.down;
}
