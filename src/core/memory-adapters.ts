/**
 * 5.0b 记忆插件适配层（纯逻辑，不碰酒馆）。
 *
 * 每个记忆插件是一个小适配器：拿到 host 先收集好的原始材料（MemoryInput），
 * 整理成同一种样子（MemoryPart）：现在的时间地点、带时间的近期大事、每个人的关系、
 * 还没了结的计划，和一段段原文（notes）。以后支持新的插件，只加一个适配器放进 MEMORY_ADAPTERS。
 *
 * 读不到、格式变了：这个适配器给 null（或抛错被 combineMemory 接住），其他照常。
 */
import { agoText, parseStoryTime } from './clock.ts';

export interface MemEvent {
  /** 剧情时间（分钟），读不出就没有 */
  at?: number;
  /** 原文时间 */
  when?: string;
  text: string;
}

export interface MemNote {
  /** 来源说明，例如“酒馆自带总结” */
  label: string;
  text: string;
}

export interface MemoryInfo {
  /** 现在的剧情时间原文和地点 */
  time?: string;
  place?: string;
  events: MemEvent[];
  /** 名字 → 关系描述 */
  roles: { name: string; text: string; src: string }[];
  /** 还没了结的计划、约定 */
  plans: string[];
  /** 整段原文（酒馆自带总结、向量记忆召回的片段等） */
  notes: MemNote[];
  /** 读到东西的适配器名字（给模型看的来源、兼容检查用） */
  sources: string[];
}

export type MemoryPart = Partial<Omit<MemoryInfo, 'sources'>>;

/** host 收集好的原始材料。哪样读不到就不填。 */
export interface MemoryInput {
  /** 世界书条目（所有启用的） */
  lore: { title: string; content: string }[];
  /** 酒馆 extensionPrompts：键 → 文字 */
  prompts: Record<string, string>;
  /** 酒馆自带“总结”扩展存在聊天楼层 extra.memory 里的最新一份 */
  chatSummary?: string;
  /** 柏宝书 globalThis.STBaiBaiBook 的快照和历史（host 先 await 好） */
  baibai?: { snapshot?: unknown; history?: unknown } | null;
}

export interface MemoryAdapter {
  id: string;
  /** 给人看的名字 */
  label: string;
  /** 它在 extensionPrompts 里占用的键：通用读取时跳过，免得重复 */
  promptKeys?: string[];
  read(input: MemoryInput): MemoryPart | null;
}

const hasAny = (p: MemoryPart | null | undefined): boolean =>
  !!p && !!(p.time || p.place || p.events?.length || p.roles?.length || p.plans?.length || p.notes?.length);

// ---------- 数据库（龙血玄黄·数据库 / shujuku）：写在世界书里的表格条目 TavernDB-ACU-… ----------

/** markdown 表格 → 行（每行是单元格数组），表头单独给出 */
function tables(text: string): { title: string; head: string[]; rows: string[][] }[] {
  const out: { title: string; head: string[]; rows: string[][] }[] = [];
  let cur: { title: string; head: string[]; rows: string[][] } | null = null;
  let title = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^#+\s/.test(line)) {
      title = line.replace(/^#+\s*/, '');
      cur = null;
      continue;
    }
    if (!line.startsWith('|')) {
      cur = null;
      continue;
    }
    const cells = line.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    if (cells.every(c => /^:?-{2,}:?$/.test(c))) continue;
    if (!cur) {
      cur = { title, head: cells, rows: [] };
      out.push(cur);
    } else cur.rows.push(cells);
  }
  return out;
}

const TIME_CELL = /\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}/;

