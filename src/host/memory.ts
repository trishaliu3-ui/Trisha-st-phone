/**
 * 读其他记忆插件的数据（只读，不改它们的东西）：
 * - 数据库（龙血玄黄·数据库 / shujuku）：写在世界书里的表格条目（TavernDB-ACU-…）：
 *   纪要（带时间段）、重要角色表（人际关系）、全局数据表（当前时间、地点）。
 * - 柏宝书（ST-BaiBai-Book）：公开的只读接口 globalThis.STBaiBaiBook：
 *   当前时间、NPC 好感、计划与悬念、带相对时间的历史摘要。
 * 读到的东西整理成三样：现在的时间地点、每个人的关系阶段、带时间的近期大事。
 */
import { agoText, parseStoryTime } from '../core/clock.ts';

export interface MemEvent {
  /** 剧情时间（分钟），读不出就没有 */
  at?: number;
  /** 原文时间 */
  when?: string;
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
  sources: string[];
}

let info: MemoryInfo = { events: [], roles: [], plans: [], sources: [] };

export function memoryInfo(): MemoryInfo {
  return info;
}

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

/** 数据库插件写在世界书里的条目 */
export function parseDatabase(entries: { title: string; content: string }[]): Partial<MemoryInfo> {
  const res: Partial<MemoryInfo> = { events: [], roles: [] };
  const acu = entries.filter(e => /^TavernDB-ACU/i.test(e.title));
  if (!acu.length) return res;
  // 全局数据表：当前时间、地点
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

// ---------- 柏宝书 ----------

function bbsApi(): any {
  return (globalThis as any).STBaiBaiBook ?? null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v && typeof v === 'object' ? String((v as any).text ?? (v as any).label ?? (v as any).value ?? '') : v == null ? '' : String(v));

async function parseBaiBai(): Promise<Partial<MemoryInfo>> {
  const api = bbsApi();
  if (!api?.getSnapshot) return {};
  const res: Partial<MemoryInfo> = { events: [], roles: [], plans: [] };
  try {
    const snap = await api.getSnapshot();
    const st = snap?.state ?? {};
    const time = str(st.time);
    if (time) res.time = time;
    const place = str(st.place ?? st.location ?? st.scene);
    if (place) res.place = place;
    const npcs: any[] = Array.isArray(snap?.npcs) ? snap.npcs : snap?.npcs && typeof snap.npcs === 'object' ? Object.values(snap.npcs) : [];
    for (const n of npcs) {
      const name = str(n?.name ?? n?.names?.[0]);
      if (!name) continue;
      const inner = n?.affinityInner;
      const outer = n?.affinityOuter;
      const sign = (v: unknown) => (typeof v === 'number' ? (v > 0 ? `+${v}` : String(v)) : '未知');
      const parts = [inner != null || outer != null ? `表面好感 ${sign(outer)}，内心好感 ${sign(inner)}（-2~+2）` : '', str(n?.affinityNote ?? n?.relation)].filter(Boolean);
      if (parts.length) res.roles!.push({ name, text: parts.join('；').slice(0, 120), src: '柏宝书' });
    }
    const plans: any[] = Array.isArray(snap?.plans) ? snap.plans : [];
    for (const p of plans) {
      if (p?.done || p?.resolved || /了结|完成|核销/.test(str(p?.status))) continue;
      const t = str(p?.text ?? p?.title ?? p?.content ?? p);
      if (t) res.plans!.push(t.slice(0, 80));
    }
  } catch {
    /* 接口不同或还没就绪 */
  }
  try {
    const hist = (await api.getInjectedHistory?.()) ?? (await api.getHistory?.({}));
    const nodes: any[] = Array.isArray(hist) ? hist : Array.isArray(hist?.nodes) ? hist.nodes : Array.isArray(hist?.items) ? hist.items : [];
    for (const n of nodes.slice(-30)) {
      const text = str(n?.summary ?? n?.content ?? n?.text);
      if (!text) continue;
      const when = str(n?.time ?? n?.storyTime);
      const at = when ? (parseStoryTime(when, null) ?? undefined) : undefined;
      res.events!.push({ text: text.slice(0, 300), ...(n?.relativeText ? { when: str(n.relativeText) } : when ? { when } : {}), ...(at !== undefined ? { at } : {}) });
    }
  } catch {
    /* 同上 */
  }
  return res;
}

/** 重新读一遍（聊天切换、正文更新、记忆插件通知更新时） */
export async function refreshMemory(entries: { title: string; content: string }[]): Promise<void> {
  const db = parseDatabase(entries);
  const bb = await parseBaiBai();
  const sources = [db.events?.length || db.roles?.length || db.time ? '数据库' : '', bb.events?.length || bb.roles?.length || bb.time ? '柏宝书' : ''].filter(Boolean);
  info = {
    // 时间：柏宝书和数据库都有时以数据库为准（它每轮都会填）
    ...(db.time || bb.time ? { time: db.time || bb.time } : {}),
    ...(db.place || bb.place ? { place: db.place || bb.place } : {}),
    events: [...(db.events ?? []), ...(bb.events ?? [])],
    roles: [...(db.roles ?? []), ...(bb.roles ?? [])],
    plans: bb.plans ?? [],
    sources,
  };
}

/** 给模型看的记忆：按时间从新到旧，每条标“多久以前”，最近的在前 */
export function memoryText(now: number | null, limit = 2400): string {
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
  return `（来自${info.sources.join('、') || '记忆插件'}，按时间从新到旧；越早的越只是背景）\n${lines.join('\n')}`;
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
