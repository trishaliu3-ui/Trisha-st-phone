/** 6.3 翻 TA 的手机：发一次请求，把 TA 手机里的东西写出来（PhoneApp 的方法，在 app.ts 里合并） */
import { newId } from '../core/archive.ts';
import * as host from '../host/st.ts';
import { GUARD_BUDGET, personGuard } from '../core/style.ts';
import { buildTheirPhonePrompt, type SnoopMode } from '../core/their-phone.ts';
import type { JobResult } from '../core/coordinator.ts';
import type { PhoneApp } from '../app.ts';

export const theirPhoneMethods = {
  /** 翻 TA 的手机：生成一份（存成 their.phone 事件）。返回结果给界面决定怎么提示 */
  async snoopPhone(this: PhoneApp, personId: string, mode: SnoopMode): Promise<JobResult | null> {
    if (!this.coord) return null;
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    const lore = host.loreExcerpt();
    const recentStory = host.recentStory(chat.length);
    this.setStatus({ kind: 'busy', text: '正在翻…' });
    const res = await this.coord.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: '', recentStory: [] },
      source: { kind: 'refresh', requestId: newId('rq'), anchor: host.opsAnchor() },
      prompt: (a, c) => {
        const p = a.people[personId];
        const guard = p ? personGuard(a, c, p, { budget: GUARD_BUDGET.focus }) : '';
        return buildTheirPhonePrompt(a, c, personId, { userName: user, charName: char, lore, recentStory, mode, guard });
      },
      key: `theirphone:${personId}`,
      feature: 'update',
      theirPhone: { person: personId, mode },
    });
    if (res.status === 'done' && !res.results.some(r => r.outcome === 'committed')) this.setStatus({ kind: 'error', text: `没翻到东西：${res.results.find(r => r.reason)?.reason ?? '模型没写手机里的内容'}` });
    else if (res.status === 'done') this.setStatus({ kind: 'idle' });
    else this.report(res, '翻手机');
    return res;
  },
};

export type TheirPhoneMethods = typeof theirPhoneMethods;
