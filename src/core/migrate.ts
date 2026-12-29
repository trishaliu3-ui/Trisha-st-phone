/**
 * 5.3 旧存档自动迁移：读进来时把缺的、形状不对的地方补好，别让一处坏数据让整个手机打不开。
 * 只补形状，不改内容：能修的修，修不了的那一条（比如没有编号的事件）才拿掉，并记一句给人看的话。
 * 以后存档版本升级（ARCHIVE_VERSION 变成 2……），在 STEPS 里按顺序加一步。
 */
import { ARCHIVE_VERSION, type Archive } from './types.ts';

export interface MigrateResult {
  archive: Archive;
  /** 修了什么（给存档检查、问题报告看）；没修就是空的 */
  fixes: string[];
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** 按版本号一步步升上去：STEPS[n] 把 v=n 的存档升到 n+1。现在只有 v1，没有要升的。 */
const STEPS: Record<number, (a: Record<string, unknown>, fix: (s: string) => void) => void> = {};

/** 这些可选的字段应该是列表，不是就去掉（下次用到时会重新建） */
const OPTIONAL_LISTS = ['trash', 'notes', 'favs', 'mailRead', 'games', 'callHidden', 'later', 'replyNotes'] as const;
/** 这些可选的字段应该是表 */
const OPTIONAL_MAPS = ['me', 'sqMe', 'shop', 'stages', 'dating', 'memos', 'groupVoices', 'groupNicks', 'climate', 'compacted', 'bills'] as const;

/**
 * 迁移并修补形状。会直接改传进来的对象（调用的人先复制）。
 */
export function migrateArchive(raw: Archive): MigrateResult {
  const a = raw as unknown as Record<string, unknown>;
  const fixes: string[] = [];
  const fix = (s: string) => fixes.push(s);

  // 版本升级
  let v = num(a.v) ? a.v : 1;
  while (v < ARCHIVE_VERSION) {
    STEPS[v]?.(a, fix);
    v++;
  }
  a.v = Math.max(v, num(a.v) ? a.v : 1);

  // 实体表
  for (const k of ['people', 'contacts', 'convs', 'ops'] as const) {
    if (!isObj(a[k])) {
      if (a[k] !== undefined) fix(`${k} 不是表，重建为空`);
      a[k] = {};
    }
  }
  const people = a.people as Record<string, Record<string, unknown>>;
  for (const [id, p] of Object.entries(people)) {
    if (!isObj(p) || typeof p.name !== 'string' || !p.name.trim()) {
      delete people[id];
      fix(`去掉了一个没有名字的人物（${id}）`);
      continue;
    }
    if (p.id !== id) p.id = id;
    if (!Array.isArray(p.aliases)) p.aliases = [];
    else p.aliases = p.aliases.filter(x => typeof x === 'string');
    if (typeof p.summary !== 'string') p.summary = '';
    if (typeof p.source !== 'string') p.source = 'manual';
    if (p.donts !== undefined && !Array.isArray(p.donts)) delete p.donts;
  }
  const contacts = a.contacts as Record<string, Record<string, unknown>>;
  for (const [id, c] of Object.entries(contacts)) {
    if (!isObj(c) || !people[id]) {
      delete contacts[id];
      fix(`去掉了一条对不上人物的联系人（${id}）`);
      continue;
    }
    c.personId = id;
    c.app ??= 'messages';
    for (const f of ['blocked', 'pinned', 'muted'] as const) if (typeof c[f] !== 'boolean') c[f] = false;
    if (!num(c.addedSeq)) c.addedSeq = 0;
  }
  const convs = a.convs as Record<string, Record<string, unknown>>;
  for (const [id, c] of Object.entries(convs)) {
    if (!isObj(c)) {
      delete convs[id];
      fix(`去掉了一个坏掉的会话（${id}）`);
      continue;
    }
    c.id = id;
    c.app ??= 'messages';
    if (c.kind !== 'dm' && c.kind !== 'group') c.kind = id.startsWith('grp_') ? 'group' : 'dm';
    for (const f of ['readSeq', 'clearedSeq'] as const) if (!num(c[f])) c[f] = 0;
    if (typeof c.hidden !== 'boolean') c.hidden = false;
  }

  // 事件
  if (!Array.isArray(a.events)) {
    if (a.events !== undefined) fix('事件记录不是列表，重建为空');
    a.events = [];
  }
  const seen = new Set<string>();
  let maxSeq = 0;
  let dropped = 0;
  a.events = (a.events as unknown[]).filter(e => {
    if (!isObj(e) || typeof e.id !== 'string' || typeof e.type !== 'string' || seen.has(e.id)) {
      dropped++;
      return false;
    }
    seen.add(e.id);
    if (!isObj(e.payload)) e.payload = {};
    if (!isObj(e.source)) e.source = { kind: 'phone_op', requestId: 'migrated', anchor: null };
    if (typeof e.status !== 'string') e.status = 'committed';
    if (typeof e.actor !== 'string') e.actor = 'user';
    if (typeof e.origin !== 'string') e.origin = 'user';
    if (!num(e.createdAt)) e.createdAt = 0;
    if (!num(e.seq)) e.seq = maxSeq + 1;
    maxSeq = Math.max(maxSeq, e.seq as number);
    return true;
  });
  if (dropped) fix(`去掉了 ${dropped} 条坏掉或重复的事件`);

  // 编号列表
  for (const k of ['deletedEvents', 'revokedEvents'] as const) {
    if (!Array.isArray(a[k])) a[k] = [];
    else a[k] = (a[k] as unknown[]).filter(x => typeof x === 'string');
  }
  if (!Array.isArray(a.lineage)) a.lineage = [];

  // 计数
  if (!num(a.epoch) || (a.epoch as number) < 1) a.epoch = 1;
  if (!num(a.rev)) a.rev = 0;
  if (!num(a.seq) || (a.seq as number) < maxSeq) {
    if (num(a.seq)) fix(`序号落后于事件（${a.seq} < ${maxSeq}），已补上`);
    a.seq = maxSeq;
  }
  if (typeof a.archiveId !== 'string' || !a.archiveId) {
    a.archiveId = `arc_m${Date.now().toString(36)}`;
    fix('存档没有编号，补了一个');
  }
  if (typeof a.boundIntegrity !== 'string') a.boundIntegrity = '';

  // 可选字段
  for (const k of OPTIONAL_LISTS) {
    if (a[k] !== undefined && !Array.isArray(a[k])) {
      delete a[k];
      fix(`${k} 形状不对，已清掉`);
    }
  }
  for (const k of OPTIONAL_MAPS) {
    if (a[k] !== undefined && !isObj(a[k])) {
      delete a[k];
      fix(`${k} 形状不对，已清掉`);
    }
  }
  if (isObj(a.bills) && !Array.isArray(a.bills.items)) a.bills.items = [];

  return { archive: a as unknown as Archive, fixes };
}
