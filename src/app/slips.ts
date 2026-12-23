/** 人物手滑（4.6）：到点撤回 / 删掉、“正在输入”一会儿（PhoneApp 的方法，在 app.ts 里合并回去） */
import type { ProposalResult } from '../core/apply.ts';
import { dueSlips, nextSlipIn, settleSlips } from '../core/slips-due.ts';
import * as host from '../host/st.ts';
import type { PhoneApp } from '../app.ts';

let sweeping = false;
let timer: ReturnType<typeof setTimeout> | null = null;

export const slipsMethods = {
  /** 到点的手滑收尾（撤回、补发改好的那句、删深夜的朋友圈）。没有到点的什么都不做（不保存） */
  async sweepSlips(this: PhoneApp): Promise<number> {
    const s = this.state;
    if (!s || sweeping || !s.events.some(e => e.payload.slip && e.actor !== 'user')) return 0;
    if (!dueSlips(s, host.chatView()).length) {
      this.scheduleSlips();
      return 0;
    }
    sweeping = true;
    try {
      let n = 0;
      await this.op((d, c) => {
        n = settleSlips(d, c).length;
        return n ? { ok: true, eventId: 'slip', duplicate: false } : { ok: true, eventId: 'slip', duplicate: true };
      });
      return n;
    } finally {
      sweeping = false;
      this.scheduleSlips();
    }
  },

  /** 下一条该撤回的消息到点时再看一次（按秒算的；朋友圈跟着剧情时间，交给平时的定时检查） */
  scheduleSlips(this: PhoneApp): void {
    const s = this.state;
    if (timer) clearTimeout(timer);
    timer = null;
    if (!s) return;
    const wait = nextSlipIn(s, host.chatView());
    if (wait === null) return;
    timer = setTimeout(() => {
      timer = null;
      void this.sweepSlips();
    }, wait + 200);
  },

  /** 一次更新里有人“打了字又没发”：在那个聊天里显示一会儿“正在输入…”，然后消失 */
  slipsAfterUpdate(this: PhoneApp, results: readonly ProposalResult[]): void {
    const s = this.state;
    if (!s) return;
    for (const r of results) {
      if (r.outcome !== 'committed' || r.type !== 'typing.abandon' || !r.eventId) continue;
      const e = s.events.find(x => x.id === r.eventId);
      if (!e) continue;
      const key = e.payload.group ? String(e.payload.group) : e.actor;
      const ms = 3000 + (r.eventId.charCodeAt(r.eventId.length - 1) % 6) * 1000;
      this.typing.add(key);
      this.emit();
      setTimeout(() => {
        // 那时候真的在等 TA 回复，就别把“正在输入”关掉
        if (!this.replyTimers.has(key)) this.typing.delete(key);
        this.emit();
      }, ms);
    }
    this.scheduleSlips();
  },
};

export type SlipsMethods = typeof slipsMethods;
