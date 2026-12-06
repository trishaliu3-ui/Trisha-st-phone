import { loadArchive, projectArchive } from './core/archive.ts';
import {
  DEFAULT_LIMITS,
  ensureCharacterPerson,
  markConvRead,
  userAddContact,
  userConfirmPending,
  userCreatePerson,
  userDeleteConversation,
  userDeleteMessage,
  userDiscardPending,
  userRevokeEvents,
  userSendDm,
  userSetBlocked,
  userUpdatePerson,
  type ApplyContext,
  type OpResult,
} from './core/apply.ts';
import { buildInjection, markCounted } from './core/context.ts';
import { Coordinator, type JobResult } from './core/coordinator.ts';
import { newId } from './core/archive.ts';
import { Store } from './core/store.ts';
import type { Archive, EventSource, Person } from './core/types.ts';
import * as host from './host/st.ts';
import type { Settings } from './settings.ts';
import {
  userAdjustWallet,
  userComment,
  userConfirmTransfer,
  userCreateGroup,
  userGroupSend,
  userInitWallet,
  userInviteToGroup,
  userKickFromGroup,
  userLeaveGroup,
  userRenameGroup,
  userRespondFriendRequest,
  userSendFriendRequest,
  userPostMoment,
  userRespondTransfer,
  userSendTransfer,
  userToggleLike,
} from './core/social.ts';

export interface Scope {
  personId?: string;
  groupId?: string;
  moments?: boolean;
}

const TIME_WORDS = /第二天|次日|翌日|隔天|几天后|一周后|几个小时|过了很久|过了一会|傍晚|深夜|半夜|天亮|第二天早上|放学后|下班后|周末/;
const PHONE_WORDS = /手机|消息|微信|短信|私聊|聊天框|发了|回复|打字|屏幕|通知|联系方式|加好友|好友|电话号|号码|未读|拉黑/;

export type Status = { kind: 'idle' } | { kind: 'busy'; text: string } | { kind: 'error'; text: string } | { kind: 'info'; text: string };

/**
 * 插件运行时：每个聊天一个 Store + Coordinator；负责把酒馆事件接到数据核心上。
 */
export class PhoneApp {
  store: Store | null = null;
  coord: Coordinator | null = null;
  loadError: string | null = null;
  status: Status = { kind: 'idle' };
  /** 正在等待对方回复的人物 */
  typing = new Set<string>();
  private listeners = new Set<() => void>();
  private pendingInjection: { key: string; ids: string[] } | null = null;
  private replyTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private unsub: (() => void) | null = null;
  /** 距上次正文后更新过了几轮 */
  private sinceUpdate = 0;

  constructor(readonly settings: Settings) {}

