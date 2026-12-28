/**
 * 5.1 有没有别的东西在画正文里的聊天气泡（纯逻辑，从 host/st.ts 搬来，行为不变）：
 * 世界书里的气泡格式条目、酒馆正则、酒馆助手脚本里名字带“气泡”的。
 * 有的话返回它的名字，小手机就不在正文里重复画。
 */
import { BUBBLE_RE } from './lore-adapters.ts';

export function findBubbleRenderer(bubbleLoreTitles: string[], extensionSettings: unknown): string | null {
  if (bubbleLoreTitles.length) return `世界书「${bubbleLoreTitles[0]}」`;
  const es = (extensionSettings && typeof extensionSettings === 'object' ? extensionSettings : {}) as Record<string, unknown>;
  const regex = Array.isArray(es.regex) ? (es.regex as { scriptName?: string; disabled?: boolean }[]) : [];
  const r = regex.find(x => x && !x.disabled && BUBBLE_RE.test(x.scriptName ?? ''));
  if (r) return `正则「${r.scriptName}」`;
  // 酒馆助手脚本：不知道确切的存法，按名字一层层找（最多 5 层）
  const seen = new Set<unknown>();
  const walk = (o: unknown, depth: number): string | null => {
    if (!o || typeof o !== 'object' || depth > 5 || seen.has(o)) return null;
    seen.add(o);
    const rec = o as Record<string, unknown>;
    if (typeof rec.name === 'string' && BUBBLE_RE.test(rec.name) && rec.enabled !== false && ('content' in rec || 'type' in rec)) return rec.name;
    for (const v of Array.isArray(o) ? o : Object.values(rec)) {
      const hit = walk(v, depth + 1);
      if (hit) return hit;
    }
    return null;
  };
  for (const k of Object.keys(es)) {
    if (!/tavern|helper|script|th_/i.test(k)) continue;
    const hit = walk(es[k], 0);
    if (hit) return `脚本「${hit}」`;
  }
  return null;
}
