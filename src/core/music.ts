/**
 * 音乐：歌词（LRC / 纯文本）、平台链接、本地音频的“听感”描述，以及分享给人物时的文字。
 * 歌词只来自 {{user}} 自己上传或粘贴；分享时只发选中的几句。音频本身不发给模型，只发节奏、能量这类描述。
 */

export interface LyricLine {
  /** 秒；纯文本歌词为 -1 */
  t: number;
  text: string;
}

/** 解析 LRC（[mm:ss.xx]歌词，一行可以有多个时间）；没有时间标签就当纯文本 */
export function parseLyrics(raw: string): { lines: LyricLine[]; synced: boolean; title?: string; artist?: string } {
  const out: LyricLine[] = [];
  let title: string | undefined;
  let artist: string | undefined;
  let synced = false;
  for (const line of String(raw ?? '').replace(/\r/g, '').split('\n')) {
    const meta = /^\[(ti|ar|al|by|offset|length|re|ve):([^\]]*)\]\s*$/i.exec(line.trim());
    if (meta) {
      if (meta[1]!.toLowerCase() === 'ti') title = meta[2]!.trim();
      if (meta[1]!.toLowerCase() === 'ar') artist = meta[2]!.trim();
      continue;
    }
    const tags = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    const text = line.replace(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g, '').trim();
    if (tags.length) {
      synced = true;
      for (const m of tags) out.push({ t: Number(m[1]) * 60 + Number(m[2]!.replace(':', '.')), text });
    } else if (text) out.push({ t: -1, text });
  }
  if (synced) {
    const timed = out.filter(l => l.t >= 0).sort((a, b) => a.t - b.t);
    return { lines: timed, synced, ...(title ? { title } : {}), ...(artist ? { artist } : {}) };
  }
  return { lines: out, synced, ...(title ? { title } : {}), ...(artist ? { artist } : {}) };
}

/** 当前播放到第几句 */
export function lineAt(lines: LyricLine[], sec: number): number {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.t <= sec + 0.15) idx = i;
    else break;
  }
  return idx;
}

/** 本地音频算出来的听感 */
export interface Feel {
  /** 每分钟拍数，估算 */
  bpm: number;
  /** 0~1：整体响度 / 能量 */
  energy: number;
  /** 0~1：起伏（安静段和响亮段的差别） */
  dynamics: number;
  /** 0~1：明亮程度（高频多不多） */
  bright: number;
}

export function describeFeel(f: Feel | undefined): string {
  if (!f) return '';
  const tempo = f.bpm < 75 ? '很慢' : f.bpm < 100 ? '偏慢' : f.bpm < 125 ? '中速' : f.bpm < 150 ? '偏快' : '很快';
  const energy = f.energy < 0.3 ? '安静、轻' : f.energy < 0.55 ? '不吵不闹' : f.energy < 0.75 ? '比较有劲' : '很响、很满';
  const dyn = f.dynamics > 0.55 ? '起伏很大（有安静的段落也有爆发）' : f.dynamics > 0.3 ? '有一些起伏' : '从头到尾比较平';
  const tone = f.bright > 0.6 ? '声音偏亮' : f.bright < 0.35 ? '声音偏暗、偏厚' : '';
  return `节奏${tempo}（约 ${Math.round(f.bpm)} BPM），${energy}，${dyn}${tone ? `，${tone}` : ''}`;
}

/**
 * 粗略分析一段单声道采样：能量（RMS）、起伏、明亮度（过零率）、节奏（能量包络的自相关）。
 * 只是给模型的“听感提示”，不追求准确。
 */