  // ---------- 订阅 ----------
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (e) {
        console.error('[stphone]', e);
      }
    }
  }
  setStatus(s: Status): void {
    this.status = s;
    this.emit();
  }

  private projected: { raw: Archive; sig: string; view: Archive } | null = null;

  /** 当前分支看到的存档：被重新生成掉的回复里出现的人物和联系人不显示 */
  get state(): Readonly<Archive> | null {
    const raw = this.store?.state as Archive | undefined;
    if (!raw) return null;
    const chat = host.chatView();
    const sig = chat.messages.map(m => `${m.mid}#${m.swipe}`).join(',');
    if (this.projected?.raw !== raw || this.projected.sig !== sig) this.projected = { raw, sig, view: projectArchive(raw, chat) };
    return this.projected.view;
  }

  chat() {
    return host.chatView();
  }

  // ---------- 聊天切换 ----------
  loadChat(): void {
    this.unsub?.();
    this.store?.dispose();
    this.store = null;
    this.coord = null;
    this.loadError = null;
    this.pendingInjection = null;
    for (const t of this.replyTimers.values()) clearTimeout(t);
    this.replyTimers.clear();
    this.typing.clear();
    host.setInjection('', this.settings.injectDepth);
    if (!host.hasChat()) {
      this.emit();
      return;
    }
    const meta = host.ctx().chatMetadata ?? {};
    const res = loadArchive(meta[host.META_KEY], host.integrity());
    if (res.kind === 'unsupported') {
      this.loadError = res.reason; // 不覆盖无法识别的存档
      this.emit();
      return;
    }
    const store = new Store(host.chatKey(), res.archive, host.makePersister({ verify: () => this.settings.verifySave }), () => host.chatView());
    this.store = store;
    const coord = new Coordinator(store, { generate: host.generateQuiet }, () => host.chatView(), { limits: DEFAULT_LIMITS });
    coord.onBusyChange = n => this.setStatus(n > 0 ? { kind: 'busy', text: '手机更新中…' } : this.status.kind === 'busy' ? { kind: 'idle' } : this.status);
    this.coord = coord;
    this.unsub = store.subscribe(() => this.emit());
    this.emit();
  }

  // ---------- 正文前注入 ----------
  onGenerationStarted(type: string, opts: any, dryRun: boolean): void {
    if (dryRun || type === 'quiet' || opts?.quiet_prompt || !this.store) return;
    if (!this.settings.inject) {
      host.setInjection('', this.settings.injectDepth);
      return;
    }
    const inj = buildInjection(this.state as Archive, host.chatView());
    host.setInjection(inj.text, this.settings.injectDepth);
    this.pendingInjection = { key: this.store.chatKey, ids: inj.newEventIds };
  }

  // ---------- 正文完成后 ----------
  async onMessageReceived(index: number, type: string): Promise<void> {
    const store = this.store;
    if (!store) return;
    const anchor = host.replyAnchor(index);
    if (!anchor) return;
    const pending = this.pendingInjection;
    this.pendingInjection = null;
    if (pending && pending.key === store.chatKey && pending.ids.length) {
      try {
        await store.commit(d => ({ changed: markCounted(d, pending.ids, anchor), value: null }));
      } catch (e) {
        console.warn('[stphone] 标记已计入失败', e);
      }
    }
    if (!['normal', 'swipe', 'regenerate', undefined, ''].includes(type)) return; // continue/impersonate 等不触发
    const mode = this.settings.autoUpdate;
    if (mode === 'off' || !this.coord) return;
    const reply = String(host.messageAt(index)?.mes ?? '');
    const userInput = host.lastUserTextBefore(index);
    const mentioned = PHONE_WORDS.test(`${userInput ?? ''}\n${reply}`);
    const timePassed = TIME_WORDS.test(reply);
    this.sinceUpdate += 1;
    // 智能：正文提到手机、剧情时间明显推进，或隔了几轮没检查时，才请人物看看要不要主动发消息/发圈
    if (mode === 'mention' && !mentioned) return;
    if (mode === 'smart' && !mentioned && !timePassed && this.sinceUpdate < Math.max(1, this.settings.updateEvery)) return;
    this.sinceUpdate = 0;
    const { user, char } = host.names();
    const source: EventSource = { kind: 'reply', requestId: newId('rq'), anchor };
    const res = await this.coord.submit({
      input: {
        mode: 'reply',
        charName: char,
        userName: user,
        lore: host.loreExcerpt(),
        recentStory: host.recentStory(index),
        replyText: reply,
        ...(userInput !== undefined ? { userInput } : {}),
      },
      source,
    });
    this.report(res, '正文后更新');
  }

  private report(res: JobResult, label: string): void {
    if (res.status === 'failed') this.setStatus({ kind: 'error', text: `${label}失败：${res.error}` });
    else if (res.status === 'stale') this.setStatus({ kind: 'info', text: `${label}结果已过期，已丢弃` });
    else if (res.status === 'empty') this.setStatus({ kind: 'info', text: '暂无新内容' });
    else {
      const n = res.results.filter(r => r.outcome === 'committed').length;
      const pending = res.results.filter(r => r.outcome === 'needs_info').length;
      this.setStatus({ kind: 'info', text: n || pending ? `新增 ${n} 条${pending ? `，${pending} 条待确认` : ''}` : '暂无新内容' });
    }
  }

  // ---------- 玩家操作 ----------
  private opCtx(): ApplyContext {
    return { chat: host.chatView(), source: { kind: 'phone_op', requestId: newId('op'), anchor: host.opsAnchor() }, limits: DEFAULT_LIMITS, now: Date.now() };
  }

  private async op(fn: (d: Archive, c: ApplyContext) => OpResult): Promise<OpResult> {
    if (!this.store) return { ok: false, reason: '没有打开的聊天' };
    const c = this.opCtx();
    try {
      return await this.store.commit(d => {
        const r = fn(d, c);
        return { changed: r.ok && !r.duplicate, value: r };
      });
    } catch (e) {
      return { ok: false, reason: `保存失败：${(e as Error).message}` };
    }
  }

  async send(personId: string, text: string, opId: string, kind: 'text' | 'image' = 'text'): Promise<OpResult> {
    const r = await this.op((d, c) => userSendDm(d, c, opId, personId, text, kind));
    if (r.ok && !r.duplicate && this.settings.autoReply) this.scheduleReply({ personId });
    return r;
  }

  /** 回应范围：私聊对象、群，或朋友圈 */
  static scopeKey(scope: Scope): string {
    return scope.personId ?? scope.groupId ?? 'moments';
  }

  /** 连续操作时合并：最后一次操作 1.5 秒后才请求对方回应。 */
  private scheduleReply(scope: Scope): void {
    const key = PhoneApp.scopeKey(scope);
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    if (!scope.moments) this.typing.add(key);
    this.emit();
    this.replyTimers.set(
      key,
      setTimeout(() => {
        this.replyTimers.delete(key);
        void this.requestReply(scope);
      }, 1500),
    );
  }

  private scopeInput(scope: Scope) {
    return {
      ...(scope.personId ? { scopePersonId: scope.personId } : {}),
      ...(scope.groupId ? { scopeGroupId: scope.groupId } : {}),
      ...(scope.moments ? { scopeMoments: true } : {}),
    };
  }

  private async requestReply(scope: Scope): Promise<void> {
    if (!this.coord) return;
    const key = PhoneApp.scopeKey(scope);
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    if (!scope.moments) this.typing.add(key);
    this.emit();
    const res = await this.coord.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: host.loreExcerpt(), recentStory: host.recentStory(chat.length), ...this.scopeInput(scope) },
      source: { kind: 'phone_reply', requestId: newId('rq'), anchor: host.opsAnchor() },
    });
    this.typing.delete(key);
    // 对方没回是很自然的事，不弹“暂无新内容”
    if (res.status === 'empty') return this.setStatus({ kind: 'idle' });
    this.report(res, scope.moments ? '朋友圈互动' : '对方回复');
  }

  async refresh(scope: Scope = {}): Promise<void> {
    if (!this.coord) return;
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    const key = scope.personId ?? scope.groupId;
    if (key) this.typing.add(key);
    this.setStatus({ kind: 'busy', text: '刷新中…' });
    const res = await this.coord.submit({
      input: { mode: 'refresh', charName: char, userName: user, lore: host.loreExcerpt(), recentStory: host.recentStory(chat.length), ...this.scopeInput(scope) },
      source: { kind: 'refresh', requestId: newId('rq'), anchor: host.opsAnchor() },
    });
    if (key) this.typing.delete(key);
    this.report(res, '刷新');
  }

  refreshWait(scope: Scope = {}): number {
    return this.coord?.refreshWait(Coordinator.scopeOf(this.scopeInput(scope))) ?? 0;
  }

  // ---------- 群聊 ----------
  createGroup(name: string, members: string[]) {
    return this.op((d, c) => userCreateGroup(d, c, newId('op'), name, members));
  }

  async groupSend(groupId: string, text: string, opId: string, kind: 'text' | 'image' = 'text', replyTo?: string): Promise<OpResult> {
    const r = await this.op((d, c) => userGroupSend(d, c, opId, groupId, text, kind, replyTo));
    if (r.ok && !r.duplicate && this.settings.autoReply) this.scheduleReply({ groupId });
    return r;
  }

  inviteToGroup(groupId: string, members: string[]) {
    return this.op((d, c) => userInviteToGroup(d, c, newId('op'), groupId, members));
  }

  kickFromGroup(groupId: string, members: string[]) {
    return this.op((d, c) => userKickFromGroup(d, c, newId('op'), groupId, members));
  }

  renameGroup(groupId: string, name: string) {
    return this.op((d, c) => userRenameGroup(d, c, newId('op'), groupId, name));
  }

  // ---------- 好友申请 ----------
  async sendFriendRequest(personId: string, greeting: string): Promise<OpResult> {
    const r = await this.op((d, c) => userSendFriendRequest(d, c, newId('op'), personId, greeting));
    if (r.ok && this.settings.autoReply) this.scheduleReply({ personId });
    return r;
  }

  respondFriendRequest(requestId: string, accept: boolean) {
    return this.op((d, c) => userRespondFriendRequest(d, c, newId('op'), requestId, accept));
  }

  /** 只写一句设定，让模型补全人物资料（名字、设定、说话习惯），结果交给玩家修改后再保存 */
  async completePerson(seed: string): Promise<{ name: string; summary: string; speechStyle: string } | string> {
    const { user } = host.names();
    const system = `你在帮玩家为角色扮演里的手机通讯录补全一个人物。只根据玩家给的一句话和角色设定摘录补全，不要编造与{{user}}的共同经历或确定关系。只输出 JSON：{"name":"姓名或称呼","summary":"一句人物设定（不超过60字）","speechStyle":"说话习惯（不超过40字）"}`.replaceAll('{{user}}', user);
    const prompt = `【角色设定摘录】\n${host.loreExcerpt(1500) || '（无）'}\n\n【玩家给的一句话】\n${seed}`;
    try {
      const raw = await host.generateQuiet({ system, user: prompt });
      const m = raw.match(/\{[\s\S]*\}/);
      const j = m ? JSON.parse(m[0]) : null;
      if (!j || typeof j !== 'object') return '没有得到可用的结果，可以再试一次';
      return { name: String(j.name ?? '').slice(0, 40), summary: String(j.summary ?? '').slice(0, 120), speechStyle: String(j.speechStyle ?? '').slice(0, 80) };
    } catch (e) {
      return `请求失败：${(e as Error).message || '已中止'}`;
    }
  }

  leaveGroup(groupId: string) {
    return this.op((d, c) => userLeaveGroup(d, c, newId('op'), groupId));
  }

  // ---------- 朋友圈 ----------
  async postMoment(text: string, image: string, visibility: 'all' | 'private'): Promise<OpResult> {
    const r = await this.op((d, c) => userPostMoment(d, c, newId('op'), text, image, visibility));
    if (r.ok && visibility === 'all' && this.settings.autoReply) this.scheduleReply({ moments: true });
    return r;
  }

  toggleLike(postId: string) {
    return this.op((d, c) => userToggleLike(d, c, newId('op'), postId));
  }

  async comment(postId: string, text: string, replyTo?: string): Promise<OpResult> {
    const r = await this.op((d, c) => userComment(d, c, newId('op'), postId, text, replyTo));
    if (r.ok && this.settings.autoReply) this.scheduleReply({ moments: true });
    return r;
  }

  // ---------- 钱包与转账 ----------
  initWallet(amount: string, currency: string) {
    return this.op((d, c) => userInitWallet(d, c, newId('op'), amount, currency));
  }

  adjustWallet(delta: string, note: string) {
    return this.op((d, c) => userAdjustWallet(d, c, newId('op'), delta, note));
  }

  async sendTransfer(personId: string, amount: string, note: string, opId: string): Promise<OpResult> {
    const r = await this.op((d, c) => userSendTransfer(d, c, opId, personId, amount, note));
    if (r.ok && !r.duplicate && this.settings.autoReply) this.scheduleReply({ personId });
    return r;
  }

  confirmTransfer(eventId: string) {
    return this.op((d, c) => userConfirmTransfer(d, c, eventId));
  }

  respondTransfer(transferId: string, action: 'accept' | 'return') {
    return this.op((d, c) => userRespondTransfer(d, c, newId('op'), transferId, action));
  }

  setBlocked(personId: string, blocked: boolean) {
    return this.op((d, c) => userSetBlocked(d, c, newId('op'), personId, blocked));
  }

  /** 当前角色卡对应的人物；没有就创建（来源记为角色卡） */
  async ensureCharacter(): Promise<string | null> {
    const { char } = host.names();
    if (!char) return null;
    const fields = (() => {
      try {
        return host.ctx().getCharacterCardFields?.() ?? {};
      } catch {
        return {};
      }
    })();
    const summary = String(fields.personality || fields.description || '').slice(0, 120);
    let pid: string | null = null;
    await this.op(d => {
      const p = ensureCharacterPerson(d, char, summary);
      pid = p.id;
      return { ok: true, eventId: p.id, duplicate: false };
    });
    return pid;
  }

  async addCharacterContact(mode: 'direct' | 'request' = 'direct', greeting = ''): Promise<OpResult> {
    const pid = await this.ensureCharacter();
    if (!pid) return { ok: false, reason: '当前没有角色' };
    return mode === 'direct' ? this.addContact(pid) : this.sendFriendRequest(pid, greeting);
  }

  addContact(personId: string) {
    return this.op((d, c) => userAddContact(d, c, newId('op'), personId));
  }

  async createPerson(input: { name: string; summary: string; speechStyle?: string; remark?: string; addContact: boolean }): Promise<OpResult> {
    return this.op((d, c) => {
      const p = userCreatePerson(d, input);
      if (typeof p === 'string') return { ok: false, reason: p };
      if (!input.addContact) return { ok: true, eventId: p.id, duplicate: false };
      const r = userAddContact(d, c, newId('op'), p.id);
      if (r.ok && input.remark) userUpdatePerson(d, p.id, { remark: input.remark });
      return r;
    });
  }

  async updatePerson(personId: string, patch: Parameters<typeof userUpdatePerson>[2]): Promise<OpResult> {
    return this.op(d => (userUpdatePerson(d, personId, patch) ? { ok: true, eventId: personId, duplicate: false } : { ok: false, reason: '人物不存在' }));
  }

  private readTimer: ReturnType<typeof setTimeout> | undefined;
  private readPending = new Set<string>();

  /** 已读状态合并写入（1 秒内多次只写一次），属于轻量数据，不做保存后的回读确认 */
  async markRead(convId: string): Promise<void> {
    if (!this.store) return;
    const s = this.store.state;
    if ((s.convs[convId]?.readSeq ?? 0) >= s.seq) return;
    this.readPending.add(convId);
    clearTimeout(this.readTimer);
    this.readTimer = setTimeout(() => {
      const ids = [...this.readPending];
      this.readPending.clear();
      void this.store
        ?.commit(d => ({ changed: ids.map(id => markConvRead(d, id)).some(Boolean), value: null }), undefined, { light: true })
        .catch(() => undefined);
    }, 1000);
  }

  deleteMessage(eventId: string) {
    return this.op(d => (userDeleteMessage(d, eventId) ? { ok: true, eventId, duplicate: false } : { ok: false, reason: '无法删除' }));
  }

  deleteConversation(convId: string) {
    return this.op(d => (userDeleteConversation(d, convId) ? { ok: true, eventId: convId, duplicate: false } : { ok: false, reason: '会话不存在' }));
  }

  confirmPending(eventId: string, text?: string) {
    return this.op((d, c) => userConfirmPending(d, eventId, text, c.chat));
  }

  discardPending(eventId: string) {
    return this.op(d => (userDiscardPending(d, eventId) ? { ok: true, eventId, duplicate: false } : { ok: false, reason: '无法放弃' }));
  }

  /** 撤销一条互动。已被正文计入时返回 needsRollback，由界面让玩家选择。 */
  async revoke(eventId: string, force = false): Promise<{ ok: boolean; needsRollback: boolean; reason?: string }> {
    if (!this.store) return { ok: false, needsRollback: false, reason: '没有打开的聊天' };
    try {
      return await this.store.commit(d => {
        const r = userRevokeEvents(d, host.chatView(), [eventId], { force });
        return { changed: r.revoked.length > 0, value: { ok: r.revoked.length > 0, needsRollback: r.needsRollback.length > 0 } };
      });
    } catch (e) {
      return { ok: false, needsRollback: false, reason: (e as Error).message };
    }
  }

  people(): Person[] {
    return Object.values(this.store?.state.people ?? {});
  }
}
