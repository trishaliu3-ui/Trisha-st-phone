/**
 * 读其他记忆插件的数据（只读，不改它们的东西）。
 * 这里只负责从酒馆收集原始材料；怎么读每个插件见 src/core/memory-adapters.ts 的适配器：
 * 数据库（世界书里的 TavernDB-ACU-… 表格）、柏宝书（globalThis.STBaiBaiBook）、
 * 酒馆自带总结（楼层 extra.memory / extensionPrompts['1_memory']）、
 * 酒馆向量记忆（extensionPrompts['3_vectors'] / ['4_vectors_data_bank']）。
 */
import { MEMORY_ADAPTERS, combineMemory, memoryEventsText, memoryNotesText, type MemoryInfo, type MemoryInput } from '../core/memory-adapters.ts';

export type { MemEvent, MemoryInfo } from '../core/memory-adapters.ts';
export { parseDatabase } from '../core/memory-adapters.ts';

let info: MemoryInfo = { events: [], roles: [], plans: [], notes: [], sources: [] };

export function memoryInfo(): MemoryInfo {
  return info;
}

function stCtx(): any {
  try {
    return (globalThis as any).SillyTavern?.getContext?.() ?? null;
  } catch {
    return null;
  }
}

/** 柏宝书：快照和历史先 await 好，交给适配器 */
async function readBaiBai(): Promise<MemoryInput['baibai']> {
  const api = (globalThis as any).STBaiBaiBook;
  if (!api?.getSnapshot) return null;
  let snapshot: unknown;
  let history: unknown;
  try {
    snapshot = await api.getSnapshot();
  } catch {
    /* 接口不同或还没就绪 */
  }
  try {
    history = (await api.getInjectedHistory?.()) ?? (await api.getHistory?.({}));
  } catch {
    /* 同上 */
  }
  return { snapshot, history };
}

/** 酒馆所有扩展注入：键 → 文字 */
export function extensionPromptTexts(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const prompts = stCtx()?.extensionPrompts ?? {};
    for (const [k, p] of Object.entries(prompts)) {
      const v = String((p as any)?.value ?? '').trim();
      if (v) out[k] = v;
    }
  } catch {
    /* 读不到就当没有 */
  }
  return out;
}

/** 酒馆“总结”扩展：最新一份存在倒数第二楼往前最近的 extra.memory 里（和酒馆自己的找法一样） */
function chatSummary(): string {
  try {
    const chat: any[] = stCtx()?.chat ?? [];
    for (let i = chat.length - 2; i >= 0; i--) {
      const m = chat[i]?.extra?.memory;
      if (typeof m === 'string' && m.trim()) return m;
    }
  } catch {
    /* 同上 */
  }
  return '';
}

/** 重新读一遍（聊天切换、正文更新、记忆插件通知更新时） */
export async function refreshMemory(entries: { title: string; content: string }[]): Promise<void> {
  const input: MemoryInput = { lore: entries, prompts: extensionPromptTexts(), chatSummary: chatSummary(), baibai: await readBaiBai() };
  info = combineMemory(input);
}

/** 给模型看的记忆：按时间从新到旧，每条标“多久以前”，最近的在前 */
export function memoryText(now: number | null, limit = 2400): string {
  return memoryEventsText(info, now, limit);
}

/**
 * 整段原文的记忆（酒馆自带总结、向量记忆）：现读现拼，因为向量记忆每次生成都会换。
 * 只跑不需要等待的适配器（不含柏宝书），很快。
 */
export function memoryNotes(limit = 1500, each = 1200): string[] {
  const input: MemoryInput = { lore: [], prompts: extensionPromptTexts(), chatSummary: chatSummary() };
  const live = combineMemory(input, MEMORY_ADAPTERS.filter(a => a.promptKeys?.length));
  return memoryNotesText(live, limit, each);
}

/** 记忆插件通知数据变了：回调（柏宝书会在 window 上发 st-baibai-book:changed） */
export function onMemoryChange(fn: () => void): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const h = () => {
    clearTimeout(t);
    t = setTimeout(fn, 800);
  };
  window.addEventListener('st-baibai-book:changed', h);
  window.addEventListener('st-baibai-book:ready', h);
  return () => {
    window.removeEventListener('st-baibai-book:changed', h);
    window.removeEventListener('st-baibai-book:ready', h);
  };
}
