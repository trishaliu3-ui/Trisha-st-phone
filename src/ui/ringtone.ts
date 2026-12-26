/**
 * 来电铃声：用 Web Audio 现合成的两声轻响，隔两秒一次，自己写的音色，不用别人的铃声文件。
 * 浏览器没允许出声（还没点过页面）时就不响，不报错。
 */
export function startRingtone(): () => void {
  const AC = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
  if (!AC) return () => {};
  let ctx: AudioContext;
  try {
    ctx = new AC();
  } catch {
    return () => {};
  }
  void ctx.resume?.().catch?.(() => {});
  const ding = (at: number, freq: number) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.07, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0008, at + 0.38);
    o.connect(g).connect(ctx.destination);
    o.start(at);
    o.stop(at + 0.4);
  };
  const ring = () => {
    if (ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.02;
    ding(t, 880);
    ding(t + 0.22, 1175);
  };
  ring();
  const timer = setInterval(ring, 2000);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    void ctx.close?.().catch?.(() => {});
  };
}

/** 提示音共用一个 AudioContext（浏览器对同时开着的个数有限制） */
let chimeCtx: AudioContext | null = null;
/** 提示音被叫了几次（模拟测试看有没有响） */
export let chimeCount = 0;

/**
 * 新消息提示音（4b.4）：现合成的一声短“叮”（两个音叠在一起，约 0.35 秒），自己写的音色。
 * 浏览器没允许出声时就不响，不报错。
 */
export function playChime(): void {
  const AC = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
  if (!AC) return;
  try {
    chimeCtx ??= new AC() as AudioContext;
  } catch {
    return;
  }
  const ctx = chimeCtx;
  chimeCount += 1;
  (globalThis as any).__spChimes = chimeCount;
  const go = () => {
    if (ctx.state !== 'running') return;
    const at = ctx.currentTime + 0.02;
    for (const [freq, delay, peak] of [[1318.5, 0, 0.05], [1975.5, 0.06, 0.03]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0, at + delay);
      g.gain.linearRampToValueAtTime(peak, at + delay + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0006, at + delay + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(at + delay);
      o.stop(at + delay + 0.32);
    }
  };
  if (ctx.state === 'running') go();
  else void ctx.resume?.().then(go, () => {});
}
