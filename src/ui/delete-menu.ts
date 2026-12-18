/**
 * 所有 App 的“删除”都一样，分三种：
 * 1. 只从我手机里删：剧情里还在，别人照样记得；进回收站，7 天内可以恢复。
 * 2. 删帖 / 撤回（剧情里的动作）：从现在起别人看不到；删之前看过的人还记得，可能会问。下一段正文会知道。
 * 3. 当没发生过：从剧情里抹掉，所有人都不知道。
 */
import type { OpResult } from '../core/apply.ts';
import { batchHows, batchToast, partNote, type DeleteHow } from '../core/multi-select.ts';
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

/**
 * 多选以后点“删除”：三种删法里，选中的至少一条能用就列出来（只有一部分能用时写明几条），
 * 不能用的那几条不动。“只从手机删”和“当没发生过”一次保存；剧情里的删除（删帖 / 撤回）一条条做。
 * 返回删成了几条（0 表示取消或都没删成）。
 */
export async function deleteManyChooser(phone: Phone, specs: DeleteSpec[], after?: (how: 'local' | 'story' | 'forget') => void): Promise<number> {
  if (!specs.length) return 0;
  if (specs.length === 1) {
    let n = 0;
    await deleteChooser(phone, { ...specs[0]!, after: how => { n = 1; specs[0]!.after?.(how); after?.(how); } });
    return n;
  }
  const flags = specs.map(s => ({ local: s.local, story: !!s.story, forget: s.forget }));
  const hows = batchHows(flags);
  if (!hows.length) return (phone.toast('选中的这些不能删除'), 0);
  const storyLabel = specs.find(s => s.story)?.story!.label ?? '删除';
  const subOf: Record<DeleteHow, string> = {
    local: '剧情里还在，别人照样记得。7 天内可以在回收站恢复。',
    story: '剧情里的动作：从现在起别人看不到了，之前看过的人还记得，可能会问。下一段正文会知道。',
    forget: '从剧情里抹掉，所有人都不知道。',
  };
  const labelOf: Record<DeleteHow, string> = { local: '只从我手机里删', story: storyLabel, forget: '当没发生过' };
  const how = await choose(
    `删除选中的 ${specs.length} 条`,
    hows.map(o => ({ label: o.count < o.total ? `${labelOf[o.how]}（${o.count} 条）` : labelOf[o.how], sub: [partNote(o), subOf[o.how]].filter(Boolean).join(''), danger: o.how === 'forget', value: o.how })),
  );
  if (!how) return 0;
  const use = specs.filter((s, i) => (how === 'story' ? flags[i]!.story : s[how] !== false));
  const skipped = specs.length - use.length;
  let done = 0;
  let failed = 0;
  if (how === 'local') {
    // 自己有“只从手机删”做法的（通话记录等）一条条做，其余一次保存
    const own = use.filter(s => s.localRun);
    for (const s of own) ((await s.localRun!()).ok ? done++ : failed++);
    const rest = use.filter(s => !s.localRun).map(s => s.eventId);
    if (rest.length) {
      const r = await phone.app.deleteMessages(rest);
      done += r.done;
      failed += rest.length - r.done;
    }
  } else if (how === 'story') {
    for (const s of use) ((await s.story!.run()).ok ? done++ : failed++);
  } else {
    const ids = use.map(s => s.eventId);
    const r = await phone.app.revokeMany(ids);
    done = r.revoked.length;
    // 已经写进之后正文的：问一次；选了不抹就算“没动”
    let kept = 0;
    const n = r.needsRollback.length;
    if (n) {
      if (await ask(`其中 ${n} 条已经写进之后的正文了\n可能已经影响了好感等变量。想精确地当没发生过，要把剧情回退到它们之前。\n\n这 ${n} 条也只抹掉手机里的记录吗？`, { ok: '只抹掉手机里的' })) {
        done += (await phone.app.revokeMany(r.needsRollback, true)).revoked.length;
      } else kept = n;
    }
    failed = Math.max(0, ids.length - done - kept);
    phone.toast(batchToast(how, done, skipped + kept, failed, storyLabel));
    if (done) after?.(how);
    return done;
  }
  phone.toast(batchToast(how, done, skipped, failed, storyLabel));
  if (done) after?.(how);
  return done;
}
