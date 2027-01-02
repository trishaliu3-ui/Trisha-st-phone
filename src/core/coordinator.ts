import { anchorKey, isAnchorActive, projectArchive, type ChatView } from './archive.ts';
import type { ShareCatalog } from './share-ref.ts';
import type { Archive } from './types.ts';
import { applyProposals, DEFAULT_LIMITS, type Limits, type ProposalResult } from './apply.ts';
import { buildUpdatePrompt, type UpdateInput } from './context.ts';
import type { StickerDef } from './wechat.ts';
import { isRefusal, parseUpdate, REFUSAL_TEXT } from './protocol.ts';
import { diagnoseReply, repairFor, troubleMessage } from './model-trouble.ts';
import { CommitError, type Store } from './store.ts';
import type { EventSource } from './types.ts';

export interface Generator {
  /** 复用酒馆当前连接发一次请求。被中止或失败时抛错。 */
  generate(req: { system: string; user: string; feature?: string; tag?: string; retry?: boolean }): Promise<string>;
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
  /** 翻 TA 的手机（6.3）：这次请求只收这个人的 their.phone */
  theirPhone?: { person: string; mode: import('./their-phone.ts').SnoopMode };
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
  /** 你音乐里、书架上的东西（人物分享实物用） */
  shareCatalog?: () => ShareCatalog;
  /** 消息太长时怎么办 */
  longMode?: () => 'split' | 'keep' | 'reject';
  /** 群像真的群（4.2，设置里开了才有） */
  groupLife?: () => boolean;
  /** 人物会手滑（4.6，设置里开了才有） */
  humanSlips?: () => boolean;
  /** 表情回应（6.6） */
  reactions?: () => boolean;
  /** 情侣空间（6.2d）：开着时给世界观，关着给 undefined */
  couple?: () => import('./world-style.ts').WorldKind | undefined;
  /** 现在这个聊天的存档（重新载入聊天后是新的一个）：正文后的结果“过期”了，但那一楼没被重新生成时，交给它 */
  currentStore?: () => Store | null;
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
  private readonly shareCatalog: () => ShareCatalog;
  private readonly longMode: () => 'split' | 'keep' | 'reject';
  private readonly currentStore: () => Store | null;
  private readonly groupLife: () => boolean;
  private readonly humanSlips: () => boolean;
  private readonly reactions: () => boolean;
  private readonly couple: () => import('./world-style.ts').WorldKind | undefined;
  busy = 0;
  /** 开始跑一个任务（界面显示“正在从正文更新手机…”） */
  onStart?: (spec: JobSpec) => void;
  private runSeq = 0;
  /** 每次跑完：tag 对应生成记录，status 是一句话，results 是每条提案的结果 */
  onRun?: (tag: string, status: string, results?: ProposalResult[]) => void;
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
    this.shareCatalog = opts.shareCatalog ?? (() => ({}));
    this.longMode = opts.longMode ?? (() => 'split');
    this.currentStore = opts.currentStore ?? (() => null);
    this.groupLife = opts.groupLife ?? (() => false);
    this.humanSlips = opts.humanSlips ?? (() => false);
    this.reactions = opts.reactions ?? (() => false);
    this.couple = opts.couple ?? (() => undefined);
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
    const tag = `run${++this.runSeq}`;
    try {
      this.onStart?.(spec);
    } catch {
      /* 只是显示 */
    }
    const r = await this.runInner(spec, tag);
    try {
      this.onRun?.(tag, r.status === 'done' ? `完成` : r.status === 'empty' ? '模型没有提出改动' : r.error, r.status === 'done' ? r.results : undefined);
    } catch {
      /* 记录失败不影响结果 */
    }
    return r;
  }

  private async runInner(spec: JobSpec, tag: string): Promise<JobResult> {
    const ticket = this.store.ticket();
    const prompt = spec.prompt
      ? spec.prompt(projectArchive(this.store.state as Archive, this.chat()), this.chat())
      : buildUpdatePrompt(projectArchive(this.store.state as Archive, this.chat()), this.chat(), { ...spec.input, ...(this.groupLife() ? { groupLife: true } : {}), ...(this.humanSlips() ? { humanSlips: true } : {}), ...(this.reactions() ? { reactions: true } : {}), ...(this.couple() ? { couple: this.couple()! } : {}), stickers: spec.input.stickers ?? [...new Set(this.stickers().map(s => s.meaning))], shareCatalog: this.shareCatalog() });
    let raw: string;
    try {
      raw = await this.gen.generate({ ...prompt, feature: spec.feature ?? 'update', tag });
    } catch (e) {
      return { status: 'failed', error: `请求失败：${(e as Error).message || '已中止'}` };
    }
    if (isRefusal(raw)) return { status: 'failed', error: REFUSAL_TEXT };
    let parsed = parseUpdate(raw);
    let tries = 0;
    for (let i = 0; !parsed.ok && i < this.repairAttempts; i++) {
      // 按毛病对症说一句：空白就再要一次、断了就少写几条、没标签就只写那个块
      const kind = diagnoseReply(raw, parsed.error);
      try {
        raw = await this.gen.generate({ system: prompt.system, user: `${prompt.user}\n\n${repairFor(kind, parsed.error)}`, feature: spec.feature ?? 'update', tag, retry: true });
      } catch (e) {
        return { status: 'failed', error: `修复请求失败：${(e as Error).message || '已中止'}` };
      }
      tries++;
      if (isRefusal(raw)) return { status: 'failed', error: REFUSAL_TEXT };
      parsed = parseUpdate(raw);
    }
    if (!parsed.ok) return { status: 'failed', error: troubleMessage(diagnoseReply(raw, parsed.error), parsed.error, { retried: tries > 0 }) };
    if (!parsed.data.proposals.length) return { status: 'empty' };

    const proposals = parsed.data.proposals;
    const commitTo = (store: Store, t?: typeof ticket) =>
      store.commit(draft => {
        // 提交时按当前最新状态重新校验（权限、拉黑、联系人可能在生成期间变化）
        const r = applyProposals(draft, proposals, {
          chat: this.chat(),
          source: spec.source,
          ...(spec.input.userInput !== undefined ? { userInput: spec.input.userInput } : {}),
          ...(spec.input.replyText && !spec.input.replyText.startsWith('（正文原文没有交给手机') ? { storyText: spec.input.replyText } : {}),
          limits: this.limits,
          now: this.now(),
          stickers: this.stickers(),
          shareCatalog: this.shareCatalog(),
          longMode: this.longMode(),
          ...(spec.input.scopePersonId ? { scopePerson: spec.input.scopePersonId } : {}),
          ...(spec.input.extractOnly ? { extractOnly: true } : {}),
          ...(spec.input.wake ? { wakeAll: true } : {}),
          ...(this.groupLife() ? { groupLife: true } : {}),
          ...(this.humanSlips() ? { humanSlips: true } : {}),
          ...(this.reactions() ? { reactions: true } : {}),
          ...(this.couple() ? { couple: this.couple()! } : {}),
          ...(spec.theirPhone ? { theirPhone: spec.theirPhone } : {}),
        });
        const changed = r.some(x => x.outcome === 'committed' || x.outcome === 'needs_info');
        return { changed, value: r };
      }, t);
    try {
      return { status: 'done', results: await commitTo(this.store, ticket) };
    } catch (e) {
      if (!(e instanceof CommitError)) return { status: 'failed', error: `保存失败：${(e as Error).message}` };
      // “过期”（聊天重新载入、存档恢复过）：只要那一楼正文没被重新生成，结果照样收下（按现在的存档重新校验）
      const anchor = spec.source.kind === 'reply' ? spec.source.anchor : null;
      const now = anchor && isAnchorActive(anchor, this.chat()) ? (this.currentStore() ?? null) : null;
      if (!now) return { status: 'stale', error: e.message };
      try {
        return { status: 'done', results: await commitTo(now) };
      } catch (e2) {
        return e2 instanceof CommitError ? { status: 'stale', error: e2.message } : { status: 'failed', error: `保存失败：${(e2 as Error).message}` };
      }
    }
  }
}
