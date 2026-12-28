/**
 * 5.0c 兼容检查（纯逻辑）：把 host 收集到的“现在装了什么、正文和世界书里有什么写法”，
 * 整理成一张给人看的表：已适配 / 部分适配 / 没认出。没认出的提示导出问题报告。
 *
 * 认得的写法来自三个适配层：memory-adapters（记忆插件）、lore-adapters（世界书写法）、preset-adapters（预设特征）。
 * 这里不认新东西，只判断“认出来的处理到什么程度”和“有什么是谁都没认出来的”。
 */

import { isDroppedTag } from './storytext.ts';

export type CompatLevel = 'ok' | 'partial' | 'unknown';

export interface CompatItem {
  group: '插件' | '记忆' | '世界书' | '预设' | '其他扩展注入';
  /** 稳定的 id（报告、测试用） */
  id: string;
  label: string;
  level: CompatLevel;
  /** 小手机怎么处理它，或者为什么只适配了一部分 */
  note: string;
  /** 出现了几次（条目数、楼层数），没有就不写 */
  count?: number;
}

export interface CompatInput {
  tavernHelper: boolean;
  /** MVU：装了没有、这一楼有没有变量 */
  mvu: { present: boolean; hasData: boolean };
  /** 别的东西在画正文里的聊天气泡（bubbleRenderer 的结果） */
  bubble: string | null;
  /** 柏宝书装了没有 */
  baibai: boolean;
  /** 记忆适配器读到东西的（combineMemory().sources） */
  memorySources: string[];
  /** 世界书：每个写法几条（按条目原文认，见 lore-adapters 的 loreTraits） */
  lore: { id: string; label: string; count: number }[];
  /** 最近几楼正文里的预设写法（detectPreset） */
  preset: { id: string; label: string; handling: string; count: number }[];
  /** 最近几楼正文里谁都没认出来的标签（unknownTags） */
  unknownTags: { name: string; count: number }[];
  /** 酒馆 extensionPrompts 里有内容的键 */
  promptKeys: string[];
  /** 记忆适配器认领的键、小手机自己的键 */
  claimedKeys: string[];
}

export const LEVEL_TEXT: Record<CompatLevel, string> = { ok: '已适配', partial: '部分适配', unknown: '没认出' };

/** 世界书写法：小手机怎么处理；部分适配的单独说为什么 */
const LORE_NOTE: Record<string, { level: CompatLevel; note: string }> = {
  'database-table': { level: 'ok', note: '表格本身跳过，纪要和重要角色表交给记忆读取' },
  'mvu-vars': { level: 'ok', note: '不当设定读；变量从楼层里读' },
  bubble: { level: 'ok', note: '不当设定读；正文里不重复画气泡' },
  format: { level: 'ok', note: '不当设定读' },
  memory: { level: 'ok', note: '当记忆读，按时间整理' },
  'ejs-template': { level: 'partial', note: '代码洗掉、设定文字留下；条件分支没真的执行，几个分支的文字都会留下' },
  'st-macro': { level: 'ok', note: '{{user}}、{{char}} 换成名字，{{random}} 取第一个，其余去掉' },
  constant: { level: 'ok', note: '照普通条目读（读人物时按名字找）' },
  'multi-person': { level: 'ok', note: '读某个人时只切他那一段' },
};

/** 酒馆自己的注入键：认得，内容照原样带给小手机的模型 */
const KNOWN_KEYS: [RegExp, string][] = [
  [/^2_floating_prompt$/, '作者注释'],
  [/^depth_prompt/i, '角色卡深度提示'],
  [/^customDepthWI/i, '世界书按深度插入的条目'],
  [/^PERSONA_DESCRIPTION$/i, '用户人设'],
];

function knownKey(key: string): string | null {
  for (const [re, label] of KNOWN_KEYS) if (re.test(key)) return label;
  return null;
}

