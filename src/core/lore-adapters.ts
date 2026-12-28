/**
 * 5.0b 世界书写法适配层（纯逻辑，不碰酒馆）。
 *
 * 世界书有很多种写法，小手机读之前先认一认：
 * - 认“这是什么条目”（classifyLore）：设定 / 输出格式和美化 / 记忆和纪要 / 聊天气泡格式 / MVU 变量。
 *   只有“设定”拿来读人物；“记忆”交给记忆适配层；其他的跳过。
 * - 洗“条目里的模板写法”（cleanLore）：EJS 或酒馆助手提示词模板（<% %>、@@ 开头的装饰行）、
 *   酒馆宏（{{user}}、{{char}}、{{getvar::…}}、{{random::…}}、{{// 注释}}），洗成人能读的设定原文。
 * 一个条目多人的写法由 lore-slice.ts 的 sliceFor 按人切段，这里只登记。
 * 以后遇到新写法，只在 LORE_ADAPTERS 里加一个适配器。
 */

export type LoreKind = 'setting' | 'format' | 'memory' | 'bubble' | 'mvu';

export interface LoreLike {
  title: string;
  keys?: string[];
  content: string;
  /** 常驻条目（酒馆“蓝灯”），不靠关键词触发 */
  constant?: boolean;
}

export interface LoreAdapter {
  id: string;
  label: string;
  /** 这个写法出现在条目里没有 */
  detect(e: LoreLike): boolean;
  /** 认出来以后条目算什么；不给就不改变分类（例如模板写法：洗干净照样是设定） */
  kind?: LoreKind;
}

export const BUBBLE_RE = /聊天气泡|线上聊天|气泡|手机聊天格式|线上消息/;

const EJS_RE = /<%[\s\S]*?%>/;
const DECOR_RE = /^\s*@@[\w-]+/m;
const MACRO_RE = /\{\{[^{}]*\}\}/;

/** 数据库插件的表格条目：除了导出的纪要、重要角色表，都是它自己用的 */
const isDatabaseTable = (e: LoreLike) => /^TavernDB-ACU-(?!CustomExport-(?:纪要|重要角色表)-\d)/i.test(e.title);

/** 记忆 / 总结条目（例如数据库插件导出的“纪要”） */
const isMemory = (e: LoreLike) => /纪要|总结|摘要|summary|记忆|回忆录|重要角色表/i.test(e.title) && !/索引|包裹|表头|Wrapper|Config|ReadableDataTable/i.test(e.title);

