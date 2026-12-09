/** 用量统计：每天每个功能调用了几次模型、来回多少字；可以给每个功能设每天的上限 */
export interface UsageDay {
  [feature: string]: { calls: number; chars: number };
}
export interface UsageData {
  days: Record<string, UsageDay>;
}

export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function recordUsage(u: UsageData, feature: string, chars: number, now = new Date()): void {
  const k = dayKey(now);
  u.days ??= {};
  const day = (u.days[k] ??= {});
  const f = (day[feature] ??= { calls: 0, chars: 0 });
  f.calls += 1;
  f.chars += Math.max(0, Math.round(chars));
  // 只留最近 30 天
  const keys = Object.keys(u.days).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - 30))) delete u.days[old];
}

export function usageOn(u: UsageData | undefined, feature: string, now = new Date()): { calls: number; chars: number } {
  return u?.days?.[dayKey(now)]?.[feature] ?? { calls: 0, chars: 0 };
}

/** 最近 n 天合计 */
export function usageRecent(u: UsageData | undefined, n = 7, now = new Date()): { calls: number; chars: number } {
  let calls = 0;
  let chars = 0;
  for (let i = 0; i < n; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    for (const f of Object.values(u?.days?.[dayKey(d)] ?? {})) {
      calls += f.calls;
      chars += f.chars;
    }
  }
  return { calls, chars };
}

/** 超过上限时返回提示 */
export function overLimit(u: UsageData | undefined, limits: Record<string, number> | undefined, feature: string, label: string, now = new Date()): string | null {
  const max = limits?.[feature] ?? 0;
  if (!max) return null;
  const n = usageOn(u, feature, now).calls;
  return n >= max ? `今天「${label}」已经调用了 ${n} 次，到了你设的上限（设置 → 模型与用量 → 用量）` : null;
}

export function fmtChars(n: number): string {
  return n >= 10000 ? `${(n / 10000).toFixed(1)} 万字` : n >= 1000 ? `${(n / 1000).toFixed(1)} 千字` : `${n} 字`;
}