export function compatCheck(input: CompatInput): CompatItem[] {
  const items: CompatItem[] = [];
  // ---------- 插件 ----------
  if (input.tavernHelper) items.push({ group: '插件', id: 'tavern-helper', label: '酒馆助手', level: 'ok', note: '用它读楼层变量、认脚本里的聊天气泡' });
  if (input.mvu.present || input.mvu.hasData) {
    items.push(
      input.mvu.hasData
        ? { group: '插件', id: 'mvu', label: 'MVU 变量', level: 'ok', note: '从变量里读时间、地点、天气（设置里可以指定变量路径）' }
        : { group: '插件', id: 'mvu', label: 'MVU 变量', level: 'partial', note: '装了，但最新一楼还没有变量（stat_data），时间地点先从正文读' },
    );
  }
  if (input.bubble) items.push({ group: '插件', id: 'bubble', label: `聊天气泡：${input.bubble}`, level: 'ok', note: '它画正文里的气泡，小手机就不重复画，只把消息收进手机' });
  // ---------- 记忆 ----------
  const src = new Set(input.memorySources);
  for (const s of input.memorySources) items.push({ group: '记忆', id: `mem-${s}`, label: s, level: 'ok', note: '读到了，整理后给小手机的模型（只读，不改它的数据）' });
  if (input.baibai && !src.has('柏宝书')) items.push({ group: '记忆', id: 'mem-柏宝书', label: '柏宝书', level: 'partial', note: '装了，但还没读到内容（刚打开聊天、还没生成过，或者它的接口变了）' });
  const dbLore = input.lore.find(l => l.id === 'database-table');
  if (dbLore && !src.has('数据库')) items.push({ group: '记忆', id: 'mem-数据库', label: '数据库', level: 'partial', note: '世界书里有它的表格，但没读出纪要和时间（表格还空着，或者表头改过）' });
  // ---------- 世界书 ----------
  for (const l of input.lore) {
    const n = LORE_NOTE[l.id] ?? { level: 'ok' as CompatLevel, note: '' };
    items.push({ group: '世界书', id: `lore-${l.id}`, label: l.label, level: n.level, note: n.note, count: l.count });
  }
  // ---------- 预设 ----------
  for (const p of input.preset) items.push({ group: '预设', id: `preset-${p.id}`, label: p.label, level: 'ok', note: p.handling, count: p.count });
  for (const t of input.unknownTags)
    items.push({ group: '预设', id: `tag-${t.name}`, label: `<${t.name}> 标签`, level: 'unknown', note: '没认出这是正文还是面板，里面的字会当正文读；如果它是状态栏或思考，请导出问题报告', count: t.count });
  // ---------- 其他扩展注入 ----------
  const claimed = new Set(input.claimedKeys);
  for (const k of input.promptKeys) {
    if (claimed.has(k)) continue;
    const label = knownKey(k);
    items.push(
      label
        ? { group: '其他扩展注入', id: `key-${k}`, label, level: 'ok', note: '照原样带给小手机的模型' }
        : { group: '其他扩展注入', id: `key-${k}`, label: `「${k}」`, level: 'unknown', note: '不知道是哪个插件，内容照原样带上（可能重复或太长）；请导出问题报告' },
    );
  }
  return items;
}

/** 一句话总结 */
export function compatSummary(items: CompatItem[]): { ok: number; partial: number; unknown: number; text: string } {
  const c = { ok: 0, partial: 0, unknown: 0 };
  for (const i of items) c[i.level]++;
  const text = !items.length
    ? '没发现需要特别适配的插件和写法，用默认方式读'
    : c.unknown
      ? `有 ${c.unknown} 项没认出，可以导出问题报告发给开发者`
      : c.partial
        ? `都认出来了，其中 ${c.partial} 项只适配了一部分`
        : '认出来的都适配了';
  return { ...c, text };
}

/** HTML 里常见、本来就是排版用的标签 */
const PLAIN_TAGS = new Set(['content', 'span', 'p', 'br', 'b', 'i', 'u', 's', 'em', 'strong', 'font', 'center', 'div', 'small', 'big', 'sup', 'sub', 'q', 'blockquote', 'pre', 'code', 'ruby', 'rt', 'rp', 'del', 'ins', 'mark', 'a', 'img', 'summary', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'tr', 'td', 'th', 'thead', 'tbody', 'hr', 'style', 'script']);

/** 最近几楼正文里成对出现、清洗认不得的标签（例如某个预设自己的面板 <xxx>…</xxx>） */
export function unknownTags(texts: string[], limit = 6): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of texts) {
    const seen = new Set<string>();
    // 代码块里的不算（美化网页另有适配器）
    const body = t.replace(/```[\s\S]*?```/g, '');
    for (const m of body.matchAll(/<([A-Za-z_][\w-]*)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/g)) {
      const name = m[1]!.toLowerCase();
      if (PLAIN_TAGS.has(name) || isDroppedTag(name) || seen.has(name)) continue;
      seen.add(name);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
}
