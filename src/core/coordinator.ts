import { anchorKey, projectArchive, type ChatView } from './archive.ts';
import type { Archive } from './types.ts';
import { applyProposals, DEFAULT_LIMITS, type Limits, type ProposalResult } from './apply.ts';
import { buildUpdatePrompt, type UpdateInput } from './context.ts';
import type { StickerDef } from './wechat.ts';
import { parseUpdate, repairInstruction } from './protocol.ts';
import { CommitError, type Store } from './store.ts';
import type { EventSource } from './types.ts';

export interface Generator {
  /** 复用酒馆当前连接发一次请求。被中止或失败时抛错。 */
  generate(req: { system: string; user: string; feature?: string }): Promise<string>;
}

export interface JobSpec {
  input: UpdateInput;
  source: EventSource;
  /** 自定义提示词（例如广场），不给就用通用的手机更新提示词 */
  prompt?: (a: Archive, chat: ChatView) => { system: string; user: string };
  /** 自定义去重键 */
  key?: string;
  /** 用哪个功能的 API 设置（update / square / shop / people） */
  feature?: string;
}

export type JobResult =
  | { status: 'done'; results: ProposalResult[] }
  | { status: 'empty' }
  | { status: 'failed'; error: string }
  | { status: 'stale'; error: string };

export interface CoordinatorOptions {
  limits?: Limits;
  /** 格式修复重试次数 */
  repairAttempts?: number;
  refreshCooldownMs?: number;
  now?: () => number;
  /** 当前可用的表情（模型按含义发表情时匹配） */
  stickers?: () => StickerDef[];
}

/**
 * 同一聊天的所有手机更新都经过这里：串行、同范围去重、过期结果丢弃。
 * 插件自己的请求不会再触发新一轮更新（由宿主层只监听正常剧情事件保证）。
 */
export class Coordinator {
  private inflight = new Map<string, Promise<JobResult>>();
  private queue: Promise<unknown> = Promise.resolve();
  private lastRefresh = new Map<string, number>();
  private readonly limits: Limits;
  private readonly repairAttempts: number;
  private readonly cooldown: number;
  private readonly now: () => number;
  private readonly stickers: () => StickerDef[];
  busy = 0;
  onBusyChange?: (busy: number) => void;

  constructor(
    private readonly store: Store,
    private readonly gen: Generator,
    private readonly chat: () => ChatView,
    opts: CoordinatorOptions = {},
  ) {
    this.limits = opts.limits ?? DEFAULT_LIMITS;
    this.repairAttempts = opts.repairAttempts ?? 1;
    this.cooldown = opts.refreshCooldownMs ?? 15_000;
    this.now = opts.now ?? Date.now;
    this.stickers = opts.stickers ?? (() => []);
  }

  static scopeOf(input: { scopePersonId?: string; scopeGroupId?: string; scopeMoments?: boolean }): string {
    return input.scopePersonId ?? input.scopeGroupId ?? (input.scopeMoments ? 'moments' : '*');
  }

  static jobKey(spec: JobSpec): string {
    if (spec.key) return spec.key;
    const scope = Coordinator.scopeOf(spec.input);
    if (spec.input.mode === 'reply' && spec.source.anchor) return `reply:${anchorKey(spec.source.anchor)}`;
    return `${spec.input.mode}:${scope}`;
  }

  /** 刷新冷却剩余毫秒；0 表示可以刷新。 */
  refreshWait(scope = '*'): number {
    const last = this.lastRefresh.get(scope) ?? 0;
    return Math.max(0, last + this.cooldown - this.now());
  }

  submit(spec: JobSpec): Promise<JobResult> {
    const key = Coordinator.jobKey(spec);
    const existing = this.inflight.get(key);
    if (existing) return existing; // 同范围正在处理：合并，不并行生成第二份
    if (spec.input.mode === 'refresh') {
      const scope = Coordinator.scopeOf(spec.input);
      const wait = this.refreshWait(scope);
      if (wait > 0) return Promise.resolve({ status: 'failed', error: `刷新冷却中，还需 ${Math.ceil(wait / 1000)} 秒` });
      this.lastRefresh.set(scope, this.now());
    }
    const p = this.queue.then(() => this.run(spec));
    this.queue = p.catch(() => undefined);
    this.inflight.set(key, p);
    this.setBusy(1);
    void p.finally(() => {
      this.inflight.delete(key);
      this.setBusy(-1);
    });
    return p;
  }

  private setBusy(d: number) {
    this.busy += d;
    this.onBusyChange?.(this.busy);
  }

  private async run(spec: JobSpec): Promise<JobResult> {
    const ticket = this.store.ticket();
    const prompt = spec.prompt
      ? spec.prompt(projectArchive(this.store.state as Archive, this.chat()), this.chat())
      : buildUpdatePrompt(projectArchive(this.store.state as Archive, this.chat()), this.chat(), { ...spec.input, stickers: spec.input.stickers ?? [...new Set(this.stickers().map(s => s.meaning))] });
    let raw: string;
    try {
      raw = await this.gen.generate({ ...prompt, feature: spec.feature ?? 'update' });
    } catch (e) {
      return { status: 'failed', error: `请求失败：${(e as Error).message || '已中止'}` };
    }
    let parsed = parseUpdate(raw);
    for (let i = 0; !parsed.ok && i < this.repairAttempts; i++) {
      try {
        raw = await this.gen.generate({ system: prompt.system, user: `${prompt.user}\n\n${repairInstruction(parsed.error)}`, feature: spec.feature ?? 'update' });
      } catch (e) {
        return { status: 'failed', error: `修复请求失败：${(e as Error).message || '已中止'}` };
      }
      parsed = parseUpdate(raw);
    }
    if (!parsed.ok) return { status: 'failed', error: parsed.error };
    if (!parsed.data.proposals.length) return { status: 'empty' };

    try {
      const results = await this.store.commit(draft => {
        // 提交时按当前最新状态重新校验（权限、拉黑、联系人可能在生成期间变化）
        const r = applyProposals(draft, parsed.data.proposals, {
          chat: this.chat(),
          source: spec.source,
          ...(spec.input.userInput !== undefined ? { userInput: spec.input.userInput } : {}),
          limits: this.limits,
          now: this.now(),
          stickers: this.stickers(),
        });
        const changed = r.some(x => x.outcome === 'committed' || x.outcome === 'needs_info');
        return { changed, value: r };
      }, ticket);
      return { status: 'done', results };
    } catch (e) {
      if (e instanceof CommitError) return { status: 'stale', error: e.message };
      return { status: 'failed', error: `保存失败：${(e as Error).message}` };
    }
  }
}