/** MVU 变量：初始值（[initvar]）、更新规则、变量列表，都写给模型改变量用，不是设定 */
const isMvu = (e: LoreLike) =>
  /\[\s*(?:initvar|init_?var|mvu[_\s-]?update|mvu)\s*\]|变量(?:初始化|更新|输出|列表|规则)|InitVar|UpdateVariable/i.test(e.title) ||
  /^\s*<(?:initvar|UpdateVariable|status_current_variables?)>/i.test(e.content) ||
  /^\s*(?:stat_data\s*:|\{\s*"stat_data")/.test(e.content) ||
  /_\.set\(\s*['"][^'"]+['"]\s*,/.test(e.content);

/** 输出格式、状态栏、美化之类 */
const isFormat = (e: LoreLike) => {
  if (/聊天气泡|状态栏|表情包|输出格式|格式|美化|前端|正则|regex|status/i.test(e.title)) return true;
  const head = e.content.slice(0, 300);
  return /^\s*<\w*(?:format|status|library|style)\w*>/i.test(head) || /输出格式|必须严格遵循|每次(?:正文|回复)(?:结束后|末尾)/.test(head);
};

/** 先后有讲究：前面的先认 */
export const LORE_ADAPTERS: LoreAdapter[] = [
  { id: 'database-table', label: '数据库插件的表格', kind: 'format', detect: isDatabaseTable },
  { id: 'mvu-vars', label: 'MVU 变量写在世界书', kind: 'mvu', detect: isMvu },
  { id: 'bubble', label: '聊天气泡格式', kind: 'bubble', detect: e => BUBBLE_RE.test(e.title) },
  { id: 'format', label: '输出格式 / 状态栏 / 美化', kind: 'format', detect: isFormat },
  { id: 'memory', label: '记忆 / 纪要 / 总结', kind: 'memory', detect: isMemory },
  { id: 'ejs-template', label: 'EJS / 酒馆助手提示词模板', detect: e => EJS_RE.test(e.content) || DECOR_RE.test(e.content) },
  { id: 'st-macro', label: '酒馆宏（{{user}}、{{getvar}} 等）', detect: e => MACRO_RE.test(e.content) },
  { id: 'constant', label: '常驻条目', detect: e => !!e.constant },
  // 一个条目写好几个人：sliceFor 按人切段（读人物时才知道是不是多人，这里粗认：有两个以上的“名字：”小标题）
  { id: 'multi-person', label: '一个条目写好几个人', detect: e => (e.content.match(/^\s*(?:[#【\[]\s*)?[\p{Script=Han}A-Za-z·]{2,8}(?:\s*[】\]])?\s*[:：]?\s*$/gmu) ?? []).length >= 2 },
];

/** 条目算什么。洗模板后什么都不剩（只有代码）的也算格式。 */
export function classifyLore(e: LoreLike): LoreKind {
  for (const a of LORE_ADAPTERS) if (a.kind && a.detect(e)) return a.kind;
  if ((EJS_RE.test(e.content) || DECOR_RE.test(e.content)) && cleanLore(e.content).replace(/\s+/g, '').length < 8) return 'format';
  return 'setting';
}

export interface MacroNames {
  user?: string;
  char?: string;
}

/**
 * 洗掉模板写法，只留人能读的设定原文。
 * EJS 的分支没法真的执行，所以各个分支的文字都留下（只去掉代码），宁可多一点也不丢设定。
 */
export function cleanLore(content: string, names: MacroNames = {}): string {
  if (!EJS_RE.test(content) && !DECOR_RE.test(content) && !MACRO_RE.test(content)) return content;
  let t = content
    // EJS：注释、输出、控制代码
    .replace(/<%#[\s\S]*?%>/g, '')
    .replace(/<%[=-][\s\S]*?%>/g, '')
    .replace(/<%_?[\s\S]*?_?%>/g, '')
    // 酒馆助手提示词模板的装饰行：@@generate、@@preprocessing 等
    .replace(/^\s*@@[\w-]+.*$/gm, '')
    // 酒馆宏
    .replace(/\{\{\/\/[\s\S]*?\}\}/g, '')
    .replace(/\{\{\s*user\s*\}\}/gi, names.user || '用户')
    .replace(/\{\{\s*char\s*\}\}/gi, names.char || '角色')
    .replace(/\{\{\s*(?:random|pick)\s*::([^:{}]*)(?:::[^{}]*)?\}\}/gi, '$1')
    .replace(/\{\{\s*(?:random|pick)\s*:([^,{}]*)(?:,[^{}]*)?\}\}/gi, '$1')
    .replace(/\{\{[^{}]*\}\}/g, '');
  // 代码去掉后留下的空行收一收
  t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

/** 兼容检查用：这些条目里出现了哪些写法，各几条 */
export function detectLore(entries: LoreLike[]): { id: string; label: string; count: number }[] {
  return LORE_ADAPTERS.map(a => ({ id: a.id, label: a.label, count: entries.filter(e => a.detect(e)).length })).filter(x => x.count > 0);
}

/** 一个条目（洗之前的原文）有哪些写法，存进 LoreEntry.traits，兼容检查用 */
export function loreTraits(e: LoreLike): string[] {
  return LORE_ADAPTERS.filter(a => a.detect(e)).map(a => a.id);
}

/** 按 traits 数一数每个写法几条，顺序和 LORE_ADAPTERS 一样 */
export function countTraits(list: { traits?: string[] }[]): { id: string; label: string; count: number }[] {
  return LORE_ADAPTERS.map(a => ({ id: a.id, label: a.label, count: list.filter(e => e.traits?.includes(a.id)).length })).filter(x => x.count > 0);
}
