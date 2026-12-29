/** 每人记忆摘要（PhoneApp 的方法，在 app.ts 里合并回去） */
import { isRefusal } from '../core/protocol.ts';
import { cleanMemo, memoDue, memoFor, memoPrompt, nextMemo } from '../core/memo.ts';
import { checkArchive, repairArchive, type CheckItem } from '../core/check.ts';
import { applyCompact, compactPlan, type CompactPlan } from '../core/compact.ts';
import * as host from '../host/st.ts';
import type { PhoneApp } from '../app.ts';

let lastCheck = 0;

export const memoMethods = {
  /** 更新一个人的摘要（合并旧摘要和新记录）；返回错误原因或 null */
  async updateMemo(this: PhoneApp, pid: string): Promise<string | null> {
    const s = this.state;
    if (!s) return '没有存档';
    const pr = memoPrompt(s, host.chatView(), pid);
    if (!pr) return '没有新的记录要整理';
    this.memoRunning.add(pid);
    this.emit();
    try {
      const raw = await host.generateQuiet({ system: pr.system, user: pr.user, feature: 'people' });
      if (isRefusal(raw)) return '模型拒绝整理这段记录（多半是聊天内容里有它不肯写的东西），摘要没有改';
      const text = cleanMemo(raw);
      if (!text) return '没有得到可用的结果，可以再试一次';
      await this.mutate(d => {
        d.memos = { ...(d.memos ?? {}), [pid]: nextMemo(d, host.chatView(), pid, { text, upToSeq: pr.upToSeq, at: Date.now(), basis: pr.basis }) };
      });
      return null;
    } catch (e) {
      return `请求失败：${(e as Error).message || '已中止'}`;
    } finally {
      this.memoRunning.delete(pid);
      this.emit();
    }
  },

  /** 手动改摘要 */
  async setMemo(this: PhoneApp, pid: string, text: string): Promise<void> {
    await this.mutate(d => {
      const base = memoFor(d, host.chatView(), pid);
      const t = text.trim();
      const memos = { ...(d.memos ?? {}) };
      if (!t) delete memos[pid];
      else memos[pid] = nextMemo(d, host.chatView(), pid, { text: t, upToSeq: base?.upToSeq ?? 0, at: Date.now(), edited: true, ...(base?.basis ? { basis: base.basis } : {}) });
      d.memos = memos;
    });
  },

  /** 新记录攒够了就在后台更新（一次只更新一个人；飞行模式、关掉自动摘要、正在生成时不动） */
  maybeAutoMemo(this: PhoneApp): void {
    const s = this.state;
    if (!s || this.settings.airplane || this.settings.autoMemo === false || this.memoRunning.size || this.status.kind === 'busy') return;
    if (Date.now() - lastCheck < 20_000) return;
    lastCheck = Date.now();
    const chat = host.chatView();
    const pid = Object.keys(s.people).find(id => memoDue(s, chat, id));
    if (pid) void this.updateMemo(pid);
  },

  /** 看看能压缩多少（不改任何东西） */
  compactPreview(this: PhoneApp): CompactPlan | null {
    const s = this.state;
    return s ? compactPlan(s, host.chatView()) : null;
  },

  /** 压缩旧聊天；返回删掉了几条 */
  async compactNow(this: PhoneApp): Promise<number> {
    let n = 0;
    await this.mutate(d => {
      n = applyCompact(d, compactPlan(d, host.chatView()));
    });
    return n;
  },

  /** 检查存档（不改任何东西） */
  checkArchive(this: PhoneApp): CheckItem[] {
    const s = this.state;
    if (!s) return [];
    const fixed = this.migrateFixes.map(t => ({ level: 'info' as const, text: `打开时自动修好了：${t}` }));
    return [...fixed, ...checkArchive(s, host.chatView())];
  },

  /** 修好能修的 */
  async repairArchive(this: PhoneApp): Promise<number> {
    let n = 0;
    await this.mutate(d => {
      n = repairArchive(d, host.chatView());
    });
    return n;
  },
};
