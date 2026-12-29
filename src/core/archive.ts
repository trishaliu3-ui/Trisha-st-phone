import { migrateArchive } from './migrate.ts';
import { applyPersonas } from './persona.ts';
import { ARCHIVE_VERSION, type Anchor, type Archive, type PhoneEvent } from './types.ts';

export function newId(prefix: string): string {
  const rand = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${rand.replace(/-/g, '').slice(0, 16)}`;
}

export function createArchive(integrity: string): Archive {
  return {
    v: ARCHIVE_VERSION,
    archiveId: newId('arc'),
    boundIntegrity: integrity,
    lineage: [],
    epoch: 1,
    rev: 0,
    seq: 0,
    people: {},
    contacts: {},
    convs: {},
    events: [],
    deletedEvents: [],
    revokedEvents: [],
    ops: {},
  };
}

export function cloneArchive(a: Archive): Archive {
  return structuredClone(a);
}

/** 酒馆聊天在插件眼中的样子：只关心楼层身份和当前回复序号。 */
export interface ChatMessageView {
  mid: string;
  swipe: number;
  isUser: boolean;
  isSystem: boolean;
  text: string;
}

export interface ChatView {
  messages: ChatMessageView[];
}

export function anchorKey(a: Anchor): string {
  return a.swipe === undefined ? a.mid : `${a.mid}#${a.swipe}`;
}

// 大存档时这两个判断会被调用上万次：楼层表、撤销表做成查找表缓存起来（按对象缓存，内容变了就重建）
const swipeCache = new WeakMap<ChatView, { n: number; map: Map<string, number> }>();
function swipeOf(chat: ChatView, mid: string): number | undefined {
  let c = swipeCache.get(chat);
  if (!c || c.n !== chat.messages.length) {
    c = { n: chat.messages.length, map: new Map(chat.messages.map(m => [m.mid, m.swipe])) };
    swipeCache.set(chat, c);
  }
  return c.map.get(mid);
}

const revokeCache = new WeakMap<string[], { n: number; last: string | undefined; set: Set<string> }>();
/** 撤销表、本地删除表的查找表（数组内容变了会重建） */
export function idSet(list: string[]): Set<string> {
  return revokedSet(list);
}
function revokedSet(list: string[]): Set<string> {
  let c = revokeCache.get(list);
  if (!c || c.n !== list.length || c.last !== list[list.length - 1]) {
    c = { n: list.length, last: list[list.length - 1], set: new Set(list) };
    revokeCache.set(list, c);
  }
  return c.set;
}

export function isAnchorActive(anchor: Anchor | null | undefined, chat: ChatView): boolean {
  if (!anchor) return true;
  const sw = swipeOf(chat, anchor.mid);
  if (sw === undefined) return false;
  return anchor.swipe === undefined || anchor.swipe === sw;
}

/** 事件当前是否生效：已提交、未撤销、所依附楼层仍有效。本地删除不影响生效（只影响显示）。 */
export function isEventEffective(a: Archive, e: PhoneEvent, chat: ChatView): boolean {
  return e.status === 'committed' && !(a.revokedEvents.length && revokedSet(a.revokedEvents).has(e.id)) && isAnchorActive(e.source.anchor, chat);
}

/** 在剧情里被删掉的帖子 / 评论（post.delete 生效的目标）。和本地删除不同：别人从此也看不到。 */
export function storyDeletedIds(a: Archive, chat: ChatView): Set<string> {
  const out = new Set<string>();
  for (const e of a.events) if (e.type === 'post.delete' && isEventEffective(a, e, chat)) out.add(String(e.payload.target));
  return out;
}

/** 事件是否已被一条仍然有效的正文回复计入。 */
export function isCounted(e: PhoneEvent, chat: ChatView): boolean {
  return !!e.countedBy && isAnchorActive(e.countedBy, chat);
}

export type LoadResult =
  | { kind: 'fresh'; archive: Archive }
  | { kind: 'same'; archive: Archive }
  | { kind: 'forked'; archive: Archive }
  | { kind: 'unsupported'; reason: string };

/**
 * 读取聊天元数据里的存档，并处理分支复制：
 * integrity 与存档绑定值不同 → 这是从别的聊天复制来的（分支、书签），分配新存档 ID 并记录谱系。
 */
