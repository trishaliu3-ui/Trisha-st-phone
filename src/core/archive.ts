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

export function isAnchorActive(anchor: Anchor | null | undefined, chat: ChatView): boolean {
  if (!anchor) return true;
  const msg = chat.messages.find(m => m.mid === anchor.mid);
  if (!msg) return false;
  return anchor.swipe === undefined || anchor.swipe === msg.swipe;
}

/** 事件当前是否生效：已提交、未撤销、所依附楼层仍有效。本地删除不影响生效（只影响显示）。 */
export function isEventEffective(a: Archive, e: PhoneEvent, chat: ChatView): boolean {
  return e.status === 'committed' && !a.revokedEvents.includes(e.id) && isAnchorActive(e.source.anchor, chat);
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

/** 版本迁移入口。目前只有 v1。 */
function migrate(a: Archive): Archive {
  a.deletedEvents ??= [];
  a.revokedEvents ??= [];
  a.ops ??= {};
  a.lineage ??= [];
  return a;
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
