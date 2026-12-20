/**
 * 合上的小折叠屏（3.7）：收起后不再是圆角小图标，而是一部对折合上的小手机，外屏上显示东西。
 * 这里只算“外屏该显示什么”，画在 src/ui/phone.ts。
 *
 * 外屏一次只显示一件事，按要紧的先来：
 *   来电 > 刚来的消息（亮一下） > 正在从正文更新 > 正在放歌 > 平常（时间、日期、未读）
 * 红色未读数、黄色待确认数一直挂在角上，不管外屏在显示什么。
 */
import type { Ringing } from './collapsed.ts';

export type CoverMode = 'ring' | 'flash' | 'busy' | 'music' | 'idle';

export interface CoverInput {
  /** 手机上的时间（剧情时间，和锁屏一样），例如 21:30 */
  time: string;
  /** 日期一行，例如“3月7日 周六”；架空历法时是历法写法 */
  date?: string;
  unread: number;
  pending: number;
  ringing?: Ringing | null;
  /** 正在从正文更新时的进度文字 */
  busy?: string;
  /** 刚来的消息：亮一下显示是谁、说了什么 */
  flash?: { who: string; text: string; app?: string } | null;
  /** 正在放的歌（暂停了也算，外屏显示暂停的样子） */
  music?: { title: string; artist?: string; playing: boolean } | null;
}

export interface CoverFace {
  mode: CoverMode;
  /** 外屏上大的那一行 */
  big: string;
  /** 外屏上小的那一行 */
  small: string;
  /** 头像位置放的字（来电、来消息时是名字的第一个字） */
  glyph: string;
  /** 音浪要不要动（歌在放） */
  playing: boolean;
  /** 角上的红色数字、黄色数字 */
  badge: string;
  pend: string;
}

const count = (n: number) => (n > 99 ? '99+' : n > 0 ? String(n) : '');

/** 按字（不是按字节）截断，太长加省略号 */
export function clip(text: string, n: number): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length > n ? `${chars.slice(0, Math.max(1, n - 1)).join('')}…` : chars.join('');
}

/** 名字的第一个字：中文取第一个字，英文取首字母大写；“托比·莫兰”取“托” */
export function initial(name: string): string {
  const first = Array.from(name.trim().replace(/^[\s「『“"'(（\[【@#]+/, ''))[0] ?? '';
  return /[a-z]/.test(first) ? first.toUpperCase() : first;
}

/** 外屏显示什么 */
export function coverFace(i: CoverInput): CoverFace {
  const corner = { badge: count(i.unread), pend: count(i.pending) };
  if (i.ringing) {
    return { mode: 'ring', big: clip(i.ringing.name, 6), small: i.ringing.video ? '视频通话' : '来电', glyph: initial(i.ringing.name), playing: false, ...corner };
  }
  if (i.flash && (i.flash.who || i.flash.text)) {
    return { mode: 'flash', big: clip(i.flash.who || i.flash.app || '新消息', 6), small: clip(i.flash.text, 14), glyph: initial(i.flash.who || i.flash.app || '消'), playing: false, ...corner };
  }
  if (i.busy) {
    return { mode: 'busy', big: i.time, small: clip(i.busy.replace(/^正在/, '').replace(/[…\.]+$/, ''), 10) || '更新中', glyph: '', playing: false, ...corner };
  }
  if (i.music && i.music.title) {
    return { mode: 'music', big: clip(i.music.title, /^[\x00-\x7f]*$/.test(i.music.title) ? 14 : 8), small: clip(i.music.artist || (i.music.playing ? '正在播放' : '已暂停'), 10), glyph: '', playing: i.music.playing, ...corner };
  }
  const extra = i.pending ? `${count(i.pending)} 条待确认` : i.unread ? `${count(i.unread)} 条未读` : '';
  return { mode: 'idle', big: i.time, small: extra || clip(i.date ?? '', 10), glyph: '', playing: false, ...corner };
}

/** 外屏的文字说明（鼠标悬停、读屏时用） */
export function coverTitle(f: CoverFace): string {
  const base = 'SillyPhone Duo · 特蕾莎小手机（Alt+P）';
  const bits: string[] = [];
  if (f.mode === 'ring') bits.push(`${f.big}${f.small === '视频通话' ? '邀请你视频通话' : '来电'}`);
  else if (f.mode === 'flash') bits.push(`${f.big}：${f.small}`);
  else if (f.mode === 'busy') bits.push(`正在${f.small}`);
  else if (f.mode === 'music') bits.push(`${f.playing ? '正在播放' : '已暂停'}：${f.big}`);
  if (f.pend) bits.push(`${f.pend} 条待确认（点黄色标记直接去确认）`);
  if (f.badge) bits.push(`${f.badge} 条未读`);
  return bits.length ? `${bits.join(' · ')}\n${base}` : base;
}

/**
 * 合上的小折叠屏多大（3.7：只分大小）。比例跟外屏一样，约 1.47:1 的竖向“护照”比例（见 src/ui/phone.ts 开头）。
 * 手机上小一点、但不小于 44 宽，手指好点；“大”在电脑上更显眼。
 */
export function coverSize(size: 'small' | 'large', mobile: boolean): { w: number; h: number } {
  if (mobile) return size === 'large' ? { w: 56, h: 82 } : { w: 48, h: 70 };
  return size === 'large' ? { w: 74, h: 108 } : { w: 58, h: 86 };
}

/** 长按合上的小折叠屏弹出的快捷操作（3.7c）；控制中心（3.8）放在打开手机前面。 */
export type QuickId = 'pending' | 'reply' | 'music' | 'next' | 'controls' | 'open' | 'size';

export interface QuickAction {
  id: QuickId;
  label: string;
}

export function quickActions(i: { pending: number; reply?: { title: string } | null; music?: { playing: boolean; canToggle: boolean; canNext: boolean } | null; size: 'small' | 'large' }): QuickAction[] {
  const out: QuickAction[] = [];
  if (i.pending) out.push({ id: 'pending', label: `去确认（${count(i.pending)} 条）` });
  if (i.reply) out.push({ id: 'reply', label: `回复 ${clip(i.reply.title, 8)}` });
  if (i.music?.canToggle) out.push({ id: 'music', label: i.music.playing ? '暂停音乐' : '继续播放' });
  if (i.music?.canNext) out.push({ id: 'next', label: '下一首' });
  out.push({ id: 'controls', label: '控制中心' });
  out.push({ id: 'open', label: '打开手机' });
  out.push({ id: 'size', label: i.size === 'large' ? '换成小号' : '换成大号' });
  return out;
}
