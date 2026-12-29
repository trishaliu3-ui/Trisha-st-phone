/** 电话：拨打、接听、未接、通话记录（PhoneApp 的方法，按功能拆出来；在 app.ts 里合并回去） */
import { type OpResult } from '../core/apply.ts';
import { newId } from '../core/archive.ts';
import * as host from '../host/st.ts';
import { buildCallPrompt, callBlocker, callState, userCallLog, type CallPromptInput } from '../core/calls.ts';
import type { PhoneApp } from '../app.ts';
import { scopeKeyOf } from '../app.ts';

export const callsMethods = {
  calls(this: PhoneApp) {
    return callState(this.state!, host.chatView());
  },

  callBlocker(this: PhoneApp, pid: string): string | null {
    return this.state ? callBlocker(this.state, pid) : '先在酒馆里打开一个聊天';
  },

  /** 电话里请人物说话：pickup 决定接不接，talk 接着聊 */
  async callAsk(this: PhoneApp, input: Omit<CallPromptInput, 'recentStory' | 'names'>): Promise<Record<string, unknown> | string> {
    if (!this.state) return '先在酒馆里打开一个聊天';
    const chat: any[] = host.ctx().chat ?? [];
    const prompt = buildCallPrompt(this.state, host.chatView(), { ...input, recentStory: host.recentStory(chat.length), names: host.names() });
    const j = await this.askJson(prompt.system, prompt.user, 'live');
    return typeof j === 'string' ? j : j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : '没有得到可用的结果';
  },

  /** 挂断后记通话记录；{{user}} 打过去没接到时，按回复方式请对方回应（回电、发消息或不理） */
  async logCall(this: PhoneApp, input: Parameters<typeof userCallLog>[3]): Promise<OpResult> {
    const r = await this.op((d, c) => userCallLog(d, c, newId('op'), input));
    if (r.ok && !r.duplicate && input.caller === 'user' && input.result === 'missed') {
      const scope = { personId: input.with };
      const mode = this.replyModeOf(scope);
      if (mode === 'manual') this.awaiting.set(scopeKeyOf(scope), scope);
      else if (mode === 'auto') {
        const vm = input.voicemail?.text ? `{{user}} 留了言：“${input.voicemail.text}”` : '{{user}} 没有留言。';
        !this.settings.airplane && setTimeout(() => void this.requestReply(scope, { callMissed: vm }), Math.max(1, this.settings.replyDelay || 6) * 1000);
      }
    }
    return r;
  },

  /** 界面接管了这个来电（接听 / 拒接中），不要再自动记成未接 */
  claimRing(this: PhoneApp, id: string): boolean {
    if (this.ringTried.has(id)) return false;
    this.ringTried.add(id);
    return true;
  },

  /** 响过没人接的来电：记成未接（带对方的留言） */
  async expireRings(this: PhoneApp): Promise<void> {
    if (!this.state) return;
    const expired = this.calls().expired.filter(r => !this.ringTried.has(r.ringId));
    for (const r of expired) this.ringTried.add(r.ringId);
    for (const r of expired) await this.logCall({ caller: r.from, with: r.from, kind: r.kind, result: 'missed', secs: 0, lines: [], ring: r.ringId, ...(r.voicemail ? { voicemail: { who: 'them' as const, text: r.voicemail } } : {}) });
  },

  /** 未接来电数（没看过的） */
  missedCalls(this: PhoneApp): number {
    if (!this.state) return 0;
    const seen = this.state.callSeen ?? 0;
    return this.calls().calls.filter(c => c.caller !== 'user' && c.result !== 'done' && c.seq > seen).length;
  },

  markCallsSeen(this: PhoneApp): void {
    const s = this.state;
    if (!s || s.seq === s.callSeen || !this.missedCalls()) return;
    void this.op(d => {
      d.callSeen = d.seq;
      return { ok: true, eventId: 'call', duplicate: false };
    });
  },

  /** 最近通话里删掉 / 清空（只是不显示） */
  hideCalls(this: PhoneApp, ids: string[]): Promise<OpResult> {
    return this.opUndoable(ids.length > 1 ? `删除了 ${ids.length} 条通话记录` : '删除了通话记录', d => {
      d.callHidden = [...new Set([...(d.callHidden ?? []), ...ids])].slice(-2000);
      return { ok: true, eventId: 'calls', duplicate: false };
    });
  },
};

export type CallsMethods = typeof callsMethods;
