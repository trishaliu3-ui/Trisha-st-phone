/**
 * 5.0c 兼容检查：从酒馆收集材料，交给 core/compat.ts 判断。
 * 只读，不改任何插件的东西；哪样读不到就当没有。
 */
import { compatCheck, unknownTags, type CompatItem } from '../core/compat.ts';
import { countTraits } from '../core/lore-adapters.ts';
import { claimedPromptKeys } from '../core/memory-adapters.ts';
import { detectPreset } from '../core/preset-adapters.ts';
import { extensionPromptTexts, memoryInfo } from './memory.ts';
import { INJECT_KEY, bubbleRenderer, cachedLoreEntries, ctxChat, mvuData, refreshLoreMemory } from './st.ts';

/** 最近几楼模型写的正文原文（没洗过的） */
function recentRaw(count = 8): string[] {
  const out: string[] = [];
  try {
    const chat = ctxChat() as any[];
    for (let i = chat.length - 1; i >= 0 && out.length < count; i--) {
      const m = chat[i];
      if (!m || m.is_user || m.is_system) continue;
      const t = String(m.mes ?? '');
      if (t.trim()) out.push(t);
    }
  } catch {
    /* 读不到就当没有 */
  }
  return out;
}

/** 现在的检查结果（世界书用上一次读到的，不用等）。问题报告直接用它。 */
export function compatNow(): CompatItem[] {
  const g = globalThis as any;
  const texts = recentRaw();
  let hasData = false;
  try {
    const last = (ctxChat() as unknown[]).length - 1;
    hasData = last >= 0 && !!mvuData(last);
  } catch {
    hasData = false;
  }
  return compatCheck({
    tavernHelper: !!g.TavernHelper,
    mvu: { present: !!(g.Mvu ?? g.mvu), hasData },
    bubble: bubbleRenderer(),
    baibai: !!g.STBaiBaiBook,
    memorySources: memoryInfo().sources,
    lore: countTraits(cachedLoreEntries()),
    preset: detectPreset(texts),
    unknownTags: unknownTags(texts),
    promptKeys: Object.keys(extensionPromptTexts()),
    claimedKeys: [...claimedPromptKeys(), INJECT_KEY],
  });
}

/** 重新读一遍世界书和记忆再检查（兼容检查页“重新检查”） */
export async function runCompatCheck(): Promise<CompatItem[]> {
  try {
    await refreshLoreMemory();
  } catch {
    /* 读不到就用上一次的 */
  }
  return compatNow();
}
