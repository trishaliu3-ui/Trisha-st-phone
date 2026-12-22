/** 红包和转账（4.4）：24 小时退回、群里抢红包（PhoneApp 的方法，在 app.ts 里合并回去） */
import type { ProposalResult } from '../core/apply.ts';
import { dueMoney, expireMoney, groupGrabPlan, npcGrab } from '../core/money-due.ts';
import { redPacketStates } from '../core/wechat.ts';
import * as host from '../host/st.ts';
import type { PhoneApp } from '../app.ts';

export const moneyMethods = {
  /** 发出去超过 24 小时（剧情时间）还没领完的红包、没收款的转账：退回去。没有到期的什么都不做（不保存） */
  async sweepMoney(this: PhoneApp): Promise<number> {
    const s = this.state;
    if (!s || this.moneySweeping) return 0;
    const due = dueMoney(s, host.chatView());
    if (!due.packets.length && !due.transfers.length) return 0;
    this.moneySweeping = true;
    try {
      let n = 0;
      await this.op((d, c) => {
        n = expireMoney(d, c).length;
        return n ? { ok: true, eventId: 'money', duplicate: false } : { ok: true, eventId: 'money', duplicate: true };
      });
      return n;
    } finally {
      this.moneySweeping = false;
    }
  },

  /**
   * 群红包发出来以后，群里醒着的人隔几秒一个个来抢（程序做，不调用模型）。
   * 飞行模式不抢；换了聊天、红包被领完、被模型领过的，到点了就跳过。
   */
  scheduleGrabs(this: PhoneApp, packetId: string): void {
    const s = this.state;
    if (!s || this.settings.airplane) return;
    const key = host.chatKey();
    for (const g of groupGrabPlan(s, host.chatView(), packetId)) {
      setTimeout(() => {
        if (host.chatKey() !== key || this.settings.airplane || !this.state) return;
        void this.op((d, c) => (npcGrab(d, c, packetId, g.actor) ? { ok: true, eventId: 'grab', duplicate: false } : { ok: true, eventId: 'grab', duplicate: true }));
      }, g.delaySec * 1000);
    }
  },

  /** 一次更新里人物在群里发了红包：群里其他人也来抢 */
  grabsAfterUpdate(this: PhoneApp, results: readonly ProposalResult[]): void {
    const s = this.state;
    if (!s) return;
    const sent = results.filter(r => r.outcome === 'committed' && r.type === 'redpacket.send' && r.eventId).map(r => r.eventId!);
    if (!sent.length) return;
    for (const p of redPacketStates(s, host.chatView()).values()) if (p.group && sent.includes(p.eventId)) this.scheduleGrabs(p.id);
  },
};

export type MoneyMethods = typeof moneyMethods;
