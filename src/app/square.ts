/** 广场：账号、发帖、互动、生成路人内容（PhoneApp 的方法，按功能拆出来；在 app.ts 里合并回去） */
import { type OpResult } from '../core/apply.ts';
import { newId } from '../core/archive.ts';
import * as host from '../host/st.ts';
import { userSqDm, userSqFollow, userSqPost, userSqToggle, squareState, type SquareState } from '../core/square.ts';
import { dueLotteries, drawDueLotteries } from '../core/square-due.ts';
import { buildSquarePrompt, type SquareMode } from '../core/square-prompt.ts';
import type { SqMe } from '../core/types.ts';
import type { PhoneApp } from '../app.ts';

/** 正在开奖（op 里又触发 onChange 时不重复开） */
let lotterySweeping = false;

export const squareMethods = {
  square(this: PhoneApp): SquareState {
    return squareState(this.state!, host.chatView());
  },

  setSqMe(this: PhoneApp, patch: Partial<SqMe>): Promise<OpResult> {
    return this.op(d => {
      const cur: SqMe = { handle: '', name: '', ...(d.sqMe ?? {}) };
      const next: SqMe = { ...cur };
      if (patch.name !== undefined) next.name = patch.name.trim().slice(0, 30);
      if (patch.handle !== undefined) next.handle = patch.handle.trim().replace(/^@/, '').replace(/\s+/g, '_').slice(0, 24);
      if (patch.bio !== undefined) next.bio = patch.bio.trim().slice(0, 120);
      if (patch.avatar !== undefined) next.avatar = patch.avatar || undefined;
      if (patch.seenSeq !== undefined) next.seenSeq = patch.seenSeq;
      for (const k of ['locked', 'public'] as const) if (patch[k] !== undefined) next[k] = patch[k];
      if (patch.dmFrom !== undefined) next.dmFrom = patch.dmFrom;
      for (const k of ['muted', 'blocked', 'mutedWords'] as const) if (patch[k] !== undefined) next[k] = [...new Set(patch[k]!.map(x => x.trim()).filter(Boolean))].slice(0, 200);
      if (!next.avatar) delete next.avatar;
      if (!next.bio) delete next.bio;
      if (!next.name) return { ok: false, reason: '网名不能为空' };
      if (!next.handle) next.handle = `user${Math.random().toString(36).slice(2, 8)}`;
      d.sqMe = next;
      return { ok: true, eventId: 'sqme', duplicate: false };
    });
  },

  markSqSeen(this: PhoneApp): void {
    const top = this.square().notices[0];
    if (top && (this.state?.sqMe?.seenSeq ?? 0) < top.seq) void this.setSqMe({ seenSeq: top.seq });
  },

  async sqPost(this: PhoneApp, input: { text: string; image?: string; replyTo?: string; quote?: string }): Promise<OpResult> {
    const r = await this.op((d, c) => userSqPost(d, c, newId('op'), input));
    if (r.ok && !r.duplicate) this.sqAfterUser({ mode: 'react', post: r.eventId });
    return r;
  },

  sqToggle(this: PhoneApp, kind: 'like' | 'repost', postId: string): Promise<OpResult> {
    return this.op((d, c) => userSqToggle(d, c, newId('op'), kind, postId));
  },

  sqFollow(this: PhoneApp, account: string, follow: boolean): Promise<OpResult> {
    return this.op((d, c) => userSqFollow(d, c, newId('op'), account, follow));
  },

  async sqDm(this: PhoneApp, account: string, text: string): Promise<OpResult> {
    const r = await this.op((d, c) => userSqDm(d, c, newId('op'), account, text));
    if (r.ok && !r.duplicate) this.sqAfterUser({ mode: 'dm', account });
    return r;
  },

  /** 玩家在广场上做了事之后，按回复方式决定什么时候生成别人的反应 */
  sqAfterUser(this: PhoneApp, job: { mode: SquareMode; post?: string; account?: string }): void {
    const key = `sq:${job.mode}:${job.post ?? job.account ?? ''}`;
    const mode = this.settings.autoReply && !this.settings.airplane ? this.settings.replyMode : 'manual';
    if (mode !== 'auto') {
      if (job.post) this.sqAwaiting.add(job.post);
      if (job.account) this.sqAwaiting.add(job.account);
      this.emit();
      return;
    }
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    this.sqBusy.add(key);
    this.emit();
    this.replyTimers.set(
      key,
      setTimeout(
        () => {
          this.replyTimers.delete(key);
          void this.sqGenerate(job.mode, job, true);
        },
        Math.max(1, this.settings.replyDelay || 6) * 1000,
      ),
    );
  },

  /** 抽奖帖发出去一天（剧情时间）后开奖；没有到点的什么都不做（不保存） */
  async sweepLottery(this: PhoneApp): Promise<number> {
    const s = this.state;
    if (!s || lotterySweeping || !s.events.some(e => e.type === 'sq.post' && /抽/.test(String(e.payload.text ?? '')))) return 0;
    if (!dueLotteries(s, host.chatView()).length) return 0;
    lotterySweeping = true;
    try {
      let n = 0;
      await this.op((d, c) => {
        n = drawDueLotteries(d, c).length;
        return { ok: true, eventId: 'lottery', duplicate: !n };
      });
      return n;
    } finally {
      lotterySweeping = false;
    }
  },

  sqBusyKey(this: PhoneApp, mode: SquareMode, target = ''): string {
    return `sq:${mode}:${target}`;
  },

  /** 生成广场内容：首页、热搜、话题、账号主页、反应、私信回复 */
  async sqGenerate(this: PhoneApp, mode: SquareMode, opts: { tag?: string; account?: string; post?: string } = {}, quiet = false): Promise<void> {
    if (!this.coord) return;
    const target = opts.post ?? opts.account ?? opts.tag ?? '';
    const key = this.sqBusyKey(mode, target);
    if (opts.post) this.sqAwaiting.delete(opts.post);
    if (opts.account) this.sqAwaiting.delete(opts.account);
    this.sqBusy.add(key);
    if (!quiet) this.setStatus({ kind: 'busy', text: '广场加载中…' });
    else this.emit();
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    const sqInput = { mode, charName: char, userName: user, lore: host.loreExcerpt(), memory: this.memory(), recentStory: host.recentStory(chat.length), foreign: this.settings.square.foreign, batch: this.settings.square.batch, platform: this.settings.square.platform ?? 'auto', ...(this.settings.square.live === true ? { live: true } : {}), ...opts };
    const res = await this.coord.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: '', recentStory: [] },
      source: { kind: mode === 'react' || mode === 'dm' ? 'phone_reply' : 'refresh', requestId: newId('rq'), anchor: host.opsAnchor() },
      prompt: (a, c) => buildSquarePrompt(a, c, sqInput),
      key,
      feature: 'square',
    });
    this.sqBusy.delete(key);
    if (quiet && res.status === 'empty') return this.setStatus({ kind: 'idle' });
    this.report(res, '广场');
  },
};

export type SquareMethods = typeof squareMethods;