/** 数据库插件写在世界书里的条目：纪要（带时间段）、重要角色表（人际关系）、全局数据表（当前时间、地点） */
export function parseDatabase(entries: { title: string; content: string }[]): MemoryPart {
  const res: MemoryPart = { events: [], roles: [] };
  const acu = entries.filter(e => /^TavernDB-ACU/i.test(e.title));
  if (!acu.length) return res;
  for (const e of acu.filter(x => /ReadableDataTable/i.test(x.title))) {
    for (const t of tables(e.content)) {
      const ti = t.head.findIndex(h => /当前时间/.test(h));
      const pi = t.head.findIndex(h => /当前详细地点|当前地点|地点/.test(h));
      const row = t.rows[0];
      if (row && ti >= 0 && row[ti]) res.time = row[ti];
      if (row && pi >= 0 && row[pi]) res.place = row[pi];
    }
  }
  // 纪要：| 编号 | 时间段 | 摘要 | 对白 |
  for (const e of acu.filter(x => /纪要-\d+$/.test(x.title))) {
    for (const line of e.content.split('\n')) {
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      if (cells.length < 3) continue;
      const ti = cells.findIndex(c => TIME_CELL.test(c));
      // 时间后面那一格是摘要；没有时间列就取最长的一格
      const text = (ti >= 0 && cells[ti + 1] ? cells[ti + 1] : cells.filter(c => !/^AM\d+$/i.test(c)).sort((a, b) => b.length - a.length)[0]) ?? '';
      if (!text) continue;
      const when = ti >= 0 ? cells[ti]! : undefined;
      const at = when ? (parseStoryTime(when.split(/[~～至]/)[0]!, null) ?? undefined) : undefined;
      res.events!.push({ text: text.slice(0, 300), ...(when ? { when } : {}), ...(at !== undefined ? { at } : {}) });
    }
  }
  // 重要角色表：表头在“-表头”条目里，每个人一条
  const headEntry = acu.find(x => /重要角色表-表头/.test(x.title));
  const head = headEntry ? (tables(headEntry.content)[0]?.head ?? []) : [];
  const ni = head.findIndex(h => /姓名|名字/.test(h));
  const ri = head.findIndex(h => /人际关系|关系/.test(h));
  if (ni >= 0 && ri >= 0)
    for (const e of acu.filter(x => /重要角色表-\d+$/.test(x.title))) {
      const cells = e.content.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      if (cells[ni] && cells[ri]) res.roles!.push({ name: cells[ni]!, text: cells[ri]!.slice(0, 120), src: '数据库' });
    }
  return res;
}

// ---------- 柏宝书（ST-BaiBai-Book）：只读接口 globalThis.STBaiBaiBook ----------

const str = (v: unknown): string =>
  typeof v === 'string' ? v : v && typeof v === 'object' ? String((v as any).text ?? (v as any).label ?? (v as any).value ?? '') : v == null ? '' : String(v);

/** 柏宝书的快照（getSnapshot）和历史（getInjectedHistory / getHistory）→ 时间地点、好感、计划、带相对时间的摘要 */
export function parseBaiBai(snap: any, hist: any): MemoryPart {
  const res: MemoryPart = { events: [], roles: [], plans: [] };
  if (snap && typeof snap === 'object') {
    const st = snap.state ?? {};
    const time = str(st.time);
    if (time) res.time = time;
    const place = str(st.place ?? st.location ?? st.scene);
    if (place) res.place = place;
    const npcs: any[] = Array.isArray(snap.npcs) ? snap.npcs : snap.npcs && typeof snap.npcs === 'object' ? Object.values(snap.npcs) : [];
    for (const n of npcs) {
      const name = str(n?.name ?? n?.names?.[0]);
      if (!name) continue;
      const inner = n?.affinityInner;
      const outer = n?.affinityOuter;
      const sign = (v: unknown) => (typeof v === 'number' ? (v > 0 ? `+${v}` : String(v)) : '未知');
      const parts = [inner != null || outer != null ? `表面好感 ${sign(outer)}，内心好感 ${sign(inner)}（-2~+2）` : '', str(n?.affinityNote ?? n?.relation)].filter(Boolean);
      if (parts.length) res.roles!.push({ name, text: parts.join('；').slice(0, 120), src: '柏宝书' });
    }
    const plans: any[] = Array.isArray(snap.plans) ? snap.plans : [];
    for (const p of plans) {
      if (p?.done || p?.resolved || /了结|完成|核销/.test(str(p?.status))) continue;
      const t = str(p?.text ?? p?.title ?? p?.content ?? p);
      if (t) res.plans!.push(t.slice(0, 80));
    }
  }
  const nodes: any[] = Array.isArray(hist) ? hist : Array.isArray(hist?.nodes) ? hist.nodes : Array.isArray(hist?.items) ? hist.items : [];
  for (const n of nodes.slice(-30)) {
    const text = str(n?.summary ?? n?.content ?? n?.text);
    if (!text) continue;
    const when = str(n?.time ?? n?.storyTime);
    const at = when ? (parseStoryTime(when, null) ?? undefined) : undefined;
    res.events!.push({ text: text.slice(0, 300), ...(n?.relativeText ? { when: str(n.relativeText) } : when ? { when } : {}), ...(at !== undefined ? { at } : {}) });
  }
  return res;
}

// ---------- 酒馆自带：总结（memory 扩展）、向量记忆（vectors 扩展） ----------

/** 酒馆“总结”扩展注入时套的模板，常见的是 [Summary: …]；去掉外壳只留内容 */
export function unwrapSummary(v: string): string {
  const t = v.trim();
  const m = /^\[\s*(?:summary|总结|摘要)\s*[:：]\s*([\s\S]*?)\s*\]$/i.exec(t);
  return (m ? m[1]! : t).trim();
}

