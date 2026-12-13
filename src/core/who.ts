/**
 * 认人：正文里、固定格式聊天行里、模型提议里出现的名字，先在已有的人里找。
 * 名字可以是全名、简称（“托比·莫兰”→“托比”“莫兰”）、名（“许宁安”→“宁安”）、英文名的名或姓、
 * 角色卡写明的别名、你给联系人的备注。
 * 只有一个人对得上就是他；几个人都对得上，交给调用的地方去问用户。
 */
import type { Archive } from './types.ts';

/** 比较前统一：大小写、全角半角、空白、常见标点和括号 */
export function normName(s: string): string {
  return String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^[@＠]+/, '')
    .replace(/[\s·・•.,，。、'"“”‘’「」『』()（）\[\]【】<>《》_\-—~～!！?？:：;；]/g, '');
}

/** 比较两句话是不是同一句：统一全角半角、中英文标点、括号、空白（任务 1.3 也用） */
export function normText(s: string): string {
  return String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

const COMPOUND_SURNAMES = ['欧阳', '司马', '上官', '诸葛', '东方', '皇甫', '尉迟', '公孙', '慕容', '长孙', '宇文', '司徒', '令狐', '夏侯', '轩辕', '端木', '独孤', '南宫', '西门', '百里', '呼延', '澹台', '钟离'];
const CJK = /^[㐀-鿿]+$/;

/**
 * 从一个名字自动推出常用的简称（不靠模型）：
 * - 带分隔符的（“托比·莫兰”“Flynn Harlow”）：第一段、最后一段；
 * - 三个汉字的中文名：去掉姓剩下的名（“许宁安”→“宁安”）；复姓四个字同理（“欧阳明月”→“明月”）。
 * 一个字的简称太容易撞，不生成。
 */
export function autoAliases(name: string): string[] {
  const n = String(name ?? '').trim();
  const out: string[] = [];
  const parts = n.split(/[·・•\s]+/).filter(Boolean);
  if (parts.length >= 2) {
    out.push(parts[0]!, parts[parts.length - 1]!);
  } else if (CJK.test(n)) {
    const compound = COMPOUND_SURNAMES.find(s => n.startsWith(s));
    if (compound && n.length === 4) out.push(n.slice(2));
    else if (!compound && n.length === 3) out.push(n.slice(1));
  }
  return [...new Set(out.filter(x => [...x].length >= 2 && x !== n))];
}

/** 一个人所有能被叫到的写法（原样，没有统一过） */
export function personForms(a: Archive, pid: string): string[] {
  const p = a.people[pid];
  if (!p) return [];
  const remark = a.contacts[pid]?.remark;
  const all = [p.name, ...p.aliases, ...(remark ? [remark] : [])];
  return [...new Set([...all, ...all.flatMap(autoAliases)])].filter(Boolean);
}

export type WhoResult = { id: string } | { ambiguous: string[] } | null;

/**
 * 按名字找已有的人。
 * 先找“全名 / 别名 / 备注”完全一样的；没有再比较简称。
 * skipGone：已离开、去世的人不算（status 有值）。
 */
export function findPerson(a: Archive, name: string, opts: { skipGone?: boolean } = {}): WhoResult {
  const k = normName(name);
  if (!k) return null;
  const people = Object.values(a.people).filter(p => !(opts.skipGone && p.status));
  const exact = people.filter(p => {
    const remark = a.contacts[p.id]?.remark;
    return [p.name, ...p.aliases, ...(remark ? [remark] : [])].some(x => normName(x) === k);
  });
  if (exact.length === 1) return { id: exact[0]!.id };
  if (exact.length > 1) return { ambiguous: exact.map(p => p.id) };
  // 简称对全名：正文写“托比”，人物叫“托比·莫兰”；或者反过来，正文写全名，人物只存了简称。
  // 两边都是推出来的简称时不算（“林宁安”和“许宁安”都推出“宁安”，不是同一个人）。
  const qShort = new Set(autoAliases(name).map(normName));
  const loose = people.filter(p => {
    const remark = a.contacts[p.id]?.remark;
    const full = [p.name, ...p.aliases, ...(remark ? [remark] : [])].map(normName);
    const short = full.length ? [p.name, ...p.aliases].flatMap(autoAliases).map(normName) : [];
    return short.includes(k) || full.some(x => qShort.has(x));
  });
  if (loose.length === 1) return { id: loose[0]!.id };
  if (loose.length > 1) return { ambiguous: loose.map(p => p.id) };
  return null;
}

/** 只要确定的那一个；对不上或几个都对得上时返回 undefined */
export function findOne(a: Archive, name: string, opts: { skipGone?: boolean } = {}): string | undefined {
  const r = findPerson(a, name, opts);
  return r && 'id' in r ? r.id : undefined;
}
