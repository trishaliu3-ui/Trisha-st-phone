import { cloneArchive, hideInactive, restoreHidden, type ChatView } from './archive.ts';
import type { Archive } from './types.ts';

/** 宿主提供的持久化：写入聊天元数据并确认落盘；失败必须抛错。 */
export interface Persister {
  /** light = 非关键数据（已读状态等），可以跳过保存后的回读确认 */
  save(next: Archive, opts?: { light?: boolean }): Promise<void>;
}

/** 异步任务开始时取的凭证；结果返回时据此判断是否已过期。 */
export interface Ticket {
  chatKey: string;
  archiveId: string;
  epoch: number;
  rev: number;
}

export class CommitError extends Error {}

/**
 * 一个聊天对应一个 Store。所有修改串行执行：
 * 在副本上修改 → 持久化确认 → 才替换当前状态。任何一步失败，当前状态保持原样。
 */
export class Store {
  private current: Archive;
  private chain: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(a: Archive) => void>();
  private disposed = false;

  constructor(
    readonly chatKey: string,
    initial: Archive,
    private readonly persister: Persister,
    /** 提供当前楼层时，提交前会先隐藏当前分支里失效的人物和联系人 */
    private readonly chat?: () => ChatView,
  ) {
    this.current = initial;
  }

  get state(): Readonly<Archive> {
    return this.current;
  }

  ticket(): Ticket {
    return { chatKey: this.chatKey, archiveId: this.current.archiveId, epoch: this.current.epoch, rev: this.current.rev };
  }

  /** 凭证所属的聊天、存档、运行代次仍然是当前的。rev 可以已前进（之后有别的提交），由提交时重新校验处理。 */
  isCurrent(t: Ticket): boolean {
    return !this.disposed && t.chatKey === this.chatKey && t.archiveId === this.current.archiveId && t.epoch === this.current.epoch;
  }

  subscribe(fn: (a: Archive) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }

  /**
   * 串行提交。mutate 在副本上修改并返回结果；返回 { changed: false } 时不写盘。
   * ticket 给出时，若已过期则拒绝（迟到结果不写入）。
   */
  commit<T>(mutate: (draft: Archive) => { changed: boolean; value: T }, ticket?: Ticket, opts?: { light?: boolean; capture?: (before: Archive, after: Archive) => void }): Promise<T> {
    const run = async (): Promise<T> => {
      if (this.disposed) throw new CommitError('聊天已切换，提交取消');
      if (ticket && !this.isCurrent(ticket)) throw new CommitError('结果已过期（聊天、分支或存档已变化），已丢弃');
      const draft = cloneArchive(this.current);
      const hidden = this.chat ? hideInactive(draft, this.chat()) : null;
      const { changed, value } = mutate(draft);
      if (hidden) restoreHidden(draft, hidden);
      if (!changed) return value;
      draft.rev = this.current.rev + 1;
      await this.persister.save(draft, opts?.light ? { light: true } : undefined);
      if (this.disposed) throw new CommitError('聊天已切换，提交取消');
      const before = this.current;
      this.current = draft;
      // 5.3 删除后悔一次：把这次提交前后的样子交给调用的人（只是引用，不复制）
      if (opts?.capture) {
        try {
          opts.capture(before, draft);
        } catch (e) {
          console.error('[stphone] capture error', e);
        }
      }
      for (const fn of this.listeners) {
        try {
          fn(this.current);
        } catch (e) {
          console.error('[stphone] listener error', e);
        }
      }
      return value;
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }
}
