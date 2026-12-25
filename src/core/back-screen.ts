/**
 * 背面副屏（4b.3）：手机翻到背面时，摄像头平台里有一小块副屏。
 * 这里只算“副屏显示什么、点了做什么”，画在 src/ui/phone.ts。
 *
 * 一次只显示一件事，按要紧的先来：
 *   来电 > 刚来的消息（亮一下） > 通话中 > 正在从正文更新 > 正在放歌 > 平常（时间、待确认 / 未读）
 * 跟合上的小折叠屏外屏（cover.ts）是同一套先后，只是副屏更小、能点。
 */
import type { Ringing } from './collapsed.ts';
import { clip, initial } from './cover.ts';
import { callClock } from './island.ts';

export type BackMode = 'ring' | 'flash' | 'call' | 'busy' | 'music' | 'idle';

/**
 * 点副屏做什么：
 * - front：翻回正面（摆件时就是打开手机）
 * - open：翻回正面并打开刚来的那条
 * - pending：翻回正面并去确认
 * - toggle：暂停 / 接着放（不翻面）
 */
export type BackTap = 'front' | 'open' | 'pending' | 'toggle';

export interface BackInput {
  /** 剧情时间，例如 21:30 */
  time: string;
  date?: string;
  unread: number;
  pending: number;
  ringing?: Ringing | null;
  /** 刚来的消息（还没过期的才传） */
  flash?: { who: string; text: string; app?: string } | null;
  /** 正在进行的通话（已接通或在呼叫） */
  call?: { name: string; video?: boolean; since: number | null } | null;
  busy?: string;
  /** 正在放的歌；canToggle 导入的文件才能在这里暂停，canNext 队列里有下一首 */
  music?: { title: string; artist?: string; playing: boolean; canToggle?: boolean; canNext?: boolean } | null;
  now?: number;
}

export interface BackFace {
  mode: BackMode;
  big: string;
  small: string;
  /** 头像位置的字（来电、来消息时） */
  glyph: string;
  /** 音浪动不动 */
  playing: boolean;
  /** 右上角的黄点数字（待确认） */
  pend: string;
  tap: BackTap;
  /** 有没有“下一首”的小按钮 */
  next: boolean;
  /** 读屏、悬停时的说明，写清点了会怎样 */
  label: string;
}

const count = (n: number) => (n > 99 ? '99+' : n > 0 ? String(n) : '');
/** 副屏很窄：中文 5 个字，纯英文 10 个字母 */
const fit = (s: string, cjk = 5) => clip(s, /^[\x00-\x7f]*$/.test(s) ? cjk * 2 : cjk);

export function backFace(i: BackInput): BackFace {
  const pend = count(i.pending);
  const base = { glyph: '', playing: false, pend, next: false };
  if (i.ringing) {
    const what = i.ringing.video ? '视频通话' : '来电';
    return { ...base, mode: 'ring', big: fit(i.ringing.name), small: what, glyph: initial(i.ringing.name), tap: 'front', label: `${i.ringing.name}${i.ringing.video ? '邀请你视频通话' : '来电'}，点一下翻到正面接听` };
  }
  if (i.flash && (i.flash.who || i.flash.text)) {
    const who = i.flash.who || i.flash.app || '新消息';
    return { ...base, mode: 'flash', big: fit(who), small: clip(i.flash.text, 8), glyph: initial(who), tap: 'open', label: `${who}：${i.flash.text}，点一下翻到正面打开` };
  }
  if (i.call) {
    const t = i.call.since ? callClock(((i.now ?? Date.now()) - i.call.since) / 1000) : '呼叫中';
    return { ...base, mode: 'call', big: t, small: fit(i.call.name), glyph: initial(i.call.name), tap: 'front', label: `和${i.call.name}${i.call.video ? '视频' : '语音'}通话中 ${t}，点一下翻到正面回到通话` };
  }
  if (i.busy) {
    const what = clip(i.busy.replace(/^正在/, '').replace(/[…\.]+$/, ''), 8) || '更新中';
    return { ...base, mode: 'busy', big: i.time, small: what, tap: 'front', label: `正在${what}，点一下翻到正面` };
  }
  if (i.music && i.music.title) {
    const m = i.music;
    const toggle = m.canToggle !== false;
    return {
      ...base,
      mode: 'music',
      big: fit(m.title, 6),
      small: clip(m.artist || (m.playing ? '正在播放' : '已暂停'), 8),
      playing: m.playing,
      next: !!m.canNext,
      tap: toggle ? 'toggle' : 'front',
      label: `${m.playing ? '正在播放' : '已暂停'}：${m.title}，${toggle ? `点一下${m.playing ? '暂停' : '接着放'}` : '点一下翻到正面'}`,
    };
  }
  const small = i.pending ? `${pend} 条待确认` : i.unread ? `${count(i.unread)} 条未读` : clip(i.date ?? '', 10);
  const label = i.pending ? `${i.time}，${pend} 条待确认，点一下去确认` : `${i.time}${i.unread ? `，${count(i.unread)} 条未读` : ''}，点一下翻到正面`;
  return { ...base, mode: 'idle', big: i.time, small, tap: i.pending ? 'pending' : 'front', label };
}
