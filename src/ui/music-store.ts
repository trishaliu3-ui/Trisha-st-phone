/**
 * 音乐资料库：存在这个浏览器的本地数据库里，所有聊天共用（像书架一样）。
 * 本地音频存文件本身；平台链接只存地址。歌词是 {{user}} 自己上传或粘贴的。
 */
import { analyzeSamples, parseMusicLink, type Feel } from '../core/music.ts';

const DB = 'stphone-music';
const META = 'meta';
const FILES = 'files';
const MAX_SONG = 60 * 1024 * 1024;

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  kind: 'file' | 'link';
  mime?: string;
  size?: number;
  duration?: number;
  /** 平台链接 */
  url?: string;
  platform?: string;
  embed?: string;
  /** 歌词原文（LRC 或纯文本） */
  lyrics: string;
  /** 封面：素材库图片 ID */
  cover?: string;
  feel?: Feel;
  added: number;
  played: number;
  plays: number;
  fav?: boolean;
}

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: 'id' });
      req.result.createObjectStore(FILES, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开音乐库'));
  });
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then(
    d =>
      new Promise((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error ?? new Error('音乐库读写失败'));
      }),
  );
}

const newId = () => `mu_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function listTracks(): Promise<Track[]> {
  const all = ((await tx<Track[]>(META, 'readonly', s => s.getAll())) ?? []) as Track[];
  return all.sort((a, b) => b.added - a.added);
}

export async function getTrack(id: string): Promise<Track | undefined> {
  return (await tx<Track>(META, 'readonly', s => s.get(id))) as Track | undefined;
}

export async function saveTrack(t: Track): Promise<void> {
  await tx(META, 'readwrite', s => void s.put(t));
}

export async function deleteTrack(id: string): Promise<void> {
  await tx(META, 'readwrite', s => void s.delete(id));
  await tx(FILES, 'readwrite', s => void s.delete(id));
}

export async function trackBlob(id: string): Promise<Blob | undefined> {
  const r = (await tx<{ id: string; blob: Blob }>(FILES, 'readonly', s => s.get(id))) as { blob: Blob } | undefined;
  return r?.blob;
}

/** 文件名“歌手 - 歌名.mp3”猜歌名和歌手 */
function guessName(file: string): { title: string; artist: string } {
  const base = file.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = /^(.+?)\s+-\s+(.+)$/.exec(base);
  return m ? { artist: m[1]!.trim(), title: m[2]!.trim() } : { title: base, artist: '' };
}

/** 导入本地音频；同名的 .lrc 一起选上会自动配上歌词 */
export async function importFiles(files: File[]): Promise<{ added: Track[]; failed: string[] }> {
  const added: Track[] = [];
  const failed: string[] = [];
  const lrcs = new Map<string, File>();
  for (const f of files) if (/\.(lrc|txt)$/i.test(f.name)) lrcs.set(f.name.replace(/\.[^.]+$/, ''), f);
  for (const f of files) {
    if (/\.(lrc|txt)$/i.test(f.name)) continue;
    if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|ogg|oga|opus|flac|wav|webm)$/i.test(f.name)) {
      failed.push(`${f.name}（不是音频）`);
      continue;
    }
    if (f.size > MAX_SONG) {
      failed.push(`${f.name}（超过 60 MB）`);
      continue;
    }
    const base = f.name.replace(/\.[^.]+$/, '');
    const lrc = lrcs.get(base);
    const t: Track = { id: newId(), ...guessName(f.name), album: '', kind: 'file', mime: f.type || 'audio/mpeg', size: f.size, lyrics: lrc ? await lrc.text() : '', added: Date.now(), played: 0, plays: 0 };
    await tx(FILES, 'readwrite', s => void s.put({ id: t.id, blob: f }));
    await saveTrack(t);
    added.push(t);
  }
  // 听感分析放到后台，不卡界面
  void (async () => {
    for (const t of added) {
      try {
        const info = await analyzeBlob(await trackBlob(t.id));
        if (info) await saveTrack({ ...((await getTrack(t.id)) ?? t), feel: info.feel, duration: info.duration });
      } catch {
        /* 浏览器解不了这个格式：没有听感也能播 */
      }
    }
    listeners.forEach(f => f());
  })();
  return { added, failed };
}

export async function addLink(raw: string, title: string, artist: string): Promise<Track | string> {
  const info = parseMusicLink(raw);
  if (!info) return '链接要以 http 开头';
  const t: Track = { id: newId(), title: title.trim() || '未命名', artist: artist.trim(), album: '', kind: 'link', url: info.url, platform: info.platform, ...(info.embed ? { embed: info.embed } : {}), lyrics: '', added: Date.now(), played: 0, plays: 0 };
  await saveTrack(t);
  return t;
}

/** 解码前 90 秒，算节奏、能量、起伏、明亮度 */
async function analyzeBlob(blob: Blob | undefined): Promise<{ feel: Feel; duration: number } | null> {
  if (!blob) return null;
  const AC = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC();
  try {
    const buf: AudioBuffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    const rate = buf.sampleRate;
    const n = Math.min(buf.length, rate * 90);
    const start = buf.length > rate * 120 ? Math.floor(rate * 20) : 0; // 跳过前奏
    const mono = new Float32Array(Math.min(n, buf.length - start));
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < mono.length; i++) mono[i]! += d[start + i]! / buf.numberOfChannels;
    }
    return { feel: analyzeSamples(mono, rate), duration: buf.duration };
  } finally {
    void ctx.close?.();
  }
}

export function pickAudioFiles(): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/*,.mp3,.m4a,.aac,.ogg,.opus,.flac,.wav,.lrc';
    input.multiple = true;
    // 放进页面里再点：有的浏览器不给没挂在页面上的输入框发 change
    input.style.display = 'none';
    document.body.append(input);
    input.addEventListener('change', () => (resolve([...(input.files ?? [])]), input.remove()));
    input.click();
  });
}

export function pickLyricFile(): Promise<string | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.lrc,.txt,text/plain';
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      void f.text().then(resolve, () => resolve(null));
      input.remove();
    });
    input.style.display = 'none';
    document.body.append(input);
    input.click();
  });
}

// ---------- 播放器（整个插件只有一个，换 App 也不停） ----------

import { DUCK_TOTAL, duckGain, duckRestart, holdForCall, noHold, releaseCall, userTouched } from '../core/audio-focus.ts';

export type Mode = 'order' | 'one' | 'shuffle';

const listeners = new Set<() => void>();
export function onMusic(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach(f => f());

class Player {
  readonly audio = new Audio();
  queue: string[] = [];
  current: Track | null = null;
  mode: Mode = 'order';
  private url = '';
  /** 一起听：和谁（人物 ID） */
  together: string | null = null;
  onTrackStart?: (t: Track) => void;

  constructor() {
    this.audio.preload = 'metadata';
    for (const ev of ['play', 'pause', 'timeupdate', 'loadedmetadata', 'ended', 'error'] as const) this.audio.addEventListener(ev, () => emit());
    this.audio.addEventListener('ended', () => void this.next(true));
  }

  get playing(): boolean {
    return !!this.current && (this.current.kind === 'link' || !this.audio.paused);
  }

  async play(id: string, queue?: string[]): Promise<string | null> {
    this.hold = userTouched(this.hold);
    if (queue) this.queue = queue;
    const t = await getTrack(id);
    if (!t) return '这首歌不在了';
    this.audio.pause();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
    this.current = t;
    t.played = Date.now();
    t.plays += 1;
    void saveTrack(t);
    if (t.kind === 'file') {
      const blob = await trackBlob(t.id);
      if (!blob) return '找不到音频文件';
      this.url = URL.createObjectURL(blob);
      this.audio.src = this.url;
      try {
        await this.audio.play();
      } catch {
        emit();
        return '浏览器没有允许自动播放，点一下播放键';
      }
    } else this.audio.removeAttribute('src');
    this.onTrackStart?.(t);
    emit();
    return null;
  }

  // ---------- 音量和打断（4b.4） ----------
  /** 控制中心调的音量（0~1）；调小时在它上面乘倍数 */
  private base = 1;
  private hold = noHold();
  private duckStart: number | null = null;
  private duckTimer: ReturnType<typeof setInterval> | null = null;

  /** 音量 0–100（控制中心） */
  setVolume(v: number): void {
    this.base = Math.min(1, Math.max(0, v / 100));
    this.applyVolume();
  }

  private applyVolume(): void {
    const g = this.duckStart === null ? 1 : duckGain(Date.now() - this.duckStart);
    this.audio.volume = Math.min(1, Math.max(0, this.base * g));
  }

  /** 提示音响时音乐短暂调小，再慢慢回来；没在放就不管 */
  duck(): void {
    if (this.current?.kind !== 'file' || this.audio.paused) return;
    this.duckStart = duckRestart(this.duckStart, Date.now());
    this.applyVolume();
    if (this.duckTimer) return;
    this.duckTimer = setInterval(() => {
      if (this.duckStart === null || Date.now() - this.duckStart >= DUCK_TOTAL) {
        clearInterval(this.duckTimer!);
        this.duckTimer = null;
        this.duckStart = null;
      }
      this.applyVolume();
    }, 40);
  }

  /** 正在调小（给测试和界面看） */
  get ducked(): boolean {
    return this.duckStart !== null;
  }

  /** 来电响铃、接通、打出去：停歌（导入的歌在放才停） */
  holdForCall(): void {
    const r = holdForCall(this.hold, { playing: this.current?.kind === 'file' && !this.audio.paused, track: this.current?.id ?? null });
    this.hold = r.hold;
    if (r.pause) this.audio.pause();
  }

  /** 电话结束：是电话停的、还是同一首、你中间没动过，就接着放 */
  releaseCall(): void {
    const r = releaseCall(this.hold, { paused: this.audio.paused, track: this.current?.id ?? null });
    this.hold = r.hold;
    if (r.resume) void this.audio.play().catch(() => {});
  }

  toggle(): void {
    if (!this.current || this.current.kind !== 'file') return;
    this.hold = userTouched(this.hold);
    if (this.audio.paused) void this.audio.play().catch(() => {});
    else this.audio.pause();
  }

  async next(auto = false): Promise<void> {
    if (!this.current || !this.queue.length) return;
    if (auto && this.mode === 'one') {
      this.audio.currentTime = 0;
      void this.audio.play().catch(() => {});
      return;
    }
    const i = this.queue.indexOf(this.current.id);
    const n = this.mode === 'shuffle' ? Math.floor(Math.random() * this.queue.length) : (i + 1) % this.queue.length;
    if (auto && this.mode === 'order' && i === this.queue.length - 1) return; // 顺序播放到最后一首就停
    await this.play(this.queue[n]!);
  }

  async prev(): Promise<void> {
    if (!this.current || !this.queue.length) return;
    if (this.audio.currentTime > 4) {
      this.audio.currentTime = 0;
      return;
    }
    const i = this.queue.indexOf(this.current.id);
    await this.play(this.queue[(i - 1 + this.queue.length) % this.queue.length]!);
  }

  // ---------- 特效用的频谱（4b.2） ----------
  private fxCtx: AudioContext | null = null;
  private fxAn: AnalyserNode | null = null;
  private fxBuf: Uint8Array<ArrayBuffer> | null = null;
  private fxTrying = false;

  /**
   * 接上频谱分析（只给导入的文件用，链接的歌读不到声音）。
   * 一旦接上，声音会经过 AudioContext 再出来；所以先确认 AudioContext 真的在运行（浏览器允许出声）才接，
   * 不然宁可不接、用循环动画，免得歌变成没声音。接过一次就一直用这一条。
   */
  async enableFx(): Promise<boolean> {
    if (this.fxAn) {
      if (this.fxCtx && this.fxCtx.state !== 'running') void this.fxCtx.resume().catch(() => {});
      return true;
    }
    if (this.fxTrying) return false;
    const AC = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
    if (!AC) return false;
    this.fxTrying = true;
    try {
      const ctx: AudioContext = this.fxCtx ?? new AC();
      this.fxCtx = ctx;
      if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 400))]);
      if (ctx.state !== 'running') return false;
      const src = ctx.createMediaElementSource(this.audio);
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.7;
      src.connect(an);
      an.connect(ctx.destination);
      this.fxAn = an;
      this.fxBuf = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
      // 手机上来电、切后台时 AudioContext 可能被暂停：再放的时候叫醒
      this.audio.addEventListener('play', () => void (ctx.state !== 'running' && ctx.resume().catch(() => {})));
      return true;
    } catch {
      return false;
    } finally {
      this.fxTrying = false;
    }
  }

  /** 现在的频谱（0~255）；没接上、不是文件、暂停了都是 null */
  spectrum(): Uint8Array | null {
    if (!this.fxAn || !this.fxBuf || this.current?.kind !== 'file' || this.audio.paused) return null;
    this.fxAn.getByteFrequencyData(this.fxBuf);
    return this.fxBuf;
  }

  stop(): void {
    this.hold = userTouched(this.hold);
    this.audio.pause();
    this.current = null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
    emit();
  }

  /** 资料改了（歌名、歌词）：正在放的也更新 */
  async refresh(id: string): Promise<void> {
    if (this.current?.id === id) this.current = (await getTrack(id)) ?? this.current;
    emit();
  }
}

export const player = new Player();

export function fmtTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/** 备份恢复：歌曲信息和音频，已有同 ID 的跳过 */
export async function restoreTrack(t: Track, blob?: Blob): Promise<boolean> {
  if (await getTrack(t.id)) return false;
  if (blob) await tx(FILES, 'readwrite', s => void s.put({ id: t.id, blob }));
  await saveTrack(t);
  return true;
}