export function loadArchive(raw: unknown, integrity: string): LoadResult {
  if (raw === undefined || raw === null) return { kind: 'fresh', archive: createArchive(integrity) };
  if (typeof raw !== 'object') return { kind: 'unsupported', reason: '存档格式无法识别' };
  const a = raw as Archive;
  if (typeof a.v !== 'number' || a.v > ARCHIVE_VERSION) {
    return { kind: 'unsupported', reason: `存档版本 ${String(a.v)} 高于插件支持的版本 ${ARCHIVE_VERSION}，请更新插件` };
  }
  const migrated = migrate(cloneArchive(a));
  if (migrated.boundIntegrity === integrity) return { kind: 'same', archive: migrated };
  // 新聊天首次保存前还没有 integrity：存档在那时创建，之后补绑定，不算分叉
  if (!migrated.boundIntegrity && integrity) {
    migrated.boundIntegrity = integrity;
    return { kind: 'same', archive: migrated };
  }
  const forked = cloneArchive(migrated);
  forked.lineage = [...migrated.lineage, { parentArchiveId: migrated.archiveId, forkedAt: Date.now() }];
  forked.archiveId = newId('arc');
  forked.boundIntegrity = integrity;
  forked.epoch = migrated.epoch + 1;
  return { kind: 'forked', archive: forked };
}

/** 版本迁移入口：补形状、按版本升级（见 migrate.ts）。修了什么记在 lastMigrateFixes 里给存档检查看。 */
export let lastMigrateFixes: string[] = [];
function migrate(a: Archive): Archive {
  const r = migrateArchive(a);
  lastMigrateFixes = r.fixes;
  return r.archive;
}

// ---------- 随剧情分支生效的人物与联系人 ----------

/**
 * 人物和联系人是存档里的“实体表”，但它们可能是某条正文回复产生的：
 * 那条回复被重新生成或删除后，它们应当像没发生过一样；切回那条回复又会出现。
 * 这里按当前楼层算出哪些暂时失效。
 */
function inactiveKeys(a: Archive, chat: ChatView): { people: string[]; contacts: string[] } {
  const people = Object.values(a.people)
    .filter(p => !isAnchorActive(p.anchor, chat))
    .map(p => p.id);
  const byId = new Map(a.events.map(e => [e.id, e]));
  const contacts = Object.values(a.contacts)
    .filter(c => {
      if (people.includes(c.personId)) return true;
      if (!c.eventId) return false;
      const e = byId.get(c.eventId);
      return !e || !isEventEffective(a, e, chat);
    })
    .map(c => c.personId);
  return { people, contacts };
}

/** 只读视图：去掉当前分支里不存在的人物和联系人（浅拷贝，不修改原存档）。 */
export function projectArchive(a: Archive, chat: ChatView): Archive {
  const off = inactiveKeys(a, chat);
  if (!off.people.length && !off.contacts.length) return applyPersonas(a, chat);
  const people = { ...a.people };
  const contacts = { ...a.contacts };
  for (const k of off.people) delete people[k];
  for (const k of off.contacts) delete contacts[k];
  return applyPersonas({ ...a, people, contacts }, chat);
}

export interface Hidden {
  people: Archive['people'];
  contacts: Archive['contacts'];
}

/** 提交前：把暂时失效的条目从草稿里拿出来，校验时当作不存在。 */
export function hideInactive(a: Archive, chat: ChatView): Hidden {
  const off = inactiveKeys(a, chat);
  const hidden: Hidden = { people: {}, contacts: {} };
  for (const k of off.people) {
    hidden.people[k] = a.people[k]!;
    delete a.people[k];
  }
  for (const k of off.contacts) {
    hidden.contacts[k] = a.contacts[k]!;
    delete a.contacts[k];
  }
  return hidden;
}

/** 提交后：放回去（本次提交新建了同一个键时，以新的为准）。 */
export function restoreHidden(a: Archive, hidden: Hidden): void {
  for (const [k, v] of Object.entries(hidden.people)) if (!a.people[k]) a.people[k] = v;
  for (const [k, v] of Object.entries(hidden.contacts)) if (!a.contacts[k]) a.contacts[k] = v;
}