/** 酒馆向量记忆注入时套的模板（默认 Past events:\n…）；去掉开头那行说明 */
export function unwrapVectors(v: string): string {
  return v
    .trim()
    .replace(/^(?:past events|相关(?:的)?(?:往事|记忆)|过去的事)\s*[:：]\s*/i, '')
    .trim();
}

export const MEMORY_ADAPTERS: MemoryAdapter[] = [
  {
    id: 'database',
    label: '数据库',
    read: input => parseDatabase(input.lore),
  },
  {
    id: 'baibai',
    label: '柏宝书',
    read: input => (input.baibai ? parseBaiBai(input.baibai.snapshot, input.baibai.history) : null),
  },
  {
    id: 'st-summary',
    label: '酒馆自带总结',
    promptKeys: ['1_memory'],
    read: input => {
      // 楼层里存的最新一份优先（切聊天后也在）；没有就用正在注入的那份
      const text = unwrapSummary(input.chatSummary || input.prompts['1_memory'] || '');
      return text ? { notes: [{ label: '酒馆自带总结', text }] } : null;
    },
  },
  {
    id: 'st-vectors',
    label: '酒馆向量记忆',
    promptKeys: ['3_vectors', '4_vectors_data_bank'],
    read: input => {
      const notes: MemNote[] = [];
      const chat = unwrapVectors(input.prompts['3_vectors'] || '');
      if (chat) notes.push({ label: '酒馆向量记忆（召回的旧楼层）', text: chat });
      const bank = (input.prompts['4_vectors_data_bank'] || '').trim();
      if (bank) notes.push({ label: '酒馆资料库', text: bank });
      return notes.length ? { notes } : null;
    },
  },
];

/** 所有适配器占用的 extensionPrompts 键 */
export function claimedPromptKeys(adapters: MemoryAdapter[] = MEMORY_ADAPTERS): Set<string> {
  return new Set(adapters.flatMap(a => a.promptKeys ?? []));
}

/** 挨个跑适配器，合成一份。时间地点按适配器先后，先读到的为准（数据库每轮都会填，排第一）。 */
export function combineMemory(input: MemoryInput, adapters: MemoryAdapter[] = MEMORY_ADAPTERS): MemoryInfo {
  const info: MemoryInfo = { events: [], roles: [], plans: [], notes: [], sources: [] };
  for (const a of adapters) {
    let part: MemoryPart | null = null;
    try {
      part = a.read(input);
    } catch {
      part = null; // 这个插件格式变了：跳过它，其他照常
    }
    if (!part || !hasAny(part)) continue;
    info.sources.push(a.label);
    if (part.time && !info.time) info.time = part.time;
    if (part.place && !info.place) info.place = part.place;
    info.events.push(...(part.events ?? []));
    info.roles.push(...(part.roles ?? []));
    info.plans.push(...(part.plans ?? []));
    info.notes.push(...(part.notes ?? []));
  }
  return info;
}

/** 给模型看的记忆：大事按时间从新到旧，每条标“多久以前”；计划附在后面。不含 notes（notes 另外拼）。 */
export function memoryEventsText(info: MemoryInfo, now: number | null, limit = 2400): string {
  if (!info.events.length && !info.plans.length) return '';
  const ev = [...info.events].sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity));
  const lines: string[] = [];
  let total = 0;
  for (const e of ev) {
    const ago = e.at !== undefined && now !== null ? agoText(e.at, now) : '';
    const line = `- ${ago || e.when ? `（${[e.when, ago].filter(Boolean).join(' · ')}）` : ''}${e.text}`;
    if (total + line.length > limit) break;
    lines.push(line);
    total += line.length;
  }
  if (info.plans.length) lines.push(`还没了结的计划 / 约定：${info.plans.slice(0, 8).join('；')}`);
  const from = info.sources.filter(s => s === '数据库' || s === '柏宝书');
  return `（来自${from.join('、') || '记忆插件'}，按时间从新到旧；越早的越只是背景）\n${lines.join('\n')}`;
}

/** notes 拼成一段段：每段标来源，每段不超过 each 字，总共不超过 limit 字 */
export function memoryNotesText(info: MemoryInfo, limit = 1500, each = 1200): string[] {
  const out: string[] = [];
  let total = 0;
  for (const n of info.notes) {
    const body = n.text.length > each ? `${n.text.slice(0, each)}…` : n.text;
    const piece = `（${n.label}）\n${body}`;
    if (total + piece.length > limit) break;
    out.push(piece);
    total += piece.length;
  }
  return out;
}
