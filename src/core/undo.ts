/**
 * 5.3 删除后悔一次：删之前、删之后各留一份（只是引用，存档本来就是改副本再替换的），
 * 撤销时只把“这次删除改了的地方”改回去。之后别处又有新变化（新消息、别的操作）也不影响撤销，
 * 只有这次删掉 / 改掉的那几样东西之后又被动过，才算撤不回去。
 */
import type { Archive } from './types.ts';

export interface Undo {
  /** 给人看的：“删除了联系人 林澈” */
  label: string;
  archiveId: string;
  at: number;
  before: Archive;
  after: Archive;
}

/** 撤销能保留多久（之后就不再提供） */
export const UNDO_KEEP_MS = 30 * 60 * 1000;

/** 这些是存档自己的编号、计数，不跟着撤销走 */
const SKIP = new Set(['v', 'archiveId', 'boundIntegrity', 'lineage', 'epoch', 'rev', 'seq', 'ops']);

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => same(x, bb[i]));
  }
  const ka = Object.keys(a as object).filter(k => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b as object).filter(k => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every(k => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** 这次操作改了存档里哪些地方（顶层字段名） */
export function changedKeys(before: Archive, after: Archive): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(k => !SKIP.has(k) && !same((before as unknown as Record<string, unknown>)[k], (after as unknown as Record<string, unknown>)[k]));
}

export function makeUndo(before: Archive, after: Archive, label: string, now = Date.now()): Undo | null {
  if (before.archiveId !== after.archiveId) return null;
  if (!changedKeys(before, after).length) return null;
  return { label, archiveId: after.archiveId, at: now, before, after };
}

export type UndoState = 'ok' | 'expired' | 'other-chat';

export function undoState(u: Undo | null | undefined, current: Archive | null | undefined, now = Date.now()): UndoState | 'none' {
  if (!u || !current) return 'none';
  if (u.archiveId !== current.archiveId) return 'other-chat';
  if (now - u.at > UNDO_KEEP_MS) return 'expired';
  return 'ok';
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const withId = (x: unknown): x is { id: string } => isObj(x) && typeof x.id === 'string';

class Conflict extends Error {}

/** 有 id 的列表（事件、备忘录、收藏……）：按 id 一条条改回去 */
function undoIdList(b: { id: string }[], f: { id: string }[], c: { id: string }[]): { id: string }[] {
  const bm = new Map(b.map(x => [x.id, x]));
  const fm = new Map(f.map(x => [x.id, x]));
  const out = [...c];
  const at = (id: string) => out.findIndex(x => x.id === id);
  // 这次加进来的：之后没再动过就拿掉
  for (const x of f) {
    if (bm.has(x.id)) continue;
    const i = at(x.id);
    if (i < 0) continue;
    if (!same(out[i], x)) throw new Conflict();
    out.splice(i, 1);
  }
  // 这次改了的：之后没再动过就改回去
  for (const x of f) {
    const old = bm.get(x.id);
    if (!old || same(old, x)) continue;
    const i = at(x.id);
    if (i < 0 || !same(out[i], x)) throw new Conflict();
    out[i] = old;
  }
  // 这次删掉的：放回原来的位置（跟在原来前面那一条后面）
  let prev: string | null = null;
  for (const x of b) {
    if (!fm.has(x.id) && at(x.id) < 0) {
      const p = prev === null ? -1 : at(prev);
      out.splice(p + 1, 0, x);
    }
    prev = x.id;
  }
  return out;
}

function undoValue(b: unknown, f: unknown, c: unknown, depth: number): unknown {
  if (same(b, f)) return c;
  const ba = Array.isArray(b) ? b : b === undefined ? [] : null;
  const fa = Array.isArray(f) ? f : f === undefined ? [] : null;
  const ca = Array.isArray(c) ? c : c === undefined ? [] : null;
  if (ba && fa && ca && (Array.isArray(b) || Array.isArray(f))) {
    const all = [...ba, ...fa, ...ca];
    if (all.every(withId)) {
      const r = undoIdList(ba as { id: string }[], fa as { id: string }[], ca as { id: string }[]);
      return b === undefined && !r.length ? undefined : r;
    }
    if (all.every(x => x === null || typeof x !== 'object')) {
      // 编号列表（本地删除、看过的信……）：这次加的拿掉，这次去掉的加回来
      const added = fa.filter(x => !ba.includes(x));
      const removed = ba.filter(x => !fa.includes(x));
      const r = ca.filter(x => !added.includes(x));
      for (const x of removed) if (!r.includes(x)) r.push(x);
      return b === undefined && !r.length ? undefined : r;
    }
  }
  if (depth === 0 && (isObj(b) || b === undefined) && (isObj(f) || f === undefined) && (isObj(c) || c === undefined) && (b !== undefined || f !== undefined)) {
    // 按 ID 存的表（人物、联系人、会话……）：一项一项改回去
    const bo = (b ?? {}) as Record<string, unknown>;
    const fo = (f ?? {}) as Record<string, unknown>;
    const out: Record<string, unknown> = { ...((c ?? {}) as Record<string, unknown>) };
    for (const k of new Set([...Object.keys(bo), ...Object.keys(fo)])) {
      if (same(bo[k], fo[k])) continue;
      if (!same(out[k], fo[k])) throw new Conflict();
      if (bo[k] === undefined) delete out[k];
      else out[k] = bo[k];
    }
    return b === undefined && !Object.keys(out).length ? undefined : out;
  }
  if (!same(c, f)) throw new Conflict();
  return b;
}

/**
 * 在 draft（当前存档的副本）上撤销。成功返回 ok；这次删掉的东西之后又被动过时不改 draft，返回原因。
 */
export function undoInto(draft: Archive, u: Undo): { ok: true } | { ok: false; reason: string } {
  if (draft.archiveId !== u.archiveId) return { ok: false, reason: '已经换了聊天，没法撤销' };
  const d = draft as unknown as Record<string, unknown>;
  const b = u.before as unknown as Record<string, unknown>;
  const f = u.after as unknown as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  try {
    for (const k of changedKeys(u.before, u.after)) next[k] = undoValue(b[k], f[k], d[k], 0);
  } catch (e) {
    if (e instanceof Conflict) return { ok: false, reason: '删掉的东西后来又有了变化，没法整个撤回了' };
    throw e;
  }
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) delete d[k];
    else d[k] = v;
  }
  return { ok: true };
}
