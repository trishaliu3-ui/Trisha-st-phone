/**
 * 灵动岛（4b.1）：打开着的小手机顶部，摄像头那里长出一个小胶囊，显示正在进行的事。
 * 这里只算“胶囊该显示什么、点了去哪”，画在 src/ui/phone.ts。
 *
 * 一次只显示一件主要的事，按要紧的先来：
 *   通话中（通话界面被收起来时） > 正在从正文更新 > 正在放歌
 * 同时还有别的事时，胶囊右边多一个小圆点（像真手机两件事并排）。
 * 正在看的页面就是那件事时（通话界面开着、音乐 App 在前面）不显示，免得重复。
 */
import { clip } from './cover.ts';

export type IslandMode = 'call' | 'busy' | 'music';

export interface IslandInput {
  /** 现在的时间（毫秒），算通话时长用 */
  now: number;
  /** 正在进行的通话；shown = 通话界面正盖在屏幕上 */
  call?: { name: string; video?: boolean; since?: number | null; shown: boolean } | null;
  /** 正在从正文更新时的进度文字 */
  busy?: string;
  /** 正在放的歌 */
  music?: { title: string; artist?: string; playing: boolean } | null;
  /** 现在前面的 App（展开时两块屏都算） */
  here?: string[];
}

export interface IslandFace {
  mode: IslandMode;
  /** 胶囊右边的短字：通话时长、“更新中”、歌名 */
  label: string;
  /** 鼠标悬停、读屏时的完整说明 */
  title: string;
  /** 放歌时右边的音浪要不要动 */
  wave: boolean;
  /** 同时在进行的第二件事（右边的小圆点），没有是空 */
  extra: IslandMode | '';
}

/** 通话时长：不到一小时 3:07，超过一小时 1:02:07 */
export function callClock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/** 把每件正在进行的事排好（要紧的在前）；没有就是空数组 */
export function islandModes(i: IslandInput): IslandMode[] {
  const here = i.here ?? [];
  const out: IslandMode[] = [];
  if (i.call && !i.call.shown) out.push('call');
  if (i.busy) out.push('busy');
  if (i.music && i.music.title && i.music.playing && !here.includes('music')) out.push('music');
  return out;
}

/** 胶囊显示什么；没有正在进行的事时是 null（只留摄像头） */
export function islandFace(i: IslandInput): IslandFace | null {
  const modes = islandModes(i);
  const mode = modes[0];
  if (!mode) return null;
  const extra = modes[1] ?? '';
  const also = extra ? `；同时${MODE_WORD[extra]}` : '';
  if (mode === 'call') {
    const c = i.call!;
    const kind = c.video ? '视频' : '语音';
    const label = c.since ? callClock((i.now - c.since) / 1000) : '呼叫中';
    const doing = c.since ? `${kind}通话中 ${label}` : `正在${kind}呼叫`;
    return { mode, label, title: `和${c.name}${doing}${also} · 点一下回到通话`, wave: false, extra };
  }
  if (mode === 'busy') {
    const text = i.busy!.replace(/[…\.]+$/, '');
    return { mode, label: '更新中', title: `${text}${also} · 点一下看进度`, wave: false, extra };
  }
  const m = i.music!;
  const ascii = /^[\x00-\x7f]*$/.test(m.title);
  const who = m.artist ? ` - ${m.artist}` : '';
  return { mode, label: clip(m.title, ascii ? 10 : 5), title: `正在播放：${m.title}${who}${also} · 点一下打开音乐`, wave: true, extra };
}

const MODE_WORD: Record<IslandMode, string> = { call: '在通话', busy: '在更新手机', music: '在放歌' };
