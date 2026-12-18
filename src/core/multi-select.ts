/**
 * 多选删除（任务 3.4）的纯逻辑：选哪些、能用哪几种删法、做完怎么说。
 * 界面在 src/ui/multi-select.ts 和 src/ui/delete-menu.ts 的 deleteManyChooser。
 */

export type DeleteHow = 'local' | 'story' | 'forget';

/** 一条能不能用三种删法（和 DeleteSpec 对应） */
export interface HowFlags {
  local?: boolean;
  /** 有剧情里的删除（删帖 / 撤回） */
  story?: boolean;
  forget?: boolean;
}

/** 从这条往上全选：按屏幕上从上到下的顺序，把这条和它上面的都选上（已经选的保留） */
export function selectUpTo(order: readonly string[], id: string, current: ReadonlySet<string> = new Set()): Set<string> {
  const out = new Set(current);
  const i = order.indexOf(id);
  if (i < 0) return out;
  for (let k = 0; k <= i; k++) out.add(order[k]!);
  return out;
}

/** 全选；已经全选了就全不选 */
export function toggleAll(order: readonly string[], current: ReadonlySet<string>): Set<string> {
  const all = order.length > 0 && order.every(id => current.has(id));
  return all ? new Set() : new Set(order);
}

/** 只留还在屏幕上的（列表刷新后删掉了、撤掉了的不再算选中） */
export function keepVisible(order: readonly string[], current: ReadonlySet<string>): Set<string> {
  const vis = new Set(order);
  return new Set([...current].filter(id => vis.has(id)));
}

export interface HowOption {
  how: DeleteHow;
  /** 选中的里面有几条能用这种删法 */
  count: number;
  total: number;
}

/** 选中的这些能用哪几种删法：至少一条能用就列出来，带上能用的条数（不能用的那几条跳过） */
export function batchHows(items: readonly HowFlags[]): HowOption[] {
  const total = items.length;
  if (!total) return [];
  const count = (how: DeleteHow) => items.filter(f => (how === 'story' ? !!f.story : f[how] !== false)).length;
  return (['local', 'story', 'forget'] as const).map(how => ({ how, count: count(how), total })).filter(o => o.count > 0);
}

/** 选项下面的小字：只有一部分能用时说明 */
export function partNote(o: HowOption): string {
  return o.count < o.total ? `选中的 ${o.total} 条里有 ${o.count} 条能这样删，其余 ${o.total - o.count} 条不动。` : '';
}

/** 做完以后的一句话 */
export function batchToast(how: DeleteHow, done: number, skipped: number, failed: number, storyLabel = '删除'): string {
  const head = !done ? '一条也没删' : how === 'local' ? `已从你的手机里删了 ${done} 条` : how === 'story' ? `已${storyLabel} ${done} 条` : `已把 ${done} 条当作没发生过`;
  const tail = [skipped ? `${skipped} 条没动` : '', failed ? `${failed} 条没删成` : ''].filter(Boolean).join('，');
  const trash = how === 'local' && done ? '，7 天内可以在回收站恢复' : '';
  return `${head}${trash}${tail ? `（${tail}）` : ''}`;
}