export function analyzeSamples(data: Float32Array, rate: number): Feel {
  const hop = Math.max(1, Math.round(rate / 100)); // 10ms 一帧
  const frames: number[] = [];
  let zc = 0;
  for (let i = 0; i + hop <= data.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) {
      const v = data[j]!;
      s += v * v;
      if (j > i && (v >= 0) !== (data[j - 1]! >= 0)) zc++;
    }
    frames.push(Math.sqrt(s / hop));
  }
  if (frames.length < 50) return { bpm: 100, energy: 0.3, dynamics: 0.2, bright: 0.5 };
  const sorted = [...frames].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
  const rms = frames.reduce((a, b) => a + b, 0) / frames.length;
  const energy = Math.min(1, rms / 0.25);
  const dynamics = Math.min(1, (q(0.9) - q(0.2)) / Math.max(0.02, q(0.9)));
  const bright = Math.min(1, zc / data.length / 0.12);
  // 节奏：能量变化（只取上升）的自相关，找 60~180 BPM 之间最强的周期
  const onset = frames.map((v, i) => Math.max(0, v - (frames[i - 1] ?? v)));
  let best = 0;
  let bestLag = 50;
  for (let lag = 33; lag <= 100; lag++) {
    let s = 0;
    for (let i = lag; i < onset.length; i++) s += onset[i]! * onset[i - lag]!;
    // 稍微偏向常见的 90~130
    const bpm = 6000 / lag;
    const w = 1 - Math.min(0.3, Math.abs(bpm - 110) / 400);
    if (s * w > best) {
      best = s * w;
      bestLag = lag;
    }
  }
  return { bpm: 6000 / bestLag, energy, dynamics, bright };
}

// ---------- 平台链接 ----------

export interface LinkInfo {
  platform: string;
  /** 能嵌进来播放的地址；没有就只能跳转 */
  embed?: string;
  url: string;
}

export function parseMusicLink(raw: string): LinkInfo | null {
  const url = raw.trim();
  if (!/^https?:\/\//i.test(url)) return null;
  let m: RegExpExecArray | null;
  if ((m = /music\.163\.com\/.*?song\?id=(\d+)/.exec(url)) || (m = /music\.163\.com\/song\/(\d+)/.exec(url)) || (m = /y\.music\.163\.com\/m\/song\?id=(\d+)/.exec(url))) return { platform: '网易云音乐', embed: `https://music.163.com/outchain/player?type=2&id=${m[1]}&auto=0&height=66`, url };
  if ((m = /open\.spotify\.com\/(?:intl-\w+\/)?track\/([A-Za-z0-9]+)/.exec(url))) return { platform: 'Spotify', embed: `https://open.spotify.com/embed/track/${m[1]}`, url };
  if ((m = /bilibili\.com\/video\/(BV[A-Za-z0-9]+)/.exec(url))) return { platform: '哔哩哔哩', embed: `https://player.bilibili.com/player.html?bvid=${m[1]}&autoplay=0`, url };
  if ((m = /(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/.exec(url))) return { platform: 'YouTube', embed: `https://www.youtube.com/embed/${m[1]}`, url };
  if (/y\.qq\.com|i\.y\.qq\.com/.test(url)) return { platform: 'QQ 音乐', url };
  if (/music\.apple\.com/.test(url)) return { platform: 'Apple Music', url: url, embed: url.replace('music.apple.com', 'embed.music.apple.com') };
  if (/kugou\.com/.test(url)) return { platform: '酷狗音乐', url };
  return { platform: '链接', url };
}

/** 分享给人物时的文字：歌名、歌手、听感，以及选中的歌词（最多 8 句） */
export function songShareDesc(t: { title: string; artist: string; feel?: Feel; note?: string }, lines: string[] = []): string {
  const parts = [`《${t.title}》${t.artist ? ` - ${t.artist}` : ''}`];
  const feel = describeFeel(t.feel);
  if (feel) parts.push(`听感：${feel}`);
  if (t.note) parts.push(`{{user}} 写的：${t.note}`);
  if (lines.length) parts.push(`分享的歌词：\n${lines.slice(0, 8).join('\n')}`);
  return parts.join('\n');
}
