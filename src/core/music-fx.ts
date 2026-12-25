/**
 * 音乐特效（4b.2）：律动条、封面轻跳、歌词逐行亮起、飘音符。
 * 这里只放纯计算，界面拿结果去画：
 * - 导入的音频文件：从频谱（AnalyserNode 的 0~255 数组）算出每根律动条的高度和低音的“跳”。
 * - 平台链接的歌：读不到声音，按歌的节奏（有听感就用估出来的 BPM，没有按 100）做循环动画。
 * - 减少动效：设置里开了、或者系统开了“减少动态效果”，就全部停下，只留静止的样子。
 */

/** 特效怎么放：full 全开；still 静止（不跳、不飘、歌词只换高亮不做过渡） */
export type FxMode = 'full' | 'still';

export function fxMode(o: { lessMotion?: boolean; systemReduce?: boolean }): FxMode {
  return o.lessMotion || o.systemReduce ? 'still' : 'full';
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);

/**
 * 频谱分成几段（低频分得细、高频分得粗，像真播放器），每段取平均，变成 0~1。
 * 只用到前 70% 的频率：最高那段平时几乎没声音，条会一直趴着。
 */
export function bandLevels(freq: ArrayLike<number>, bars: number): number[] {
  const n = Math.max(1, Math.floor(bars));
  const len = Math.floor((freq?.length ?? 0) * 0.7);
  if (len < n) return Array.from({ length: n }, () => 0);
  const out: number[] = [];
  for (let b = 0; b < n; b++) {
    // 对数分段：第 b 段从 len^(b/n) 到 len^((b+1)/n)
    const lo = Math.max(0, Math.floor(Math.pow(len, b / n)) - 1);
    const hi = Math.max(lo + 1, Math.min(len, Math.floor(Math.pow(len, (b + 1) / n))));
    let s = 0;
    for (let i = lo; i < hi; i++) s += freq[i] ?? 0;
    const avg = s / (hi - lo) / 255;
    // 高频本来就弱一点，稍微补一下，让右边的条也会动
    out.push(clamp01(avg * (1 + (b / n) * 0.6)));
  }
  return out;
}

/** 平滑：上去快、下来慢（像真的音浪，不会一闪一闪） */
export function smooth(prev: number[], next: number[], up = 0.6, down = 0.15): number[] {
  return next.map((v, i) => {
    const p = prev[i] ?? 0;
    return clamp01(p + (v - p) * (v > p ? up : down));
  });
}

/** 低音有多“重”：取前四分之一的条，0~1，封面跟着这个轻跳 */
export function pulseOf(levels: number[]): number {
  if (!levels.length) return 0;
  const k = Math.max(1, Math.ceil(levels.length / 4));
  let s = 0;
  for (let i = 0; i < k; i++) s += levels[i] ?? 0;
  return clamp01(s / k);
}

/**
 * 鼓点：这一刻的低音比最近的平均高出多少（0~1）。
 * 只看绝对响度的话，低音一直很满的歌封面会一直鼓着不动；比平均高出来才算“跳一下”。
 * 返回新的平均值（慢慢跟上），界面下一帧再传回来。
 */
export function kickOf(bass: number, avg: number): { kick: number; avg: number } {
  const a = Number.isFinite(avg) ? avg : bass;
  return { kick: clamp01((bass - a) * 4), avg: a + (bass - a) * 0.06 };
}

/** 封面放大多少：最多 4%，太大会晃眼 */
export function coverScale(pulse: number, mode: FxMode): number {
  if (mode === 'still') return 1;
  return 1 + clamp01(pulse) * 0.04;
}

/** 字符串变成 0~1 之间的固定小数（同一首歌每次一样） */
function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
}

/** 节奏：读不到就按 100；太离谱的（估错成一半或两倍）收进 60~160 */
export function tempoOf(bpm: number | undefined): number {
  let b = Number(bpm);
  if (!Number.isFinite(b) || b <= 0) return 100;
  while (b < 60) b *= 2;
  while (b > 160) b /= 2;
  return b;
}

/**
 * 平台链接的歌：读不到声音，按节奏做循环的律动条。
 * 每拍一次起伏，每根条的相位和快慢不同，同一首歌每次看起来一样。
 */
export function loopLevels(sec: number, bpm: number | undefined, bars: number, seed = ''): number[] {
  const beat = 60 / tempoOf(bpm);
  const base = seedOf(seed);
  const phase = (sec % beat) / beat; // 0~1，一拍里走到哪了
  const kick = Math.pow(1 - phase, 2.2); // 拍点上最高，然后落下
  const n = Math.max(1, Math.floor(bars));
  return Array.from({ length: n }, (_, i) => {
    const r = seedOf(`${seed}#${i}`);
    const wob = 0.5 + 0.5 * Math.sin(sec * (2.1 + r * 3.3) + (base + r) * Math.PI * 2);
    const lowBias = 1 - (i / n) * 0.35; // 左边（低音）跳得高一点
    return clamp01((0.18 + 0.5 * kick * lowBias + 0.32 * wob) * (0.75 + 0.25 * r));
  });
}

/** 歌词这一句唱到哪了：0~1（逐行亮起用）；没有时间的歌词或者不是当前句返回 0 / 1 */
export function lineProgress(lines: { t: number }[], idx: number, sec: number): number {
  const cur = lines[idx];
  if (!cur || cur.t < 0) return 0;
  const next = lines[idx + 1];
  // 最后一句没有下一句：按 4 秒算
  const end = next && next.t > cur.t ? next.t : cur.t + 4;
  return clamp01((sec - cur.t) / (end - cur.t));
}

/** 飘音符：隔多久飘一次（毫秒）。8~14 秒之间，按次数固定，看起来不机械 */
export function noteGap(count: number, seed = ''): number {
  return Math.round(8000 + seedOf(`${seed}~${count}`) * 6000);
}

/** 这一次飘哪种音符、从哪儿飘（0~1 是沿着手机边的位置）、往左还是往右偏 */
export function noteLook(count: number, seed = ''): { glyph: string; at: number; drift: number; size: number } {
  const glyphs = ['♪', '♫', '♩', '♬'];
  const r = seedOf(`${seed}@${count}`);
  const r2 = seedOf(`${seed}%${count}`);
  return { glyph: glyphs[Math.floor(r * glyphs.length)]!, at: 0.15 + r2 * 0.7, drift: r < 0.5 ? -1 : 1, size: 14 + Math.round(r2 * 8) };
}

/** 现在该不该飘一个：在放歌、特效全开、手机看得见（或收起的小手机在）、离上次够久 */
export function noteDue(o: { playing: boolean; mode: FxMode; shown: boolean; last: number; now: number; gap: number }): boolean {
  return o.playing && o.mode === 'full' && o.shown && o.now - o.last >= o.gap;
}
