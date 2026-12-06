import { loadArchive, projectArchive } from './core/archive.ts';
import { chatLines, cleanStory, storyMeta } from './core/storytext.ts';
import { chatLineProposals } from './core/storychat.ts';
import {
  applyProposals,
  DEFAULT_LIMITS,
  ensureCharacterPerson,
  markConvRead,
  userAddContact,
  userConfirmPending,
  userCreatePerson,
  userDeleteConversation,
  userDeleteMessage,
  userDeletePerson,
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
import { allStickers } from './stickers.ts';
import { userGrabRedPacket, userPat, userRecall, userSendRedPacket } from './core/wechat.ts';
import type { MeProfile, MsgKind, PersonSource, ShareContent } from './core/types.ts';
import { userEditPersona } from './core/persona.ts';
import { parseStoryTime, parts, setClock, storyNow, userSetClock, type ClockInput } from './core/clock.ts';
import { userAddCalendar, userRemoveCalendar } from './core/calendar.ts';
import type { SendOpts } from './core/apply.ts';
import { userSqDm, userSqFollow, userSqPost, userSqToggle, squareState, type SquareState } from './core/square.ts';
import { buildSquarePrompt, type SquareMode } from './core/square-prompt.ts';
import type { Fav, GameKind, GameSession, SqMe } from './core/types.ts';
import { cartAdd, cartOf, describeOrder, shopState, userOrder, userRefund, userReview, type ShopState } from './core/shop.ts';
import { buildShopPrompt, type ShopMode } from './core/shop-prompt.ts';
import { mailPartyName, mailState, userSendMail, type Mail } from './core/mail.ts';
import { buildMailPrompt } from './core/mail-prompt.ts';
import { buildCallPrompt, callBlocker, callState, cleanSpoken, userCallLog, type CallPromptInput } from './core/calls.ts';
import { buildDatingChatPrompt, buildProfilesPrompt, cleanProfiles, datingOf, swipe, type DatingState } from './core/dating.ts';
import { buildGamePrompt, gameOf, newGame, userGameResult } from './core/games.ts';
import { parseAmount, walletState } from './core/social.ts';

/** 模型生成的人物草稿（导入、生成、摇一摇共用） */
export interface PersonDraft {
  name: string;
  summary: string;
  speechStyle: string;
  signature: string;
  /** 与 {{user}} 的关系（只作参考，不写成既定事实） */
  relation?: string;
  /** 摇一摇：距离 */
  distance?: string;
  /** 已故 / 失踪：不能加为联系人，也不会主动发消息 */
  status?: 'dead' | 'missing';
  /** {{user}} 是否认识 */
  knows?: 'yes' | 'no' | 'unclear';
  note?: string;
  birthday?: string;
}

function toDraft(j: any): PersonDraft | null {
  const name = String(j?.name ?? '').trim().slice(0, 40);
  if (!name) return null;
  return {
    name,
    summary: String(j.summary ?? '').trim().slice(0, 160),
    speechStyle: String(j.speechStyle ?? '').trim().slice(0, 80),
    signature: String(j.signature ?? '').trim().slice(0, 40),
    ...(j.relation ? { relation: String(j.relation).slice(0, 60) } : {}),
    ...(j.distance ? { distance: String(j.distance).slice(0, 20) } : {}),
    ...(j.status === 'dead' || j.status === 'missing' ? { status: j.status } : {}),
    ...(j.knows === 'yes' || j.knows === 'no' || j.knows === 'unclear' ? { knows: j.knows } : {}),
    ...(j.note ? { note: String(j.note).slice(0, 40) } : {}),
    ...(/^\d{2}-\d{2}$/.test(String(j.birthday ?? '')) ? { birthday: String(j.birthday) } : {}),
  };
}

/** 从模型输出里取第一个 JSON（对象或数组） */
function parseJson(raw: string): any {
  const t = raw.replace(/```(?:json)?/gi, '');
  const a = t.indexOf('[');
  const o = t.indexOf('{');
  const start = a >= 0 && (o < 0 || a < o) ? a : o;
  if (start < 0) return null;
  const end = t.lastIndexOf(t[start] === '[' ? ']' : '}');
  if (end <= start) return null;
  try {
    return JSON.parse(t.slice(start, end + 1));
  } catch {
    return null;
  }
}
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
    this.scheduleDeliveryCheck();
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
    void host.refreshLoreMemory();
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
    const coord = new Coordinator(store, { generate: host.generateQuiet }, () => host.chatView(), { limits: DEFAULT_LIMITS, stickers: () => allStickers(this.settings) });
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
    const inj = buildInjection(this.state as Archive, host.chatView(), { festivals: this.settings.festivals });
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
    const rawReply = String(host.messageAt(index)?.mes ?? '');
    void host.refreshLoreMemory();
    const userInputEarly = host.lastUserTextBefore(index);
    // 正文里固定格式的线上聊天：直接记进手机（不调用模型）
    let parsedChat = 0;
    const lines = ['normal', 'swipe', 'regenerate', undefined, ''].includes(type) ? chatLines(cleanStory(rawReply)) : [];
    if (lines.length) {
      try {
        parsedChat = await store.commit(d => {
          const c: ApplyContext = { chat: host.chatView(), source: { kind: 'reply', requestId: newId('rq'), anchor }, limits: { ...DEFAULT_LIMITS, maxMessages: 30 }, now: Date.now(), ...(userInputEarly !== undefined ? { userInput: userInputEarly } : {}) };
          const props = chatLineProposals(d, c.chat, lines, host.names());
          if (!props.length) return { changed: false, value: 0 };
          const r = applyProposals(d, props, c);
          const n = r.filter(x => x.outcome === 'committed' || x.outcome === 'needs_info').length;
          return { changed: n > 0, value: n };
        });
      } catch (e) {
        console.warn('[stphone] 读取正文里的聊天失败', e);
      }
    }
    // MVU 变量里有剧情时间就直接用；没有 MVU 时看正文后的状态栏 / 日历栏 / 摘要里写的时间（都不调用模型）
    try {
      const meta = storyMeta(rawReply);
      const fromVar = host.mvuClock(index, { time: this.settings.mvuTimePath, place: this.settings.mvuPlacePath, weather: this.settings.mvuWeatherPath });
      const mv = fromVar ?? (meta.time && this.settings.statusTime !== false ? { text: meta.time, ...(meta.place ? { place: meta.place.slice(0, 40) } : {}) } : null);
      if (mv) {
        await store.commit(d => {
          const c: ApplyContext = { chat: host.chatView(), source: { kind: 'reply', requestId: newId('rq'), anchor }, limits: DEFAULT_LIMITS, now: Date.now() };
          const prev = storyNow(d, c.chat);
          const minutes = parseStoryTime(mv.text, prev.source === 'real' ? null : prev.minutes);
          if (minutes === null) return { changed: false, value: null };
          const label = /\d/.test(mv.text) || /[月日点时]/.test(mv.text) ? undefined : mv.text;
          const e = setClock(d, c, { minutes, source: fromVar ? 'mvu' : 'story', ...(label ? { label } : {}), ...(mv.place ? { place: mv.place } : {}), ...(mv.weather ? { weather: mv.weather } : {}) });
          return { changed: !!e, value: null };
        });
      }
    } catch (e) {
      console.warn('[stphone] 读取 MVU 时间失败', e);
    }
    if (!['normal', 'swipe', 'regenerate', undefined, ''].includes(type)) return; // continue/impersonate 等不触发
    const reply = cleanStory(rawReply);
    const userInput = host.lastUserTextBefore(index);
    const mode = this.settings.autoUpdate;
    if (mode === 'off' || !this.coord) return;
    const mentioned = PHONE_WORDS.test(`${userInput ?? ''}\n${reply}`);
    const timePassed = TIME_WORDS.test(reply);
    this.sinceUpdate += 1;
    // 智能：正文提到手机、剧情时间明显推进，或隔了几轮没检查时，才请人物看看要不要主动发消息/发圈
    // 有“跟正文一起”等待回复的会话时，这一轮一定要更新
    const waitingStory = [...this.awaiting.values()].some(sc => this.replyModeOf(sc) === 'story');
    if (mode === 'mention' && !mentioned && !waitingStory) return;
    if (mode === 'smart' && !mentioned && !timePassed && !waitingStory && this.sinceUpdate < Math.max(1, this.settings.updateEvery)) return;
    this.sinceUpdate = 0;
    for (const [k, sc] of [...this.awaiting]) if (this.replyModeOf(sc) === 'story') this.awaiting.delete(k);
    const { user, char } = host.names();
    const source: EventSource = { kind: 'reply', requestId: newId('rq'), anchor };
    const res = await this.coord.submit({
      input: {
        mode: 'reply',
        charName: char,
        userName: user,
        lore: host.loreExcerpt(),
        memory: host.memoryExcerpt(),
        festivals: this.settings.festivals,
        recentStory: host.recentStory(index),
        replyText: reply,
        ...(parsedChat ? { parsedChat } : {}),
        ...(userInput !== undefined ? { userInput } : {}),
      },
      source,
    });
    this.report(res, '正文后更新');
  }

  private report(res: JobResult, label: string): void {
    if (res.status === 'failed') this.setStatus({ kind: 'error', text: `${label}失败：${res.error}` });
    else if (res.status === 'stale') this.setStatus({ kind: 'info', text: `${label}结果已过期，已丢弃` });
    // 后台自动检查没有新内容很正常，不弹提示；只有玩家点了刷新才告诉 TA
    else if (res.status === 'empty') this.setStatus(label === '刷新' ? { kind: 'info', text: '暂无新内容' } : { kind: 'idle' });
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

  async send(personId: string, text: string, opId: string, kind: MsgKind = 'text', opts: SendOpts = {}): Promise<OpResult> {
    const r = await this.op((d, c) => userSendDm(d, c, opId, personId, text, kind, opts));
    if (r.ok && !r.duplicate ) this.scheduleReply({ personId });
    return r;
  }

  /** 回应范围：私聊对象、群，或朋友圈 */
  static scopeKey(scope: Scope): string {
    return scope.personId ?? scope.groupId ?? 'moments';
  }

  /** 连续操作时合并：最后一次操作 1.5 秒后才请求对方回应。 */
  /** 等待回复的会话（手动模式或“跟正文一起”模式下，玩家发了消息还没请求回复） */
  awaiting = new Map<string, Scope>();

  /** 这个会话的回复方式：会话单独设置 > 全局设置 */
  replyModeOf(scope: Scope): 'auto' | 'manual' | 'story' {
    const id = scope.personId ?? scope.groupId;
    const own = id ? this.settings.convReply[`${host.chatKey()}|${id}`] : undefined;
    if (own) return own;
    if (!this.settings.autoReply) return 'manual';
    return this.settings.replyMode;
  }

  setConvReplyMode(scope: Scope, mode: 'auto' | 'manual' | 'story' | null): void {
    const id = scope.personId ?? scope.groupId;
    if (!id) return;
    const k = `${host.chatKey()}|${id}`;
    if (mode) this.settings.convReply[k] = mode;
    else delete this.settings.convReply[k];
    host.saveSettings();
    this.emit();
  }

  /**
   * 玩家在手机上做了事之后，按回复方式请对方回应：
   * 自动：停顿一会儿（可调）再请求，连着发几句会合并成一次；手动：等玩家点“让对方回复”；跟正文一起：等下一段正文后统一更新。
   */
  private scheduleReply(scope: Scope): void {
    const key = PhoneApp.scopeKey(scope);
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    const mode = this.replyModeOf(scope);
    if (mode !== 'auto') {
      this.awaiting.set(key, scope);
      this.emit();
      return;
    }
    if (!scope.moments) this.typing.add(key);
    this.emit();
    this.replyTimers.set(
      key,
      setTimeout(
        () => {
          this.replyTimers.delete(key);
          void this.requestReply(scope);
        },
        Math.max(1, this.settings.replyDelay || 6) * 1000,
      ),
    );
  }

  /** 手动模式：现在就请对方回复 */
  replyNow(scope: Scope): void {
    const key = PhoneApp.scopeKey(scope);
    this.awaiting.delete(key);
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    this.replyTimers.delete(key);
    void this.requestReply(scope);
  }

  private scopeInput(scope: Scope) {
    return {
      ...(scope.personId ? { scopePersonId: scope.personId } : {}),
      ...(scope.groupId ? { scopeGroupId: scope.groupId } : {}),
      ...(scope.moments ? { scopeMoments: true } : {}),
    };
  }

  private async requestReply(scope: Scope, extra: { giftArrived?: string; mailArrived?: { id: string; style: 'email' | 'letter'; text: string }; callMissed?: string } = {}): Promise<void> {
    if (!this.coord) return;
    const key = PhoneApp.scopeKey(scope);
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    if (!scope.moments) this.typing.add(key);
    this.emit();
    const res = await this.coord.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: host.loreExcerpt(),
        memory: host.memoryExcerpt(),
        festivals: this.settings.festivals, recentStory: host.recentStory(chat.length), ...this.scopeInput(scope), ...extra },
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
      input: { mode: 'refresh', charName: char, userName: user, lore: host.loreExcerpt(),
        memory: host.memoryExcerpt(),
        festivals: this.settings.festivals, recentStory: host.recentStory(chat.length), ...this.scopeInput(scope) },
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

  async groupSend(groupId: string, text: string, opId: string, kind: MsgKind = 'text', opts: SendOpts = {}): Promise<OpResult> {
    const r = await this.op((d, c) => userGroupSend(d, c, opId, groupId, text, kind, opts));
    if (r.ok && !r.duplicate ) this.scheduleReply({ groupId });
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
    if (r.ok ) this.scheduleReply({ personId });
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
      const raw = await host.generateQuiet({ system, user: prompt, feature: 'people' });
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
    if (r.ok && visibility === 'all' ) this.scheduleReply({ moments: true });
    return r;
  }

  toggleLike(postId: string) {
    return this.op((d, c) => userToggleLike(d, c, newId('op'), postId));
  }

  async comment(postId: string, text: string, replyTo?: string): Promise<OpResult> {
    const r = await this.op((d, c) => userComment(d, c, newId('op'), postId, text, replyTo));
    if (r.ok ) this.scheduleReply({ moments: true });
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
    if (r.ok && !r.duplicate ) this.scheduleReply({ personId });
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

  async createPerson(input: { name: string; summary: string; speechStyle?: string; remark?: string; signature?: string; source?: PersonSource; addContact: boolean }): Promise<OpResult> {
    return this.op((d, c) => {
      const p = userCreatePerson(d, input);
      if (typeof p === 'string') return { ok: false, reason: p };
      if (!input.addContact) return { ok: true, eventId: p.id, duplicate: false };
      const r = userAddContact(d, c, newId('op'), p.id);
      if (r.ok && input.remark) userUpdatePerson(d, p.id, { remark: input.remark });
      return r;
    });
  }

  /** 改资料。人设和说话习惯的修改记成一条“手动修改”的人设变化，和剧情里的变化放在同一条时间线上 */
  async updatePerson(personId: string, patch: Parameters<typeof userUpdatePerson>[2]): Promise<OpResult> {
    const { summary, speechStyle, ...rest } = patch;
    return this.op((d, c) => {
      if (!userUpdatePerson(d, personId, rest)) return { ok: false, reason: '人物不存在' };
      if (summary !== undefined || speechStyle !== undefined) {
        const r = userEditPersona(d, c, newId('op'), personId, { ...(summary !== undefined ? { summary } : {}), ...(speechStyle !== undefined ? { speechStyle } : {}) });
        if (!r.ok && r.reason !== '没有变化') return r;
      }
      return { ok: true, eventId: personId, duplicate: false };
    });
  }

  // ---------- 剧情时间与日历 ----------
  setClock(input: Omit<ClockInput, 'source'>) {
    return this.op((d, c) => userSetClock(d, c, newId('op'), input));
  }

  addCalendar(input: Parameters<typeof userAddCalendar>[3]) {
    return this.op((d, c) => userAddCalendar(d, c, newId('op'), input));
  }

  removeCalendar(itemId: string) {
    return this.op((d, c) => userRemoveCalendar(d, c, newId('op'), itemId));
  }

  /** 从世界书读取节日（架空世界用），作为每年重复的日历条目存进这个聊天 */
  async importFestivals(): Promise<number | string> {
    let entries: host.LoreEntry[] = [];
    try {
      entries = await host.loreEntries();
    } catch {
      /* 读不到就只用角色卡 */
    }
    const lore = entries.map(e => `${e.title ? `【${e.title}】` : ''}${e.content.slice(0, 1200)}`).join('\n').slice(0, 12000);
    const cards = host.characterCards().map(c => c.text).join('\n');
    if (!lore && !cards) return '角色卡和世界书里没有内容';
    const system = `从设定里找出这个世界的节日、纪念日和重要日子（不要编造）。日期换算成公历的 MM-DD（设定是架空历法、换算不了时，按设定里的季节给一个合理的 MM-DD，并在 note 写原文写法）。只输出 JSON 数组：[{"title":"节日名","date":"MM-DD","note":"一句说明"}]，最多 20 个；没有就输出 []。`;
    const j = await this.askJson(system, `${cards}\n${lore}`);
    if (typeof j === 'string') return j;
    const list = (Array.isArray(j) ? j : []).filter((x: any) => x?.title && /^\d{2}-\d{2}$/.test(String(x.date)));
    let n = 0;
    for (const f of list) {
      const r = await this.addCalendar({ title: String(f.title), date: String(f.date), note: String(f.note ?? ''), kind: 'festival', yearly: true });
      if (r.ok) n++;
    }
    return n;
  }

  deletePerson(personId: string, mode: 'contact' | 'all') {
    return this.op(d => (userDeletePerson(d, personId, mode) ? { ok: true, eventId: personId, duplicate: false } : { ok: false, reason: '人物不存在' }));
  }

  /** 分享到私聊或群聊：先发分享卡片，再发附言（可选），然后请对方回应 */
  async sendShare(where: { dm?: string; group?: string }, share: ShareContent, note = ''): Promise<OpResult> {
    const opId = newId('op');
    const r = await this.op((d, c) => (where.group ? userGroupSend(d, c, opId, where.group, share.title, 'share', { share }) : userSendDm(d, c, opId, where.dm!, share.title || '分享', 'share', { share })));
    if (!r.ok) return r;
    if (note.trim()) await this.op((d, c) => (where.group ? userGroupSend(d, c, newId('op'), where.group, note, 'text') : userSendDm(d, c, newId('op'), where.dm!, note, 'text')));
    this.scheduleReply(where.group ? { groupId: where.group } : { personId: where.dm! });
    return r;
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

  // ---------- 聊天细节：撤回、拍一拍、红包 ----------
  recall(eventId: string) {
    return this.op((d, c) => userRecall(d, c, newId('op'), eventId));
  }

  async pat(where: { dm?: string; group?: string }, target: string): Promise<OpResult> {
    const r = await this.op((d, c) => userPat(d, c, newId('op'), where, target));
    if (r.ok && !r.duplicate && target !== 'user') this.scheduleReply(where.group ? { groupId: where.group } : { personId: where.dm! });
    return r;
  }

  async sendRedPacket(where: { dm?: string; group?: string }, amount: string, count: number, mode: 'normal' | 'lucky', note: string, opId: string): Promise<OpResult> {
    const r = await this.op((d, c) => userSendRedPacket(d, c, opId, where, amount, count, mode, note));
    if (r.ok && !r.duplicate ) this.scheduleReply(where.group ? { groupId: where.group } : { personId: where.dm! });
    return r;
  }

  grabRedPacket(packetId: string) {
    return this.op((d, c) => userGrabRedPacket(d, c, newId('op'), packetId));
  }

  // ---------- 广场 ----------
  /** 正在生成的广场内容（键：模式+对象），界面显示加载中 */
  sqBusy = new Set<string>();
  /** 手动模式下，等玩家点“看看反应”的帖子 */
  sqAwaiting = new Set<string>();

  square(): SquareState {
    return squareState(this.state!, host.chatView());
  }

  setSqMe(patch: Partial<SqMe>): Promise<OpResult> {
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
  }

  markSqSeen(): void {
    const top = this.square().notices[0];
    if (top && (this.state?.sqMe?.seenSeq ?? 0) < top.seq) void this.setSqMe({ seenSeq: top.seq });
  }

  async sqPost(input: { text: string; image?: string; replyTo?: string; quote?: string }): Promise<OpResult> {
    const r = await this.op((d, c) => userSqPost(d, c, newId('op'), input));
    if (r.ok && !r.duplicate) this.sqAfterUser({ mode: 'react', post: r.eventId });
    return r;
  }

  sqToggle(kind: 'like' | 'repost', postId: string): Promise<OpResult> {
    return this.op((d, c) => userSqToggle(d, c, newId('op'), kind, postId));
  }

  sqFollow(account: string, follow: boolean): Promise<OpResult> {
    return this.op((d, c) => userSqFollow(d, c, newId('op'), account, follow));
  }

  async sqDm(account: string, text: string): Promise<OpResult> {
    const r = await this.op((d, c) => userSqDm(d, c, newId('op'), account, text));
    if (r.ok && !r.duplicate) this.sqAfterUser({ mode: 'dm', account });
    return r;
  }

  /** 玩家在广场上做了事之后，按回复方式决定什么时候生成别人的反应 */
  private sqAfterUser(job: { mode: SquareMode; post?: string; account?: string }): void {
    const key = `sq:${job.mode}:${job.post ?? job.account ?? ''}`;
    const mode = this.settings.autoReply ? this.settings.replyMode : 'manual';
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
  }

  sqBusyKey(mode: SquareMode, target = ''): string {
    return `sq:${mode}:${target}`;
  }

  /** 生成广场内容：首页、热搜、话题、账号主页、反应、私信回复 */
  async sqGenerate(mode: SquareMode, opts: { tag?: string; account?: string; post?: string } = {}, quiet = false): Promise<void> {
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
    const sqInput = { mode, charName: char, userName: user, lore: host.loreExcerpt(), memory: host.memoryExcerpt(), recentStory: host.recentStory(chat.length), foreign: this.settings.square.foreign, batch: this.settings.square.batch, ...opts };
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
  }

  // ---------- 商店 ----------
  shopBusy = new Set<string>();

  shop(): ShopState {
    return shopState(this.state!, host.chatView());
  }

  shopBusyKey(mode: ShopMode, target = ''): string {
    return `shop:${mode}:${target}`;
  }

  async shopGenerate(mode: ShopMode, opts: { query?: string; person?: string; category?: string } = {}): Promise<void> {
    if (!this.coord) return;
    const key = this.shopBusyKey(mode, opts.query ?? opts.person ?? opts.category ?? '');
    if (this.shopBusy.has(key)) return;
    this.shopBusy.add(key);
    this.setStatus({ kind: 'busy', text: '商店加载中…' });
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    const input = { mode, charName: char, userName: user, lore: host.loreExcerpt(), memory: host.memoryExcerpt(), recentStory: host.recentStory(chat.length), ...opts };
    const res = await this.coord.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: '', recentStory: [] },
      source: { kind: 'refresh', requestId: newId('rq'), anchor: host.opsAnchor() },
      prompt: (a, c) => buildShopPrompt(a, c, input),
      key,
      feature: 'shop',
    });
    this.shopBusy.delete(key);
    this.report(res, '商店');
  }

  /** 购物车、地址、搜索记录：不算剧情，直接改存档 */
  private local(fn: (a: Archive) => void): Promise<OpResult> {
    return this.op(d => {
      fn(d);
      return { ok: true, eventId: 'shop', duplicate: false };
    });
  }

  cartAdd(item: string, qty: number, option?: string) {
    return this.local(d => cartAdd(d, item, qty, option));
  }

  cartUpdate(lineId: string, patch: { qty?: number; picked?: boolean; remove?: boolean }) {
    return this.local(d => {
      const cart = cartOf(d);
      const i = cart.findIndex(c => c.id === lineId);
      if (i < 0) return;
      if (patch.remove) cart.splice(i, 1);
      else {
        if (patch.qty !== undefined) cart[i]!.qty = Math.max(1, Math.min(99, patch.qty));
        if (patch.picked !== undefined) cart[i]!.picked = patch.picked;
      }
    });
  }

  setShopAddress(address: string) {
    return this.local(d => {
      cartOf(d);
      d.shop!.address = address.trim().slice(0, 80);
    });
  }

  addSearchHistory(q: string) {
    return this.local(d => {
      cartOf(d);
      d.shop!.history = [q, ...(d.shop!.history ?? []).filter(x => x !== q)].slice(0, 12);
    });
  }

  setShopImage(itemId: string, v: { asset: string; credit: string; n: number } | null) {
    return this.local(d => {
      cartOf(d);
      d.shop!.images ??= {};
      if (v) d.shop!.images[itemId] = v;
      else delete d.shop!.images[itemId];
    });
  }

  clearSearchHistory() {
    return this.local(d => {
      cartOf(d);
      d.shop!.history = [];
    });
  }

  async shopOrder(input: Parameters<typeof userOrder>[3], cartLines: string[] = []): Promise<OpResult> {
    const r = await this.op((d, c) => {
      const res = userOrder(d, c, newId('op'), input, walletState(d, c.chat).available);
      if (res.ok && cartLines.length) d.shop!.cart = cartOf(d).filter(x => !cartLines.includes(x.id));
      return res;
    });
    return r;
  }

  shopRefund(orderId: string, reason: string) {
    return this.op((d, c) => userRefund(d, c, newId('op'), orderId, reason));
  }

  shopReview(orderId: string, item: string, stars: number, text: string) {
    return this.op((d, c) => userReview(d, c, newId('op'), orderId, item, stars, text));
  }

  private deliveryTimer: ReturnType<typeof setTimeout> | undefined;
  private scheduleDeliveryCheck(): void {
    if (this.deliveryTimer || !this.state) return;
    this.deliveryTimer = setTimeout(() => {
      this.deliveryTimer = undefined;
      void this.checkDeliveries();
    }, 300);
  }

  /** 礼物按剧情时间送到后：请收礼人回应一次（按回复方式） */
  private async checkDeliveries(): Promise<void> {
    const s = this.state;
    if (!s || !this.store) return;
    if (callState(s, host.chatView()).expired.some(r => !this.ringTried.has(r.ringId))) return void (await this.expireRings());
    const st = shopState(s, host.chatView());
    const done = new Set(s.shop?.notified ?? []);
    const fresh = st.orders.filter(o => o.to !== 'user' && o.stage === 'delivered' && !o.refunded && !done.has(o.id) && this.state!.people[o.to] && st.now - (o.at + o.span) < 3 * 1440);
    // 你写的信送到了：请收信人回应（按回复方式）；别人的信送到了：提醒
    const ms = mailState(s, host.chatView());
    const mailOut = ms.mails.filter(m => m.from === 'user' && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440 && s.people[m.to]);
    const mailExt = ms.mails.filter(m => m.from === 'user' && m.to === 'ext' && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440);
    const mailIn = ms.mails.filter(m => m.to === 'user' && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440);
    // 别人送你的东西到了：提醒一下
    const got = st.received.filter(g => g.stage === 'delivered' && !done.has(g.id) && st.now - (g.at + g.span) < 3 * 1440);
    if (!fresh.length && !got.length && !mailOut.length && !mailIn.length && !mailExt.length) return;
    await this.local(d => {
      cartOf(d);
      d.shop!.notified = [...new Set([...d.shop!.notified, ...fresh.map(o => o.id), ...got.map(g => g.id), ...mailOut.map(m => m.id), ...mailIn.map(m => m.id), ...mailExt.map(m => m.id)])].slice(-300);
    });
    // 自己点刷新收来的外部邮件不再另外提醒；人物的信和外部回信才提醒
    const tell = mailIn.filter(m => m.from !== 'ext' || m.replyTo);
    if (tell.length) this.setStatus({ kind: 'info', text: `收到 ${tell.length === 1 ? `${mailPartyName(tell[0]!, 'from', id => s.people[id]?.name ?? '有人')}的${tell[0]!.style === 'email' ? '邮件' : '信'}` : `${tell.length} 封信`}，在“信件”里看看` });
    for (const m of mailExt) setTimeout(() => void this.extMailReply(m), Math.max(1, this.settings.replyDelay || 6) * 1000);
    for (const m of mailOut) {
      const scope = { personId: m.to };
      const mode = this.replyModeOf(scope);
      if (mode === 'story') continue;
      if (mode === 'manual') {
        this.awaiting.set(PhoneApp.scopeKey(scope), scope);
        continue;
      }
      setTimeout(() => void this.requestReply(scope, { mailArrived: { id: m.eventId, style: m.style, text: `${m.subject ? `主题：${m.subject}\n` : ''}${m.body}` } }), Math.max(1, this.settings.replyDelay || 6) * 1000);
    }
    if (got.length) this.setStatus({ kind: 'info', text: got.length === 1 ? `${got[0]!.anonymous ? '有人' : (s.people[got[0]!.from]?.name ?? '有人')}送你的「${got[0]!.name}」到了，去商店 → 订单 → 收到的礼物 看看` : `${got.length} 份别人送你的礼物到了` });
    if (!fresh.length) return;
    for (const o of fresh) {
      const scope = { personId: o.to };
      const mode = this.replyModeOf(scope);
      if (mode === 'story') continue;
      if (mode === 'manual') {
        this.awaiting.set(PhoneApp.scopeKey(scope), scope);
        continue;
      }
      const text = describeOrder(s, o, id => s.people[id]?.name ?? '', st.now);
      setTimeout(() => void this.requestReply(scope, { giftArrived: text }), Math.max(1, this.settings.replyDelay || 6) * 1000);
    }
    this.setStatus({ kind: 'info', text: `${fresh.length} 份礼物已送达` });
  }

  /** 按人设给某人排一份课表 / 排班（每周重复），写进日历 */
  async generateSchedule(personId: string, weekStart: number): Promise<number | string> {
    const p = this.state?.people[personId];
    if (!p) return '人物不存在';
    const system = '你帮忙给一个角色排每周固定的课表或工作排班。只输出 JSON 数组，不要其他文字。每项：{"title":"课程或班次名","kind":"class 或 shift","weekday":1-7（1 是周一）,"start":"HH:mm","end":"HH:mm","place":"可选"}。按角色的身份（学生 / 上班族 / 其他）和世界观来排，合理、不要排满，课间和午休留空；不知道身份就返回空数组。';
    const user = `【世界观和角色设定】\n${host.loreExcerpt(1500)}\n\n【这个人】\n${p.name}：${p.summary}`;
    const list = await this.askJson(system, user, 'live');
    if (typeof list === 'string') return list;
    if (!Array.isArray(list) || !list.length) return '模型没有排出来（可能不知道 TA 的身份），可以手动添加';
    let n = 0;
    for (const x of list.slice(0, 40)) {
      const wd = Math.max(1, Math.min(7, Number(x?.weekday) || 1));
      const d = parts(weekStart + (wd - 1) * 1440);
      const date = `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
      const r = await this.addCalendar({ title: String(x?.title ?? ''), date, time: String(x?.start ?? ''), end: String(x?.end ?? ''), place: String(x?.place ?? ''), kind: x?.kind === 'shift' ? 'shift' : 'class', repeat: 'weekly', owner: personId });
      if (r.ok) n++;
    }
    return n || '排出来的格式不对，可以再试一次或手动添加';
  }

  // ---------- 记账（手动记的手机外花销） ----------
  async addBill(amountText: string, kind: 'out' | 'in', cat: string, note: string, alsoWallet: boolean): Promise<OpResult> {
    const cents = parseAmount(amountText);
    if (cents === null) return { ok: false, reason: '金额格式不对，例如 12.5' };
    const amount = kind === 'out' ? -cents : cents;
    if (alsoWallet) {
      const r = await this.adjustWallet(`${amount < 0 ? '-' : ''}${(cents / 100).toFixed(2)}`, `记账·${note.trim() || cat}`);
      if (!r.ok) return r;
    }
    const at = this.state ? storyNow(this.state, host.chatView()).minutes : Math.floor(Date.now() / 60000);
    return this.op(d => {
      d.bills ??= { items: [] };
      d.bills.items.unshift({ id: newId('bl'), amount, cat, note: note.trim().slice(0, 40), at, ...(alsoWallet ? { wallet: true } : {}) });
      d.bills.items = d.bills.items.slice(0, 2000);
      return { ok: true, eventId: 'bill', duplicate: false };
    });
  }

  removeBill(id: string): Promise<OpResult> {
    return this.op(d => {
      if (d.bills) d.bills.items = d.bills.items.filter(b => b.id !== id);
      return { ok: true, eventId: 'bill', duplicate: false };
    });
  }

  setBudget(text: string): Promise<OpResult> {
    return this.op(d => {
      d.bills ??= { items: [] };
      const c = text.trim() ? parseAmount(text) : null;
      if (text.trim() && c === null) return { ok: false, reason: '金额格式不对' };
      if (c) d.bills.budget = c;
      else delete d.bills.budget;
      return { ok: true, eventId: 'bill', duplicate: false };
    });
  }

  // ---------- 信件 / 邮件 ----------
  mails() {
    return mailState(this.state!, host.chatView());
  }

  sendMail(input: Parameters<typeof userSendMail>[3]): Promise<OpResult> {
    return this.op((d, c) => userSendMail(d, c, newId('op'), input));
  }

  mailBusy = false;

  /** 收邮件：学校、公司、平台、国外的人这些外部来信（0~3 封，可能没有） */
  async fetchMail(): Promise<void> {
    if (!this.coord || this.mailBusy) return;
    this.mailBusy = true;
    this.setStatus({ kind: 'busy', text: '正在收取邮件…' });
    const res = await this.submitMail({ mode: 'inbox' }, 'mail:inbox');
    this.mailBusy = false;
    if (res.status === 'empty') return this.setStatus({ kind: 'info', text: '没有新邮件' });
    this.report(res, '收邮件');
  }

  private submitMail(extra: { mode: 'inbox' | 'reply'; mail?: Mail }, key: string) {
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    const input = { charName: char, userName: user, lore: host.loreExcerpt(), persona: host.personaText(), recentStory: host.recentStory(chat.length), ...extra };
    return this.coord!.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: '', recentStory: [] },
      source: { kind: extra.mode === 'reply' ? 'phone_reply' : 'refresh', requestId: newId('rq'), anchor: host.opsAnchor() },
      prompt: (a, c) => buildMailPrompt(a, c, input),
      key,
      feature: 'live',
    });
  }

  /** 写给外部的邮件送到后：对方（机构或个人）可能回信 */
  private async extMailReply(m: Mail): Promise<void> {
    if (!this.coord) return;
    const res = await this.submitMail({ mode: 'reply', mail: m }, `mail:reply:${m.id}`);
    if (res.status === 'empty') return;
    this.report(res, '回信');
  }

  markMailRead(id: string): void {
    if (this.state?.mailRead?.includes(id)) return;
    void this.op(d => {
      d.mailRead = [...(d.mailRead ?? []), id].slice(-500);
      return { ok: true, eventId: 'mail', duplicate: false };
    });
  }

  // ---------- 电话 ----------
  calls() {
    return callState(this.state!, host.chatView());
  }

  callBlocker(pid: string): string | null {
    return this.state ? callBlocker(this.state, pid) : '先在酒馆里打开一个聊天';
  }

  /** 电话里请人物说话：pickup 决定接不接，talk 接着聊 */
  async callAsk(input: Omit<CallPromptInput, 'recentStory' | 'names'>): Promise<Record<string, unknown> | string> {
    if (!this.state) return '先在酒馆里打开一个聊天';
    const chat: any[] = host.ctx().chat ?? [];
    const prompt = buildCallPrompt(this.state, host.chatView(), { ...input, recentStory: host.recentStory(chat.length), names: host.names() });
    const j = await this.askJson(prompt.system, prompt.user, 'live');
    return typeof j === 'string' ? j : j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : '没有得到可用的结果';
  }

  /** 挂断后记通话记录；{{user}} 打过去没接到时，按回复方式请对方回应（回电、发消息或不理） */
  async logCall(input: Parameters<typeof userCallLog>[3]): Promise<OpResult> {
    const r = await this.op((d, c) => userCallLog(d, c, newId('op'), input));
    if (r.ok && !r.duplicate && input.caller === 'user' && input.result === 'missed') {
      const scope = { personId: input.with };
      const mode = this.replyModeOf(scope);
      if (mode === 'manual') this.awaiting.set(PhoneApp.scopeKey(scope), scope);
      else if (mode === 'auto') {
        const vm = input.voicemail?.text ? `{{user}} 留了言：“${input.voicemail.text}”` : '{{user}} 没有留言。';
        setTimeout(() => void this.requestReply(scope, { callMissed: vm }), Math.max(1, this.settings.replyDelay || 6) * 1000);
      }
    }
    return r;
  }

  private ringTried = new Set<string>();

  /** 界面接管了这个来电（接听 / 拒接中），不要再自动记成未接 */
  claimRing(id: string): boolean {
    if (this.ringTried.has(id)) return false;
    this.ringTried.add(id);
    return true;
  }

  /** 响过没人接的来电：记成未接（带对方的留言） */
  async expireRings(): Promise<void> {
    if (!this.state) return;
    const expired = this.calls().expired.filter(r => !this.ringTried.has(r.ringId));
    for (const r of expired) this.ringTried.add(r.ringId);
    for (const r of expired) await this.logCall({ caller: r.from, with: r.from, kind: r.kind, result: 'missed', secs: 0, lines: [], ring: r.ringId, ...(r.voicemail ? { voicemail: { who: 'them' as const, text: r.voicemail } } : {}) });
  }

  /** 未接来电数（没看过的） */
  missedCalls(): number {
    if (!this.state) return 0;
    const seen = this.state.callSeen ?? 0;
    return this.calls().calls.filter(c => c.caller !== 'user' && c.result !== 'done' && c.seq > seen).length;
  }

  markCallsSeen(): void {
    const s = this.state;
    if (!s || s.seq === s.callSeen || !this.missedCalls()) return;
    void this.op(d => {
      d.callSeen = d.seq;
      return { ok: true, eventId: 'call', duplicate: false };
    });
  }

  // ---------- 约会（匿名） ----------
  datingBusy = new Set<string>();

  datingSet(fn: (d: DatingState) => void): Promise<OpResult> {
    return this.op(d => {
      fn(datingOf(d));
      return { ok: true, eventId: 'dating', duplicate: false };
    });
  }

  /** 刷新附近的人：一次 6~8 个 */
  async datingGenerate(): Promise<string | null> {
    if (!this.state || this.datingBusy.has('gen')) return null;
    if (!this.state.dating?.me) return '先建一个匿名资料';
    this.datingBusy.add('gen');
    this.emit();
    const p = buildProfilesPrompt(this.state, host.chatView(), host.names(), host.loreExcerpt(1200));
    const j = await this.askJson(p.system, p.user, 'live');
    this.datingBusy.delete('gen');
    if (typeof j === 'string') {
      this.emit();
      return j;
    }
    let n = 0;
    await this.datingSet(d => {
      const list = cleanProfiles(this.state!, j);
      n = list.length;
      d.profiles.push(...list);
      // 只留最近的 120 个（配对过的留着）
      const keep = new Set(d.matches.map(m => m.id));
      d.profiles = d.profiles.filter((x, i, all) => keep.has(x.id) || i >= all.length - 120);
    });
    return n ? null : '这次没刷到合适的人，再试一次';
  }

  async datingSwipe(id: string, kind: 'pass' | 'like' | 'super'): Promise<boolean> {
    let matched = false;
    await this.datingSet(d => (matched = swipe(d, id, kind)));
    // 先喜欢你、或者兴趣比较高的人，配对后可能先打招呼
    const p = this.state?.dating?.profiles.find(x => x.id === id);
    if (matched && p && (p.likedMe || p.interest > 0.55) && Math.random() < 0.6) setTimeout(() => void this.datingReply(id), 4000 + Math.random() * 6000);
    return matched;
  }

  async datingSend(id: string, text: string): Promise<OpResult> {
    const t = text.trim().slice(0, 500);
    if (!t) return { ok: false, reason: '说点什么吧' };
    const r = await this.datingSet(d => {
      const m = d.matches.find(x => x.id === id);
      if (m && !m.ended) {
        m.msgs.push({ who: 'me', text: t, at: Date.now() });
        m.read = m.msgs.length;
      }
    });
    clearTimeout(this.datingTimers.get(id));
    this.datingTimers.set(id, setTimeout(() => void this.datingReply(id), Math.max(2, this.settings.replyDelay || 6) * 1000));
    return r;
  }

  private datingTimers = new Map<string, ReturnType<typeof setTimeout>>();

  async datingReply(id: string): Promise<void> {
    if (!this.state || this.datingBusy.has(id)) return;
    const prompt = buildDatingChatPrompt(this.state, host.chatView(), id, host.names());
    const m = this.state.dating?.matches.find(x => x.id === id);
    if (!prompt || !m || m.ended) return;
    this.datingBusy.add(id);
    this.emit();
    const j = await this.askJson(prompt.system, prompt.user, 'live');
    this.datingBusy.delete(id);
    if (typeof j === 'string' || !j) return this.emit();
    const msgs = (Array.isArray(j.msgs) ? j.msgs : j.msg ? [j.msg] : []).map((x: unknown) => cleanSpoken(String(x ?? ''))).filter(Boolean).slice(0, 3);
    await this.datingSet(d => {
      const mm = d.matches.find(x => x.id === id);
      if (!mm || mm.ended) return;
      for (const t of msgs) mm.msgs.push({ who: 'them', text: t, at: Date.now() });
      if (j.unmatch === true) mm.ended = 'them';
    });
  }

  // ---------- 小游戏 ----------
  startGame(kind: GameKind, withId: string, state: Record<string, unknown>): Promise<OpResult> {
    return this.op(d => {
      if (!d.people[withId]) return { ok: false, reason: '人物不存在' };
      const g = newGame(d, kind, withId, state);
      return { ok: true, eventId: g.id, duplicate: false };
    });
  }

  gameUpdate(id: string, fn: (g: GameSession) => void): Promise<OpResult> {
    return this.op(d => {
      const g = gameOf(d, id);
      if (!g) return { ok: false, reason: '对局不存在' };
      fn(g);
      return { ok: true, eventId: id, duplicate: false };
    });
  }

  deleteGame(id: string): Promise<OpResult> {
    return this.op(d => {
      d.games = (d.games ?? []).filter(g => g.id !== id);
      return { ok: true, eventId: id, duplicate: false };
    });
  }

  /** 让人物在游戏里说话 / 出题；返回解析后的 JSON，失败返回中文原因 */
  async gameAsk(id: string, task: string, format: string): Promise<Record<string, unknown> | string> {
    const g = this.state ? gameOf(this.state, id) : undefined;
    if (!g) return '对局不存在';
    const { user, char } = host.names();
    const prompt = buildGamePrompt(this.state!, host.chatView(), g, task, format, { user, char });
    const j = await this.askJson(prompt.system, prompt.user, 'live');
    return typeof j === 'string' ? j : j && typeof j === 'object' ? (j as Record<string, unknown>) : '没有得到可用的结果';
  }

  endGame(id: string, result: string, highlight = ''): Promise<OpResult> {
    return this.op((d, c) => {
      const g = gameOf(d, id);
      if (!g) return { ok: false, reason: '对局不存在' };
      if (g.over) return { ok: true, eventId: id, duplicate: true };
      return userGameResult(d, c, newId('op'), g, result, highlight);
    });
  }

  // ---------- “不像 TA”：记下注意事项，以后生成都会带上 ----------
  addDont(personId: string, text: string): Promise<OpResult> {
    return this.op(d => {
      const p = d.people[personId];
      if (!p) return { ok: false, reason: '人物不存在' };
      const t = text.trim().slice(0, 60);
      if (!t) return { ok: false, reason: '写一句原因吧' };
      p.donts = [...new Set([...(p.donts ?? []), t])].slice(-20);
      return { ok: true, eventId: personId, duplicate: false };
    });
  }

  removeDont(personId: string, text: string): Promise<OpResult> {
    return this.op(d => {
      const p = d.people[personId];
      if (!p) return { ok: false, reason: '人物不存在' };
      p.donts = (p.donts ?? []).filter(x => x !== text);
      return { ok: true, eventId: personId, duplicate: false };
    });
  }

  // ---------- 收藏、备忘录（不算剧情，存在这个聊天的存档里） ----------
  addFav(f: Omit<Fav, 'id' | 'at'>): Promise<OpResult> {
    return this.op(d => {
      d.favs ??= [];
      if (f.ref && d.favs.some(x => x.kind === f.kind && x.ref === f.ref && x.desc === f.desc)) return { ok: false, reason: '已经收藏过了' };
      d.favs.unshift({ ...f, title: f.title.slice(0, 80), desc: f.desc.slice(0, 1500), id: newId('fv'), at: Date.now() });
      d.favs = d.favs.slice(0, 500);
      return { ok: true, eventId: 'fav', duplicate: false };
    });
  }

  removeFav(id: string): Promise<OpResult> {
    return this.op(d => {
      d.favs = (d.favs ?? []).filter(x => x.id !== id);
      return { ok: true, eventId: 'fav', duplicate: false };
    });
  }

  saveNote(n: { id?: string; title: string; text: string; pinned?: boolean }): Promise<OpResult> {
    return this.op(d => {
      d.notes ??= [];
      const now = Date.now();
      const title = n.title.trim().slice(0, 60);
      const text = n.text.slice(0, 20000);
      if (!title && !text.trim()) return { ok: false, reason: '备忘录是空的' };
      const cur = n.id ? d.notes.find(x => x.id === n.id) : undefined;
      if (cur) Object.assign(cur, { title, text, updated: now, ...(n.pinned !== undefined ? { pinned: n.pinned } : {}) });
      else d.notes.unshift({ id: n.id ?? newId('nt'), title, text, ...(n.pinned ? { pinned: true } : {}), created: now, updated: now });
      return { ok: true, eventId: cur?.id ?? d.notes[0]!.id, duplicate: false };
    });
  }

  deleteNote(id: string): Promise<OpResult> {
    return this.op(d => {
      d.notes = (d.notes ?? []).filter(x => x.id !== id);
      return { ok: true, eventId: 'note', duplicate: false };
    });
  }

  // ---------- 我的资料 ----------
  setMe(patch: Partial<MeProfile>): Promise<OpResult> {
    return this.op(d => {
      const me: MeProfile = { ...(d.me ?? {}) };
      for (const [k, v] of Object.entries(patch) as [keyof MeProfile, string | undefined][]) {
        if (v) me[k] = k === 'signature' ? v.trim().slice(0, 60) : k === 'nickname' ? v.trim().slice(0, 40) : v;
        else delete me[k];
      }
      d.me = me;
      return { ok: true, eventId: 'me', duplicate: false };
    });
  }

  // ---------- 人物：导入、生成、摇一摇 ----------
  private async askJson(system: string, user: string, feature: 'people' | 'live' = 'people'): Promise<any | string> {
    try {
      const raw = await host.generateQuiet({ system, user, feature });
      const j = parseJson(raw);
      return j ?? '没有得到可用的结果，可以再试一次';
    } catch (e) {
      return `请求失败：${(e as Error).message || '已中止'}`;
    }
  }

  private knownNames(): string {
    const s = this.state;
    return s ? Object.values(s.people).map(p => p.name).join('、') || '（无）' : '（无）';
  }

  /**
   * 从角色卡和世界书里找出具体人物（不是卡名或世界名）。
   * 返回草稿列表，由玩家勾选后再导入。
   */
  async extractCharacters(): Promise<{ list: PersonDraft[]; books: number } | string> {
    const { user } = host.names();
    const cards = host.characterCards();
    let entries: host.LoreEntry[] = [];
    try {
      // 跳过输出格式、状态栏、美化、数据表这些条目；记忆 / 纪要放到最后
      const all = (await host.loreEntries()).filter(e => !host.isFormatEntry(e));
      entries = [...all.filter(e => !host.isMemoryEntry(e)), ...all.filter(e => host.isMemoryEntry(e))];
    } catch (e) {
      console.warn('[stphone] 读取世界书失败', e);
    }
    const budget = 14000;
    let lore = '';
    for (const e of entries) {
      const piece = `《${e.book}》${e.title ? `【${e.title}】` : ''}${e.keys.length ? `（关键词：${e.keys.slice(0, 6).join('、')}）` : ''}\n${e.content.slice(0, 1500)}\n\n`;
      if (lore.length + piece.length > budget) break;
      lore += piece;
    }
    if (!cards.some(c => c.text) && !lore) return '当前角色卡和世界书里没有可读取的内容';
    const system = `你在整理角色扮演里出现的具体人物，用来建立{{user}}手机里的通讯录。
规则：
1. 只列出有名有姓（或有固定称呼）的具体人物。角色卡的名字可能是作品名、世界名或“多人卡”的标题，不是人名时不要列出它。
2. 不要列出 {{user}} 本人（{{user}} 的名字是「${user}」）。
3. 资料里没写的内容不要编造；summary 用资料里的身份、性格概括（不超过 60 字），speechStyle 写说话特点（资料没有就留空），signature 写一句符合人设的个性签名（可以留空），relation 写资料里明确的与 {{user}} 的关系（没有就留空）。
4. 已经在通讯录里的人不要重复：${this.knownNames()}
5. status：这个人在当前剧情时间点的状态——"alive"（在世、能联系）、"dead"（已故）、"missing"（失踪、下落不明、被囚禁等联系不上）。资料里明确写了死亡或失踪才用 dead / missing。死后复活、以别的形式回来、正在剧情里活动的人按现在的状态算（通常是 alive），但别人不一定知道 TA 回来了，写进 note。
6. knows：按设定 {{user}} 现在认不认识这个人——"yes"（明确认识，例如同学、同事、家人、朋友）、"no"（明确不认识，或只是 {{char}} 的亲友而 {{user}} 没见过）、"unclear"（资料没交代）。不要因为人物出现在世界书里就当成认识。
7. note：一句话说明 status 和 knows 的依据（不超过 30 字）。
8. birthday：资料里明确写了生日才填，格式 MM-DD，否则留空。
只输出 JSON 数组：[{"name":"","summary":"","speechStyle":"","signature":"","relation":"","status":"alive","knows":"yes","note":"","birthday":""}]，最多 24 人。`.replaceAll('{{user}}', user);
    const prompt = [
      ...cards.map(c => `【角色卡「${c.name}」】\n${c.text}`),
      lore ? `【世界书】\n${lore}` : '',
      host.personaText() ? `【{{user}} 人设】\n${host.personaText()}`.replaceAll('{{user}}', user) : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const j = await this.askJson(system, prompt);
    if (typeof j === 'string') return j;
    const arr = Array.isArray(j) ? j : Array.isArray(j?.people) ? j.people : [];
    const names = new Set(Object.values(this.state?.people ?? {}).map(p => p.name));
    const list = arr.map(toDraft).filter((x: PersonDraft | null): x is PersonDraft => !!x && x.name !== user && !names.has(x.name));
    return { list, books: new Set(entries.map(e => e.book)).size };
  }

  /** 按提示生成符合世界观的新人物（不写成与 {{user}} 已有的关系） */
  async generatePeople(hint: string, count = 1): Promise<PersonDraft[] | string> {
    const { user } = host.names();
    const n = Math.max(1, Math.min(5, count));
    const system = `你在为角色扮演生成${n}个新的配角（NPC），会出现在{{user}}的手机通讯录里。
要求：符合下面的世界观和时代背景；名字自然、不与已有人物重名（已有：${this.knownNames()}）；不要编造与{{user}}的共同经历或确定关系。
只输出 JSON 数组：[{"name":"姓名","summary":"身份与性格（不超过60字）","speechStyle":"说话习惯（不超过30字）","signature":"个性签名（不超过20字）"}]`.replaceAll('{{user}}', user);
    const prompt = `【世界观与角色设定摘录】\n${host.loreExcerpt(2500) || '（无）'}\n\n【玩家的要求】\n${hint.trim() || '随意，符合世界观即可'}`;
    const j = await this.askJson(system, prompt);
    if (typeof j === 'string') return j;
    const arr = Array.isArray(j) ? j : [j];
    const list = arr.map(toDraft).filter((x: PersonDraft | null): x is PersonDraft => !!x);
    return list.length ? list.slice(0, n) : '没有得到可用的结果，可以再试一次';
  }

  /** 摇一摇：一个此刻也在摇手机的陌生人 */
  async shake(): Promise<PersonDraft | string> {
    const { user } = host.names();
    const system = `你在模拟手机“摇一摇”：找到一个此刻也在摇手机、离{{user}}不远的陌生人。
要求：符合世界观、时代和{{user}}当前所在场景；是陌生人，不是已有人物（已有：${this.knownNames()}）；不编造与{{user}}的过往。
只输出 JSON：{"name":"昵称或名字","summary":"一眼能看出的身份与性格（不超过50字）","speechStyle":"说话习惯（不超过30字）","signature":"个性签名（不超过20字）","distance":"距离，如 320米"}`.replaceAll('{{user}}', user);
    const story = host
      .recentStory((host.ctx().chat ?? []).length, 3, 400)
      .map(m => `${m.speaker}：${m.text}`)
      .join('\n');
    const j = await this.askJson(system, `【世界观摘录】\n${host.loreExcerpt(1500) || '（无）'}\n\n【最近剧情】\n${story || '（无）'}`);
    if (typeof j === 'string') return j;
    return toDraft(Array.isArray(j) ? j[0] : j) ?? '没有摇到人，再试一次吧';
  }

  /** 批量导入人物：直接加为联系人，或只记为“认识的人” */
  /** 已故 / 失踪的人只存资料；不认识的人只存资料（之后可以在资料卡发好友申请） */
  async importPeople(list: PersonDraft[], source: PersonSource, addContact: boolean): Promise<OpResult> {
    return this.op((d, c) => {
      let last = '';
      for (const p of list) {
        const person = userCreatePerson(d, { name: p.name, summary: p.summary, speechStyle: p.speechStyle, signature: p.signature, source, ...(p.status ? { status: p.status } : {}) });
        if (typeof person === 'string') continue;
        last = person.id;
        if (p.birthday) person.birthday = p.birthday;
        if (addContact && !p.status && p.knows !== 'no' && p.knows !== 'unclear') userAddContact(d, c, newId('op'), person.id);
      }
      return last ? { ok: true, eventId: last, duplicate: false } : { ok: false, reason: '没有可导入的人物' };
    });
  }

  people(): Person[] {
    return Object.values(this.store?.state.people ?? {});
  }
}
