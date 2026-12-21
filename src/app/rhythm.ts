/** 回复节奏：按作息和人设决定什么时候回、会不会回（PhoneApp 的方法，在 app.ts 里合并回去） */
import { pushEvent, type OpResult } from '../core/apply.ts';
import { storyNow } from '../core/clock.ts';
import { logGen } from '../core/genlog.ts';
import { groupAsleep, replyPlan, type ReplyPlan } from '../core/rhythm.ts';
import type { Person } from '../core/types.ts';
import { dmConvId } from '../core/apply.ts';
import { groupConvId } from '../core/social.ts';
import * as host from '../host/st.ts';
import type { PhoneApp, Scope } from '../app.ts';
import { scopeKeyOf } from '../app.ts';

const NUDGE: Record<'wake' | 'free' | 'followup' | 'woken', (n: string) => string> = {
  wake: n => `${n}刚醒，看到了 {{user}} 之前发来的消息。`,
  free: n => `${n}刚忙完，看到了 {{user}} 之前发来的消息。`,
  followup: n => `${n}之前看了 {{user}} 的消息没回，现在想起来补一句（也可能只是敷衍一下）。`,
  woken: n => `${n}本来在睡觉，被 {{user}} 的消息吵醒了。`,
};

function logDecision(reason: string): void {
  logGen({ feature: 'update', at: Date.now(), ms: 0, system: '', user: '', raw: '', status: `没调用模型：${reason}` });
}

export const rhythmMethods = {
  /** 现在给这个人发消息，TA 会怎么样（不改任何东西） */
  replyPlanFor(this: PhoneApp, scope: Scope): ReplyPlan | null {
    const s = this.state;
    const p = scope.personId ? s?.people[scope.personId] : undefined;
    if (!s || !p) return null;
    const now = storyNow(s, host.chatView());
    return replyPlan(s, host.chatView(), p, now.source === 'real' ? null : now.minutes, this.settings.replyDelay || 6);
  },

  /** 不马上回的情况：记下来，剧情时间到了再回；需要的话在聊天里留一行灰色提示 */
  async applyPlan(this: PhoneApp, scope: Scope, p: Person, plan: Exclude<ReplyPlan, { kind: 'now' }>): Promise<void> {
    const hints = this.settings.replyHints !== false;
    const conv = dmConvId(p.id);
    await this.op((d, c) => {
      if (plan.kind === 'ghost') {
        // 看了：显示“已读”
        pushEvent(d, c, { type: 'dm.read', origin: 'system', actor: p.id, payload: { to: 'user' } });
        if (plan.followAt !== null) d.later = [...(d.later ?? []).filter(x => scopeKeyOf(x.scope) !== scopeKeyOf(scope)), { scope: { personId: p.id }, at: plan.followAt, reason: `${p.name}之前已读不回`, kind: 'followup' }];
      } else {
        d.later = [...(d.later ?? []).filter(x => scopeKeyOf(x.scope) !== scopeKeyOf(scope)), { scope: { personId: p.id }, at: plan.at, reason: plan.reason, kind: plan.why === 'sleep' ? 'wake' : 'free' }];
      }
      if (hints) d.replyNotes = [...(d.replyNotes ?? []).filter(x => x.conv !== conv), { conv, afterSeq: d.seq, text: plan.note }].slice(-100);
      return { ok: true, eventId: 'rhythm', duplicate: false };
    });
    logDecision(plan.kind === 'ghost' ? `${p.name}的人设是经常已读不回，这次决定不回${plan.followAt !== null ? '（过一阵可能补一句）' : ''}` : `${plan.reason}，等剧情时间到了再回`);
    this.emit();
  },

  /** 群里的人都睡了（或醒着的都在忙）：记下来，第一个人醒了 / 忙完了再看群消息 */
  async groupLater(this: PhoneApp, gid: string, at: number, reason = '群里的人都在睡觉', note = '群里的人好像都睡了', why: 'sleep' | 'busy' = 'sleep'): Promise<void> {
    const conv = groupConvId(gid);
    const hints = this.settings.replyHints !== false;
    await this.mutate(d => {
      d.later = [...(d.later ?? []).filter(x => x.scope.groupId !== gid), { scope: { groupId: gid }, at, reason, kind: why === 'sleep' ? 'wake' : 'free' }];
      if (hints) d.replyNotes = [...(d.replyNotes ?? []).filter(x => x.conv !== conv), { conv, afterSeq: d.seq, text: note }].slice(-100);
    });
    logDecision(`${reason}，等有人${why === 'sleep' ? '醒' : '忙完'}了再回`);
    this.emit();
  },

  /** 剧情时间走到了：该醒的醒、该忙完的忙完、已读不回的补一句 */
  async checkLater(this: PhoneApp): Promise<void> {
    const s = this.state;
    if (!s?.later?.length || this.laterRunning || this.settings.airplane) return;
    const now = storyNow(s, host.chatView());
    if (now.source === 'real') return;
    const due = s.later.filter(x => x.at <= now.minutes);
    if (!due.length) return;
    this.laterRunning = true;
    try {
      await this.mutate(d => {
        d.later = (d.later ?? []).filter(x => x.at > now.minutes);
      });
      for (const x of due) {
        if (x.scope.groupId) {
          await this.requestReply(x.scope, { nudge: x.kind === 'free' ? '群里有人忙完了，看到了之前的消息。' : '群里有人醒了，看到了之前的消息。' });
          continue;
        }
        const p = x.scope.personId ? this.state?.people[x.scope.personId] : undefined;
        if (!p) continue;
        await this.requestReply(x.scope, { nudge: NUDGE[x.kind](p.name) });
      }
    } finally {
      this.laterRunning = false;
    }
  },

  /** 让 TA 回复（手动）：在睡觉的话先问要不要叫醒；会取消掉排着的“晚点再回” */
  async replyOrWake(this: PhoneApp, scope: Scope, confirmWake: (text: string) => Promise<boolean>): Promise<OpResult | null> {
    const plan = this.replyPlanFor(scope);
    const p = scope.personId ? this.state?.people[scope.personId] : undefined;
    let nudge: string | undefined;
    let wake = false;
    if (plan?.kind === 'later' && plan.why === 'sleep' && p) {
      if (!(await confirmWake(`${p.name}现在应该在睡觉，还是要叫醒 TA 吗？`))) return null;
      nudge = NUDGE.woken(p.name);
    }
    // 群里的人都睡了：问一句，叫醒的话谁被吵醒按性格来
    if (scope.groupId && this.state) {
      const now = storyNow(this.state, host.chatView());
      if (groupAsleep(this.state, host.chatView(), scope.groupId, now.source === 'real' ? null : now.minutes) !== null) {
        if (!(await confirmWake('群里的人现在好像都在睡觉，还是要把人吵醒吗？'))) return null;
        nudge = '{{user}} 半夜在群里发消息，把群里的人吵醒了（谁被吵醒、醒没醒，按各自的性格和习惯来，其他人可以接着睡）。';
        wake = true;
      }
    }
    await this.mutate(d => {
      d.later = (d.later ?? []).filter(x => scopeKeyOf(x.scope) !== scopeKeyOf(scope));
    });
    this.replyNow(scope, nudge, wake);
    return { ok: true, eventId: 'reply', duplicate: false };
  },
};

export type RhythmMethods = typeof rhythmMethods;
