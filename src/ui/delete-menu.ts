/**
 * 所有 App 的“删除”都一样，分三种：
 * 1. 只从我手机里删：剧情里还在，别人照样记得；进回收站，7 天内可以恢复。
 * 2. 删帖 / 撤回（剧情里的动作）：从现在起别人看不到；删之前看过的人还记得，可能会问。下一段正文会知道。
 * 3. 当没发生过：从剧情里抹掉，所有人都不知道。
 */
import type { OpResult } from '../core/apply.ts';
import { ask, choose } from './confirm.ts';
import type { Phone } from './phone.ts';

export interface DeleteSpec {
  eventId: string;
  /** “这条消息”“这条朋友圈”…… */
  what: string;
  /** 能不能“只从我手机里删” */
  local?: boolean;
  /** 剧情里的删除：按钮叫什么（删帖 / 删除评论 / 撤回）和怎么做 */
  story?: { label: string; run: () => Promise<OpResult> };
  /** 能不能“当没发生过”（默认能） */
  forget?: boolean;
  /** 自己的“只从手机删”（例如通话记录）；不给就用通用的 */
  localRun?: () => Promise<OpResult>;
  /** 做完以后（返回上一页、重画） */
  after?: (how: 'local' | 'story' | 'forget') => void;
}

/** 当没发生过：已经被正文计入的，问一下要不要只抹掉手机里的记录 */
export async function forgetEvent(phone: Phone, eventId: string, what = '这条'): Promise<boolean> {
  const r = await phone.app.revoke(eventId);
  if (r.ok) return true;
  if (r.needsRollback) {
    if (!(await ask(`${what}已经写进之后的正文了\n可能已经影响了好感等变量。想精确地当没发生过，要把剧情回退到它之前。\n\n仍然只抹掉手机里的这条记录吗？`, { ok: '只抹掉手机里的' }))) return false;
    const f = await phone.app.revoke(eventId, true);
    return f.ok;
  }
  if (r.reason) phone.toast(r.reason);
  return false;
}

/** 点“删除”：弹出三种删法（只列出这条能用的） */
export async function deleteChooser(phone: Phone, spec: DeleteSpec): Promise<void> {
  type How = 'local' | 'story' | 'forget';
  const opts: { label: string; sub?: string; danger?: boolean; value: How }[] = [];
  if (spec.local !== false) opts.push({ label: '只从我手机里删', sub: '剧情里还在，别人照样记得。7 天内可以在回收站恢复。', value: 'local' });
  if (spec.story) opts.push({ label: spec.story.label, sub: '剧情里的动作：从现在起别人看不到了，之前看过的人还记得，可能会问。下一段正文会知道。', value: 'story' });
  if (spec.forget !== false) opts.push({ label: '当没发生过', sub: '从剧情里抹掉，所有人都不知道。', danger: true, value: 'forget' });
  if (!opts.length) return;
  const how = await choose(`删除${spec.what}`, opts);
  if (!how) return;
  if (how === 'local') {
    const r = await (spec.localRun ? spec.localRun() : phone.app.deleteMessage(spec.eventId));
    phone.toast(r.ok ? '已从你的手机里删除，7 天内可以在回收站恢复' : r.reason);
    if (r.ok) spec.after?.('local');
  } else if (how === 'story') {
    const r = await spec.story!.run();
    phone.toast(r.ok ? `已${spec.story!.label}` : r.reason);
    if (r.ok) spec.after?.('story');
  } else if (await forgetEvent(phone, spec.eventId, spec.what)) {
    phone.toast('已当作没发生过');
    spec.after?.('forget');
  }
}
