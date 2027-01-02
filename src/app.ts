import { updateModeOf } from './core/control-center.ts';
import { effectiveReplyMode, playModeOf, reachNudge, reachOut, skipClock, skipTarget, spanText, type SkipKind } from './core/phone-only.ts';
import { addedWords, annotateGen } from './core/genlog.ts';
import { appNamesLine, appNamesPattern, namedApps } from './core/app-names.ts';
import { userPeek, userStoryDelete } from './core/knowing.ts';
import { findAvatarLink, nameForms } from './core/lore-slice.ts';
import { logError } from './core/genlog.ts';
import { isRefusal } from './core/protocol.ts';
import { groupPace } from './core/rhythm.ts';
import { archiveGroupLife } from './core/group-life-archive.ts';
import type { ShareCatalog } from './core/share-ref.ts';
import type { Zone } from './core/climate.ts';
import { looseJson } from './core/jsonfix.ts';
import { cleanOnline, type OnlineStyle } from './core/online.ts';
import { cardAliases } from './core/aliases.ts';
import { findOne } from './core/who.ts';
import { userMergePerson } from './core/merge.ts';
import { userConfirmPay } from './core/story-pay.ts';
import { lastMigrateFixes, loadArchive, projectArchive } from './core/archive.ts';
import { chatLines, cleanStory, storyMeta, stripThinking } from './core/storytext.ts';
import { chatLineProposals } from './core/storychat.ts';
import { applyProposals, DEFAULT_LIMITS, ensureCharacterPerson, markConvRead, userAddContact, userConfirmPending, userCreatePerson, userDeleteConversation, userDeleteMessage, userRestoreDeleted, userDeletePerson, userDiscardPending, userRevokeEvents, userSendDm, userSetBlocked, userUpdatePerson, type ApplyContext, type OpResult, dmConvId } from './core/apply.ts';
import { buildInjection, markCounted } from './core/context.ts';
import { Coordinator, type JobResult } from './core/coordinator.ts';
import { newId } from './core/archive.ts';
import { Store } from './core/store.ts';
import type { Archive, EventSource, Person } from './core/types.ts';
import { makeUndo, undoInto, undoState, type Undo } from './core/undo.ts';
import * as host from './host/st.ts';
import type { Settings } from './settings.ts';
import { allStickers } from './stickers.ts';
import { userReact } from './core/reactions.ts';
import { redPacketStates, userGrabRedPacket, userPat, userRecall, userSendRedPacket } from './core/wechat.ts';
import type { MeProfile, MsgKind, PersonSource, ShareContent } from './core/types.ts';
import { personaOf, userEditPersona } from './core/persona.ts';
import { effectiveTier, tierFeature, tierPeople, tierSection } from './core/content-tier.ts';
import { displayName } from './core/views.ts';
import { dayIndex, parseStoryTime, parts, setClock, storyNow, userSetClock, type ClockInput } from './core/clock.ts';
import { meetDue } from './core/dating-story.ts';
import { userAddCalendar, userRemoveCalendar } from './core/calendar.ts';
import type { SendOpts } from './core/apply.ts';
import { memoryInfo } from './host/memory.ts';
import { swipe } from './core/dating.ts';
import { readRange, type MomentVis } from './core/moment-scope.ts';
import { userStopLive } from './core/live-loc.ts';
import { userAdjustWallet, userComment, userConfirmTransfer, userCreateGroup, userGroupSend, userInitWallet, userInviteToGroup, userKickFromGroup, userLeaveGroup, userRenameGroup, userSetGroupNotice, groupConvId, userRespondFriendRequest, userSendFriendRequest, userPostMoment, userRespondTransfer, userSendTransfer, userToggleLike } from './core/social.ts';
import { cleanNick } from './core/group-extra.ts';
import { squareMethods, type SquareMethods } from './app/square.ts';
import { shopMethods, type ShopMethods } from './app/shop.ts';
import { mailMethods, type MailMethods } from './app/mail.ts';
import { callsMethods, type CallsMethods } from './app/calls.ts';
import { datingMethods, type DatingMethods } from './app/dating.ts';
import { gamesMethods, type GamesMethods } from './app/games.ts';
import { notesMethods, type NotesMethods } from './app/notes.ts';
import { coupleMethods, type CoupleMethods } from './app/couple.ts';
import { theirPhoneMethods, type TheirPhoneMethods } from './app/their-phone.ts';
import { rhythmMethods, type RhythmMethods } from './app/rhythm.ts';
import { moneyMethods, type MoneyMethods } from './app/money.ts';
import { slipsMethods, type SlipsMethods } from './app/slips.ts';
import { wallMethods, type WallMethods } from './app/wall.ts';
import { memoMethods } from './app/memo.ts';
type MemoMethods = typeof memoMethods;

/** 模型生成的人物草稿（导入、生成、摇一摇共用） */
export interface PersonDraft {
  name: string;
  summary: string;
  speechStyle: string;
  signature: string;
  /** 世界书里写的头像链接（导入时可以下载成头像） */
  avatarUrl?: string;
  /** 导入时用不用这个头像（默认用） */
  useAvatar?: boolean;
  /** 与 {{user}} 的关系（只作参考，不写成既定事实） */
  relation?: string;
  /** 别名：英文名、昵称、外号（聊天格式、记忆插件里写别的名字也能对上） */
  aliases?: string[];
  /** 手机上的样子（推测的项标在 guessed 里） */
  online?: OnlineStyle;
  /** 摇一摇：距离 */
  distance?: string;
  /** 已故 / 失踪：不能加为联系人，也不会主动发消息 */
  status?: 'dead' | 'missing';
  /** {{user}} 是否认识 */
  knows?: 'yes' | 'no' | 'unclear';
  note?: string;
  birthday?: string;
}

export function toDraft(j: any): PersonDraft | null {
  const name = String(j?.name ?? '').trim().slice(0, 40);
  if (!name) return null;
  return {
    name,
    summary: String(j.summary ?? '').trim().slice(0, 160),
    speechStyle: String(j.speechStyle ?? '').trim().slice(0, 80),
    signature: String(j.signature ?? '').trim().slice(0, 80),
    ...(j.relation ? { relation: String(j.relation).slice(0, 60) } : {}),
    ...(j.distance ? { distance: String(j.distance).slice(0, 20) } : {}),
    ...(j.status === 'dead' || j.status === 'missing' ? { status: j.status } : {}),
    ...(j.knows === 'yes' || j.knows === 'no' || j.knows === 'unclear' ? { knows: j.knows } : {}),
    ...(j.note ? { note: String(j.note).slice(0, 40) } : {}),
    ...(/^\d{2}-\d{2}$/.test(String(j.birthday ?? '')) ? { birthday: String(j.birthday) } : {}),
    ...(Array.isArray(j.aliases) && j.aliases.length ? { aliases: j.aliases.map((x: unknown) => String(x).trim()).filter((x: string) => x && x !== name).slice(0, 8).map((x: string) => x.slice(0, 30)) } : {}),
    ...(cleanOnline(j.online) ? { online: cleanOnline(j.online)! } : {}),
  };
}



const ONLINE_RULE_TEXT = `online：这个人在手机上、网上是什么样（和现实里可能不一样）。talk 话多话少（chatty 话唠 / normal 普通 / quiet 话少 / terse 惜字如金），speed 回复速度（instant 秒回 / normal / slow 回得慢 / ghost 经常已读不回），typing 打字习惯（标点、表情、语气词、错字、爱发语音之类，一句话），diff 线上和线下的差别（没有就空），sleep 睡觉时间（如 23:30-07:30），busy 平时什么时候忙，city 平时在哪个城市（只在资料写了、而且和 {{user}} 不在一个城市时才填，例如异地、出差、留学），initiative 会不会主动找{{user}}（often 常主动 / sometimes 偶尔 / rarely 很少 / never 几乎不），posts 发动态的频率（daily / often / rarely / never），postStyle 动态里一般发什么（一句话），social 在别人动态下的习惯（active 爱点赞评论 / likes 只点赞 / lurk 只看不互动 / none 完全不碰），calls 是否爱直接打语音视频胜过打字（true/false），avatar 头像大概是什么（一句话）。资料里写得很细（例如分人写的“线上聊天风格”）时，typing、diff 可以写到两三句，把要紧的习惯都留下；随好感、关系变化的行为写进 diff。资料里写了就照着填；没写的按性格推测，并把推测的那几项的键名写进 guessed 数组。`;

/** 从模型输出里取第一个 JSON（对象或数组） */
export function parseJson(raw: string): any {
  // 格式容错：围栏、多余逗号、中文引号、裸换行、输出被截断都尽量修好
  return looseJson(raw, { allowTruncated: true }) ?? null;
}

export interface Scope {
  personId?: string;
  groupId?: string;
  moments?: boolean;
}

/** 会话的键（给拆出去的模块用） */
export function scopeKeyOf(scope: Scope): string {
  return PhoneApp.scopeKey(scope);
}

/** 正文里这些词出现、日期却没变，多半是剧情时间漏更新了 */
export const DAY_WORDS = /第二天|次日|翌日|隔天|第二日|一夜过去|一夜无话|几天后|过了几天|一周后|又过了一天/;
export const TIME_WORDS = /第二天|次日|翌日|隔天|几天后|一周后|几个小时|过了很久|过了一会|傍晚|深夜|半夜|天亮|第二天早上|放学后|下班后|周末/;
export const PHONE_WORDS = /手机|消息|微信|短信|私聊|聊天框|发了|发来|回复|回了|打字|屏幕|通知|联系方式|加好友|好友|电话|来电|未接|挂断|邮件|邮箱|来信|回信|寄信|写信|信封|号码|未读|拉黑|朋友圈|动态|点赞|评论|转发|微博|推特|广场|帖子|发帖|私信|超话|热搜|小红书|论坛|语音|视频通话|转账|转了|转给|红包|付款|付了|扫码|收款|下单|网购|订单|快递|外卖|钱包|余额|截图|表情包|群里|群聊|心动|约会软件|配对|歌单|五子棋|开黑|@/;

export type Status = { kind: 'idle' } | { kind: 'busy'; text: string } | { kind: 'error'; text: string } | { kind: 'info'; text: string };

/**
 * 插件运行时：每个聊天一个 Store + Coordinator；负责把酒馆事件接到数据核心上。
 */

// 各功能的方法拆在 src/app/ 里，这里合并回 PhoneApp
// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface PhoneApp extends SquareMethods, ShopMethods, MailMethods, CallsMethods, DatingMethods, GamesMethods, NotesMethods, RhythmMethods, MemoMethods, MoneyMethods, SlipsMethods, WallMethods, CoupleMethods, TheirPhoneMethods {}

export class PhoneApp {
  store: Store | null = null;
  coord: Coordinator | null = null;
  loadError: string | null = null;
  status: Status = { kind: 'idle' };
  /** 读出来的世界观（界面读过世界书后换成 appWorld；情侣空间出题用，6.2d） */
  worldOf: () => import('./core/world-style.ts').WorldKind = () => 'modern';
  /** 正在等待对方回复的人物 */
  typing = new Set<string>();
  listeners = new Set<() => void>();
  pendingInjection: { key: string; ids: string[] } | null = null;
  replyTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** 回复失败的会话：会话键 → 原因（聊天里显示红色感叹号） */
  replyFail = new Map<string, string>();
  laterRunning = false;
  /** 正在退回到期的红包转账（4.4） */
  moneySweeping = false;
  wallSweeping = false;
  memoRunning = new Set<string>();
  /** 你音乐里的歌（存在浏览器里；人物分享 / 收藏歌时按 ID 找） */
  shareCat: ShareCatalog = {};
  /** 打开聊天、读到存档时（升级前自动备份用） */
  onArchiveLoaded?: (chatKey: string, raw: unknown) => void;
  /** “剧情好像过了一天”的提醒（界面弹一次通知） */
  dayHint: { at: number; text: string } | null = null;
  unsub: (() => void) | null = null;
  /** 距上次正文后更新过了几轮 */
  sinceUpdate = 0;

  constructor(readonly settings: Settings) {
    host.setTierSource(feature => this.tierText(feature));
  }

  /** 尺度分档（6.4）：这次请求要带的档位说明；保守、公开的功能、没人标成年人时为空 */
  tierText(feature: string): string {
    if (!tierFeature(feature)) return '';
    const tier = effectiveTier(this.settings);
    const a = this.state as Archive | null;
    if (tier === 'safe' || !a) return '';
    const chat = this.chat();
    const people = Object.values(a.people)
      .filter(p => p.adult === true)
      .map(p => {
        const cur = personaOf(a, chat, p.id);
        return { ...p, summary: [p.summary, cur.summary].join('\n'), speechStyle: [p.speechStyle ?? '', cur.speechStyle].join('\n') };
      });
    return tierSection(tier, tierPeople(people, p => host.personLore(a.people[p.id]!)).map(p => displayName(a, p.id)));
  }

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
    if (s.kind === 'error') logError(s.text);
    this.emit();
  }

  projected: { raw: Archive; sig: string; view: Archive } | null = null;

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
    void host.refreshLoreMemory().then(() => this.syncMemory());
    this.unsub?.();
    this.store?.dispose();
    this.store = null;
    this.undo = null;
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
    if (meta[host.META_KEY]) this.onArchiveLoaded?.(host.chatKey(), meta[host.META_KEY]);
    const res = loadArchive(meta[host.META_KEY], host.integrity());
    this.migrateFixes = res.kind === 'same' || res.kind === 'forked' ? lastMigrateFixes.slice() : [];
    if (res.kind === 'unsupported') {
      this.loadError = res.reason; // 不覆盖无法识别的存档
      this.emit();
      return;
    }
    const store = new Store(host.chatKey(), res.archive, host.makePersister({ verify: () => this.settings.verifySave }), () => host.chatView());
    this.store = store;
    const coord = new Coordinator(store, { generate: host.generateQuiet }, () => host.chatView(), { limits: DEFAULT_LIMITS, stickers: () => allStickers(this.settings), shareCatalog: () => this.shareCat, longMode: () => this.settings.longMsg ?? 'split', groupLife: () => this.settings.groupLife === true, humanSlips: () => this.settings.humanSlips === true, reactions: () => this.settings.reactions === true, couple: () => (this.settings.couple === true ? this.worldOf() : undefined), currentStore: () => this.store });
    coord.onRun = (tag, status, results) => annotateGen(tag, status === '模型没有提出改动' ? '模型决定这次不回 / 没有新内容' : status, results);
    // 正在跑的是正文后的更新：写明“正在从正文更新手机”，打开手机就知道还没好
    coord.onStart = spec => this.setStatus({ kind: 'busy', text: spec.input.mode === 'reply' && !spec.prompt ? '正在从正文更新手机…' : '手机更新中…' });
    coord.onBusyChange = n => this.setStatus(n > 0 ? (this.status.kind === 'busy' ? this.status : { kind: 'busy', text: '手机更新中…' }) : this.status.kind === 'busy' ? { kind: 'idle' } : this.status);
    this.coord = coord;
    this.unsub = store.subscribe(() => this.emit());
    this.emit();
  }

  /** 改过名字的 App 交给正文和更新器的一行（没改过是空串，提示词不变） */
  appNamesLine(): string {
    return appNamesLine(namedApps(this.settings.home?.custom));
  }

  // ---------- 正文前注入 ----------
  onGenerationStarted(type: string, opts: any, dryRun: boolean): void {
    if (dryRun || type === 'quiet' || opts?.quiet_prompt || !this.store) return;
    if (!this.settings.inject) {
      host.setInjection('', this.settings.injectDepth);
      return;
    }
    const inj = buildInjection(this.state as Archive, host.chatView(), { festivals: this.settings.festivals, weather: this.settings.weatherToStory === true, appNames: this.appNamesLine() });
    host.setInjection(inj.text, this.settings.injectDepth);
    this.pendingInjection = { key: this.store.chatKey, ids: inj.newEventIds };
  }

  // ---------- 正文完成后 ----------
  async onMessageReceived(index: number, type: string): Promise<void> {
    const before = this.state && this.store ? storyNow(this.state, host.chatView()) : null;
    await this.onMessageReceivedInner(index, type);
    // 正文明显过了一天，但手机上的日期没变（没有状态栏、MVU，自动更新也没改时间）：提醒一下
    if (!before || before.source === 'real' || !['normal', 'swipe', 'regenerate', undefined, ''].includes(type) || !this.state) return;
    const raw = String(host.messageAt(index)?.mes ?? '');
    const after = storyNow(this.state, host.chatView());
    if (DAY_WORDS.test(cleanStory(raw)) && dayIndex(after.minutes) === dayIndex(before.minutes)) {
      const p = parts(after.minutes);
      this.dayHint = { at: Date.now(), text: `正文好像过了一天，手机上还是 ${p.m}月${p.d}日。点这里改剧情时间` };
      this.emit();
    }
  }

  async onMessageReceivedInner(index: number, type: string): Promise<void> {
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
    void host.refreshLoreMemory().then(() => this.syncMemory());
    // 状态栏里的关系阶段：记到角色卡对应的人身上（所有 App 的态度都按它来）
    const stageText = storyMeta(rawReply).stage;
    if (stageText) {
      const { char } = host.names();
      const s0 = this.state;
      const pid = s0 ? findOne(s0, char) : undefined;
      if (pid && s0 && s0.stages?.[pid]?.text !== stageText)
        await store.commit(d => {
          d.stages ??= {};
          d.stages[pid] = { text: stageText, src: '正文状态栏', at: storyNow(d, host.chatView()).minutes };
          return { changed: true, value: null };
        });
    }
    const userInputEarly = host.lastUserTextBefore(index);
    // 正文里固定格式的线上聊天：直接记进手机（不调用模型）
    let parsedChat = 0;
    const lines = ['normal', 'swipe', 'regenerate', undefined, ''].includes(type) ? chatLines(stripThinking(rawReply), this.settings.chatFormats ?? []) : [];
    if (lines.length) {
      try {
        parsedChat = await store.commit(d => {
          const c: ApplyContext = { chat: host.chatView(), source: { kind: 'reply', requestId: newId('rq'), anchor }, limits: { ...DEFAULT_LIMITS, maxMessages: 30 }, now: Date.now(), storyText: stripThinking(rawReply), stickers: allStickers(this.settings), ...(userInputEarly !== undefined ? { userInput: userInputEarly } : {}) };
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
          const e = setClock(d, c, { minutes, source: fromVar ? 'mvu' : 'story', ...(label ? { label } : {}), ...(mv.place ? { place: mv.place } : {}), ...('city' in mv && mv.city ? { city: mv.city } : {}), ...(mv.weather ? { weather: mv.weather } : {}) });
          return { changed: !!e, value: null };
        });
      }
    } catch (e) {
      console.warn('[stphone] 读取 MVU 时间失败', e);
    }
    if (!['normal', 'swipe', 'regenerate', undefined, ''].includes(type)) return; // continue/impersonate 等不触发
    const reply = cleanStory(rawReply);
    const userInput = host.lastUserTextBefore(index);
    const mode = updateModeOf(this.settings);
    const extractOnly = mode === 'extract';
    if (mode === 'off' || !this.coord) return;
    const said = `${userInput ?? ''}\n${reply}`;
    // 改过名字的 App（比如广场改叫“Feed”），正文用新名字提到也算提到手机
    const mentioned = PHONE_WORDS.test(said) || !!appNamesPattern(namedApps(this.settings.home?.custom))?.test(said);
    const timePassed = TIME_WORDS.test(reply);
    this.sinceUpdate += 1;
    // 智能：正文提到手机、剧情时间明显推进，或隔了几轮没检查时，才请人物看看要不要主动发消息/发圈
    // 有“跟正文一起”等待回复的会话时，这一轮一定要更新
    // 心动上约的见面就在这几个小时：正文写赴约时不一定提手机，也要更新（记下见面、改约）
    const datingDue = !!this.state && (() => {
      const c = host.chatView();
      const t = storyNow(this.state!, c);
      return t.source !== 'real' && meetDue(this.state!, c, t.minutes);
    })();
    const waitingStory = datingDue || [...this.awaiting.values()].some(sc => this.replyModeOf(sc) === 'story');
    if ((mode === 'mention' || mode === 'extract') && !mentioned && !waitingStory) return;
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
        memory: this.memory(),
        festivals: this.settings.festivals, appNames: this.appNamesLine(),
        recentStory: host.recentStory(index),
        replyText: host.isStoryBrief() ? '（正文原文没有交给手机）' : reply,
        ...(parsedChat ? { parsedChat } : {}),
        ...(extractOnly ? { extractOnly: true } : {}),
        ...(userInput !== undefined ? { userInput } : {}),
      },
      source,
    });
    this.report(res, '正文后更新');
  }

  /**
   * 手动：从最新一段正文里提取手机动作（自动更新没触发、或者漏了的时候用）。
   * 只提取正文里明确写了的，人物不主动；不受飞行模式影响（是你点的）。
   */
  async extractLatest(): Promise<string | null> {
    if (!this.coord || !this.store) return '没有打开的聊天';
    if (host.isStoryBrief()) return '打开了“手机少带正文原文”，没法从正文提取';
    const chat: any[] = (host.ctxChat() ?? []) as any[];
    let index = chat.length - 1;
    while (index >= 0 && (chat[index]?.is_user || chat[index]?.is_system)) index--;
    if (index < 0) return '还没有正文';
    const anchor = host.replyAnchor(index);
    if (!anchor) return '找不到这段正文';
    const raw = String(host.messageAt(index)?.mes ?? '');
    const { user, char } = host.names();
    const userInput = host.lastUserTextBefore(index);
    const res = await this.coord.submit({
      input: {
        mode: 'reply',
        charName: char,
        userName: user,
        lore: host.loreExcerpt(),
        memory: this.memory(),
        festivals: this.settings.festivals, appNames: this.appNamesLine(),
        recentStory: host.recentStory(index),
        replyText: host.isStoryBrief() ? '（正文原文没有交给手机，没法从正文提取）' : cleanStory(raw),
        extractOnly: true,
        ...(userInput !== undefined ? { userInput } : {}),
      },
      source: { kind: 'reply', requestId: newId('rq'), anchor },
    });
    this.report(res, '从正文提取');
    return res.status === 'failed' ? res.error : res.status === 'empty' ? '这段正文里没找到手机上的动作' : null;
  }

  report(res: JobResult, label: string): void {
    if (res.status === 'done') {
      this.grabsAfterUpdate(res.results);
      this.slipsAfterUpdate(res.results);
    }
    if (res.status === 'failed') this.setStatus({ kind: 'error', text: `${label}失败：${res.error}` });
    else if (res.status === 'stale') this.setStatus({ kind: 'info', text: `${label}结果已过期，已丢弃` });
    // 后台自动检查没有新内容很正常，不弹提示；只有玩家点了刷新才告诉 TA
    else if (res.status === 'empty') this.setStatus(label === '刷新' ? { kind: 'info', text: '暂无新内容' } : { kind: 'idle' });
    else {
      // 人物、改时间不算“条”，单独说
      const n = res.results.filter(r => r.outcome === 'committed' && r.type !== 'person.create' && r.type !== 'clock.set').length;
      const born = res.results.filter(r => r.outcome === 'committed' && r.type === 'person.create').length;
      const pending = res.results.filter(r => r.outcome === 'needs_info').length;
      const what = addedWords(res.results.filter(r => r.type !== 'person.create'));
      const head = label === '正文后更新' || label === '从正文提取' ? '从正文更新：' : '';
      this.setStatus({ kind: 'info', text: n || pending || born ? `${head}新增 ${n} 条${what && what !== `${n} 条私聊消息` ? `（${what}）` : n && what ? '消息' : ''}${born ? `，新认识 ${born} 个人` : ''}${pending ? `，${pending} 条待确认` : ''}` : '暂无新内容' });
    }
  }

  // ---------- 玩家操作 ----------
  opCtx(): ApplyContext {
    return { chat: host.chatView(), source: { kind: 'phone_op', requestId: newId('op'), anchor: host.opsAnchor() }, limits: DEFAULT_LIMITS, now: Date.now() };
  }

  async op(fn: (d: Archive, c: ApplyContext) => OpResult): Promise<OpResult> {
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

  // ---------- 5.3 删除后悔一次 ----------
  /** 最近一次能撤销的删除（只留一次；换聊天、超过半小时就不再提供） */
  undo: Undo | null = null;
  /** 打开这个聊天时自动修补存档的记录（存档检查里显示） */
  migrateFixes: string[] = [];
  /** 刚留下撤销时通知界面（界面在提示里加“撤销”按钮） */
  onUndoReady?: (u: Undo) => void;

  /** 提交并记下“删之前”的样子，能后悔一次。label 可以按结果写（返回 null 就不留） */
  async commitUndoable<T>(label: string | ((r: T) => string | null), mutate: (d: Archive) => { changed: boolean; value: T }): Promise<T> {
    const store = this.store;
    if (!store) throw new Error('没有打开的聊天');
    let pair: [Archive, Archive] | null = null;
    const r = await store.commit(mutate, undefined, { capture: (b, a) => (pair = [b, a]) });
    const text = typeof label === 'function' ? label(r) : label;
    const got = pair as [Archive, Archive] | null;
    if (got && text) {
      const u = makeUndo(got[0], got[1], text);
      if (u) {
        this.undo = u;
        this.onUndoReady?.(u);
      }
    }
    return r;
  }

  /** 像 op 一样，但成功后能后悔一次 */
  async opUndoable(label: string | ((r: OpResult) => string | null), fn: (d: Archive, c: ApplyContext) => OpResult): Promise<OpResult> {
    if (!this.store) return { ok: false, reason: '没有打开的聊天' };
    const c = this.opCtx();
    try {
      return await this.commitUndoable<OpResult>(r => (r.ok && !r.duplicate ? (typeof label === 'function' ? label(r) : label) : null), d => {
        const r = fn(d, c);
        return { changed: r.ok && !r.duplicate, value: r };
      });
    } catch (e) {
      return { ok: false, reason: `保存失败：${(e as Error).message}` };
    }
  }

  /** 现在能不能撤销（界面用） */
  undoAvailable(): Undo | null {
    const st = undoState(this.undo, this.store?.state as Archive | undefined);
    if (st !== 'ok') return null;
    return this.undo;
  }

  /** 撤销最近一次删除 */
  async undoLast(): Promise<OpResult> {
    const u = this.undoAvailable();
    if (!u || !this.store) {
      this.undo = null;
      return { ok: false, reason: '没有可以撤销的删除了' };
    }
    try {
      const r = await this.store.commit(d => {
        const x = undoInto(d, u);
        return { changed: x.ok, value: x };
      });
      this.undo = null;
      return r.ok ? { ok: true, eventId: 'undo', duplicate: false } : { ok: false, reason: r.reason };
    } catch (e) {
      return { ok: false, reason: `撤销失败：${(e as Error).message}` };
    }
  }

  async send(personId: string, text: string, opId: string, kind: MsgKind = 'text', opts: SendOpts = {}): Promise<OpResult> {
    // 4.7：给墙投稿（只收文字），墙由程序自动回复，不请模型回
    if (this.state?.people[personId]?.wall) {
      if (kind !== 'text') return { ok: false, reason: '墙只收文字投稿' };
      return this.submitWall(personId, text, opId);
    }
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
    // 飞行模式：谁都不自动回，等你点“让 TA 回复”
    if (this.settings.airplane) return 'manual';
    const id = scope.personId ?? scope.groupId;
    const own = id ? this.settings.convReply[`${host.chatKey()}|${id}`] : undefined;
    if (own) return own;
    if (!this.settings.autoReply) return 'manual';
    // 只玩手机（6.5）：没有正文可等，“跟正文一起”按自动回复
    return effectiveReplyMode(this.settings.replyMode, playModeOf(this.settings.playMode));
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
  scheduleReply(scope: Scope): void {
    const key = PhoneApp.scopeKey(scope);
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    const mode = this.replyModeOf(scope);
    if (mode !== 'auto') {
      this.awaiting.set(key, scope);
      this.emit();
      return;
    }
    this.replyFail.delete(key);
    // 私聊：按作息和人设决定什么时候回、会不会回（不该回的时候不调用模型）
    let delay = Math.max(1, this.settings.replyDelay || 6) * 1000;
    const plan = scope.personId && !scope.moments ? this.replyPlanFor(scope) : null;
    const p = scope.personId ? this.state?.people[scope.personId] : undefined;
    if (plan && p && plan.kind !== 'now') {
      void this.applyPlan(scope, p, plan);
      return;
    }
    if (plan?.kind === 'now') delay = plan.delayMs;
    // 群聊（4.3）：都睡了等第一个人醒、醒着的都在忙等第一个人忙完；热闹的群回得快、冷清的慢
    if (scope.groupId && this.state) {
      const now = storyNow(this.state, host.chatView());
      const heat = archiveGroupLife(this.state, host.chatView(), scope.groupId)?.heat ?? 'normal';
      const pace = groupPace(this.state, host.chatView(), scope.groupId, now.source === 'real' ? null : now.minutes, this.settings.replyDelay || 6, heat);
      if (pace.kind === 'later') {
        void this.groupLater(scope.groupId, pace.at, pace.reason, pace.note, pace.why);
        return;
      }
      delay = pace.delayMs;
    }
    // 这次会回：去掉之前“没回”的灰色提示
    const conv = scope.personId ? dmConvId(scope.personId) : '';
    if (conv && this.state?.replyNotes?.some(x => x.conv === conv)) void this.mutate(d => void (d.replyNotes = (d.replyNotes ?? []).filter(x => x.conv !== conv)));
    if (!scope.moments) this.typing.add(key);
    this.emit();
    this.replyTimers.set(
      key,
      setTimeout(() => {
        this.replyTimers.delete(key);
        void this.requestReply(scope);
      }, delay),
    );
  }

  /** 手动模式：现在就请对方回复 */
  replyNow(scope: Scope, nudge?: string, wake = false): void {
    const key = PhoneApp.scopeKey(scope);
    this.awaiting.delete(key);
    const old = this.replyTimers.get(key);
    if (old) clearTimeout(old);
    this.replyTimers.delete(key);
    void this.requestReply(scope, { ...(nudge ? { nudge } : {}), ...(wake ? { wake: true } : {}) });
  }

  scopeInput(scope: Scope) {
    return {
      ...(scope.personId ? { scopePersonId: scope.personId } : {}),
      ...(scope.groupId ? { scopeGroupId: scope.groupId } : {}),
      ...(scope.moments ? { scopeMoments: true } : {}),
    };
  }

  async requestReply(scope: Scope, extra: { giftArrived?: string; mailArrived?: { id: string; style: 'email' | 'letter'; text: string }; callMissed?: string; nudge?: string; wake?: boolean } = {}): Promise<void> {
    if (!this.coord) return;
    const key = PhoneApp.scopeKey(scope);
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    if (!scope.moments) this.typing.add(key);
    this.emit();
    const res = await this.coord.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: host.loreExcerpt(),
        memory: this.memory(),
        festivals: this.settings.festivals, appNames: this.appNamesLine(), recentStory: host.recentStory(chat.length), ...this.scopeInput(scope), ...extra },
      source: { kind: 'phone_reply', requestId: newId('rq'), anchor: host.opsAnchor() },
    });
    this.typing.delete(key);
    // 失败：聊天里显示红色感叹号（不显示“已读”），点了能看原因、重试
    if (res.status === 'failed' || res.status === 'stale') this.replyFail.set(key, res.error);
    else this.replyFail.delete(key);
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
        memory: this.memory(),
        festivals: this.settings.festivals, appNames: this.appNamesLine(), recentStory: host.recentStory(chat.length), ...this.scopeInput(scope) },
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

  /** 结束实时位置共享（4.8） */
  stopLive(liveId: string) {
    return this.op((d, c) => userStopLive(d, c, newId('op'), liveId));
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

  /** 改群公告（4.3）：群主才能改，空的 = 清空 */
  setGroupNotice(groupId: string, text: string) {
    return this.op((d, c) => userSetGroupNotice(d, c, newId('op'), groupId, text));
  }

  /** 我在这个群的群昵称（4.3）：空的 = 不设 */
  async setGroupNick(groupId: string, nick: string): Promise<void> {
    const n = cleanNick(nick);
    await this.local(d => {
      const all = (d.groupNicks ??= {});
      if (n) all[groupId] = n;
      else delete all[groupId];
      if (!Object.keys(all).length) delete d.groupNicks;
    });
  }

  /** 群消息免打扰（4.3） */
  async setGroupMuted(groupId: string, on: boolean): Promise<void> {
    await this.local(d => {
      const c = d.convs[groupConvId(groupId)];
      if (!c) return;
      if (on) c.muted = true;
      else delete c.muted;
    });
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
    const system = `你在帮玩家为角色扮演里的手机通讯录补全一个人物。只根据玩家给的一句话和角色设定摘录补全，不要编造与{{user}}的共同经历或确定关系。写得像真人，不用网文腔，不要套性格模板。只输出 JSON：{"name":"姓名或称呼","summary":"一句人物设定（不超过60字）","speechStyle":"说话习惯（不超过40字）"}`.replaceAll('{{user}}', user);
    const prompt = `【角色设定摘录】\n${host.loreExcerpt(1500) || '（无）'}\n\n【玩家给的一句话】\n${seed}`;
    try {
      const raw = await host.generateQuiet({ system, user: prompt, feature: 'people' });
      if (isRefusal(raw)) return '模型拒绝了这次请求（多半是内容原因）';
      const j = looseJson(raw, { prefer: '{' }) as any;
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
  async postMoment(text: string, image: string, visibility: MomentVis, people: string[] = [], remind: string[] = []): Promise<OpResult> {
    const r = await this.op((d, c) => userPostMoment(d, c, newId('op'), text, image, visibility, people, remind));
    if (r.ok && visibility !== 'private') this.scheduleReply({ moments: true });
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

  /** 正文里写到的你买的东西、付的钱：确认后从钱包扣（amount 可以改金额，正文没写的要填） */
  confirmPay(eventId: string, amount?: string) {
    return this.op((d, c) => userConfirmPay(d, c, eventId, amount));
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

  /** “这是……”：把多建出来的人（多半是陌生人）并进已有的人 */
  mergePerson(fromId: string, intoId: string) {
    const name = (id: string) => this.state?.people[id]?.name ?? 'TA';
    return this.opUndoable(`把 ${name(fromId)} 并进了 ${name(intoId)}`, (d, c) => userMergePerson(d, c.chat, newId('op'), fromId, intoId));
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
  /** 改“手机上的样子”（手动改的项不再算推测） */
  setOnline(personId: string, patch: Partial<OnlineStyle>, clearGuess: (keyof OnlineStyle)[] = []): Promise<OpResult> {
    return this.op(d => {
      const p = d.people[personId];
      if (!p) return { ok: false, reason: '人物不存在' };
      const o: OnlineStyle = { ...(p.online ?? {}), ...patch };
      for (const k of Object.keys(o) as (keyof OnlineStyle)[]) if (o[k] === '' || o[k] === undefined) delete o[k];
      const guessed = (o.guessed ?? []).filter(k => !clearGuess.includes(k) && !(k in patch));
      if (guessed.length) o.guessed = guessed;
      else delete o.guessed;
      p.online = o;
      return { ok: true, eventId: personId, duplicate: false };
    });
  }

  /** 从角色卡和世界书重新读这个人“手机上的样子” */
  async rereadOnline(personId: string): Promise<string | null> {
    const p = this.state?.people[personId];
    if (!p) return '人物不存在';
    await host.refreshLoreMemory();
    const cards = host.characterCards(4000).filter(c => c.text.includes(p.name) || c.name.includes(p.name));
    const lore = host.personLore(p, 2000);
    const system = `你在整理一个角色扮演人物在手机上、网上的样子（和现实里可能不一样）。只输出一个 JSON 对象。
${ONLINE_RULE_TEXT}
输出格式：{"talk":"","speed":"","typing":"","diff":"","sleep":"","busy":"","city":"","initiative":"","posts":"","postStyle":"","social":"","calls":false,"avatar":"","guessed":[]}`;
    const user = [`【人物】${p.name}：${p.summary}${p.speechStyle ? `｜说话习惯：${p.speechStyle}` : ''}`, ...cards.map(c => `【角色卡「${c.name}」】\n${c.text}`), lore ? `【世界书里关于 TA 的条目】\n${lore}` : ''].filter(Boolean).join('\n\n');
    const j = await this.askJson(system, user, 'people');
    if (typeof j === 'string') return j;
    const o = cleanOnline(Array.isArray(j) ? j[0] : j);
    if (!o) return '没读出来';
    await this.op(d => {
      const q = d.people[personId];
      if (q) q.online = o;
      return { ok: true, eventId: personId, duplicate: false };
    });
    return null;
  }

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

  /**
   * 只玩手机（6.5）：让时间过去。记一条手动时间，再按作息和“会不会主动找你”挑几个人来找你
   * （走已有的“程序安排的回复”）。勿扰时没人主动；飞行模式时只走时间、不调用模型。
   * 返回给人看的一句话。
   */
  async skipTime(kind: SkipKind): Promise<string> {
    const s = this.state;
    if (!s) return '先打开一个聊天';
    const from = storyNow(s, host.chatView()).minutes;
    const to = skipTarget(from, kind);
    if (to === null) return '已经过了这个时间';
    const r = await this.op((d, c) => skipClock(d, c, newId('op'), to));
    if (!r.ok) return r.reason;
    this.emit();
    const span = to - from;
    const head = `${spanText(span)}过去了`;
    if (this.settings.airplane) return `${head}（飞行模式：先不请求回复）`;
    const s2 = this.state;
    if (!s2) return head;
    const waiting = (s2.later ?? []).map(x => x.scope.personId).filter((x): x is string => !!x);
    const picks = reachOut(s2, host.chatView(), from, to, { dnd: !!this.settings.dnd, waiting });
    for (const p of picks) {
      const person = this.state?.people[p.personId];
      if (!person) continue;
      void this.requestReply({ personId: p.personId }, { nudge: reachNudge(person.name, to, p.since, span) });
    }
    return this.settings.dnd ? `${head}（勿扰：人物先不主动找你）` : head;
  }

  /** 手动设某个城市的气候（null = 回到自动判断）；city 为空表示不认识的城市默认用的 */
  setClimate(city: string | undefined, zone: Zone | null) {
    return this.mutate(d => {
      const c = { ...(d.climate ?? {}) };
      const k = city || '*';
      if (zone) c[k] = zone;
      else delete c[k];
      d.climate = c;
    });
  }

  addCalendar(input: Parameters<typeof userAddCalendar>[3]) {
    return this.op((d, c) => userAddCalendar(d, c, newId('op'), input));
  }

  removeCalendar(itemId: string) {
    return this.opUndoable('删除了一条日程', (d, c) => userRemoveCalendar(d, c, newId('op'), itemId));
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
    const name = this.state?.people[personId]?.name ?? 'TA';
    return this.opUndoable(mode === 'all' ? `彻底删除了 ${name}` : `删除了联系人 ${name}`, d => (userDeletePerson(d, personId, mode) ? { ok: true, eventId: personId, duplicate: false } : { ok: false, reason: '人物不存在' }));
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

  readTimer: ReturnType<typeof setTimeout> | undefined;
  readPending = new Set<string>();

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

  /** 从回收站恢复删除的消息 / 信 / 评论 / 动态 */
  restoreDeleted(eventId: string) {
    return this.op(d => (userRestoreDeleted(d, eventId) ? { ok: true, eventId, duplicate: false } : { ok: false, reason: '已经恢复过了' }));
  }

  /** 回收站里彻底删除（不再能恢复） */
  forgetDeleted(ids: string[]) {
    return this.opUndoable(`从回收站彻底删除了 ${ids.length} 条`, d => {
      d.trash = (d.trash ?? []).filter(x => !ids.includes(x.id));
      return { ok: true, eventId: 'trash', duplicate: false };
    });
  }

  /** 删帖 / 删评论（剧情里的动作）：从现在起别人看不到，删之前看过的人还记得；下一段正文会知道 */
  storyDelete(eventId: string) {
    return this.op((d, c) => userStoryDelete(d, c, newId('op'), eventId));
  }

  /** 记一笔：这条被谁瞄到了（TA 只知道这几个字） */
  markPeek(seer: string, text: string, from: string, how: string) {
    return this.op((d, c) => userPeek(d, c, newId('op'), seer, text, from, how));
  }

  deleteMessage(eventId: string) {
    return this.opUndoable('删除了一条', d => (userDeleteMessage(d, eventId) ? { ok: true, eventId, duplicate: false } : { ok: false, reason: '无法删除' }));
  }

  /** 多选删除：一次只从手机里删好几条（一次保存）；返回删成的条数 */
  async deleteMessages(eventIds: string[]): Promise<{ ok: boolean; done: number; reason?: string }> {
    if (!this.store) return { ok: false, done: 0, reason: '没有打开的聊天' };
    try {
      return await this.commitUndoable<{ ok: boolean; done: number }>(r => (r.done ? `删除了 ${r.done} 条` : null), d => {
        const done = eventIds.filter(id => userDeleteMessage(d, id)).length;
        return { changed: done > 0, value: { ok: done > 0, done } };
      });
    } catch (e) {
      return { ok: false, done: 0, reason: (e as Error).message };
    }
  }

  /** 多选“当没发生过”：一次撤掉好几条；已被正文计入的不动，放进 needsRollback 让界面问（force 时一起撤） */
  async revokeMany(eventIds: string[], force = false): Promise<{ revoked: string[]; needsRollback: string[]; reason?: string }> {
    if (!this.store) return { revoked: [], needsRollback: [], reason: '没有打开的聊天' };
    try {
      return await this.store.commit(d => {
        const r = userRevokeEvents(d, host.chatView(), eventIds, { force });
        return { changed: r.revoked.length > 0, value: r };
      });
    } catch (e) {
      return { revoked: [], needsRollback: [], reason: (e as Error).message };
    }
  }

  deleteConversation(convId: string) {
    return this.opUndoable('删除了这个聊天', d => (userDeleteConversation(d, convId) ? { ok: true, eventId: convId, duplicate: false } : { ok: false, reason: '会话不存在' }));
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

  /** 改人物发的消息（只改文字，标记为改过；人物不会知道被改过） */
  async editNpcMessage(eventId: string, text: string): Promise<OpResult> {
    const t = text.trim();
    if (!t) return { ok: false, reason: '内容不能为空' };
    return this.op(d => {
      const e = d.events.find(x => x.id === eventId);
      if (!e || e.actor === 'user' || (e.type !== 'dm.send' && e.type !== 'group.send')) return { ok: false, reason: '只能改人物发的文字消息' };
      e.payload = { ...e.payload, text: t.slice(0, 2000), edited: true };
      return { ok: true, eventId, duplicate: false };
    });
  }

  /** 重说：作废这条以及同一次生成里在它之后的人物消息，再请对方重新回复 */
  async reroll(eventId: string): Promise<OpResult> {
    const s = this.state;
    const e = s?.events.find(x => x.id === eventId);
    if (!s || !e || e.actor === 'user') return { ok: false, reason: '只能重说人物发的消息' };
    const conv = e.type === 'group.send' ? String(e.payload.group ?? '') : e.type === 'dm.send' ? e.actor : '';
    if (!conv) return { ok: false, reason: '只能重说聊天消息' };
    const same = s.events.filter(x => x.source.requestId === e.source.requestId && x.seq >= e.seq && x.actor !== 'user' && x.status === 'committed' && (x.type === 'dm.send' || x.type === 'group.send') && (x.type === 'group.send' ? String(x.payload.group ?? '') === conv : x.actor === conv && x.payload.to === 'user'));
    for (const x of same) await this.revoke(x.id, true);
    const scope: Scope = e.type === 'group.send' ? { groupId: conv } : { personId: conv };
    void this.requestReply(scope);
    return { ok: true, eventId, duplicate: false };
  }

  // ---------- 聊天细节：撤回、拍一拍、红包 ----------
  recall(eventId: string) {
    return this.op((d, c) => userRecall(d, c, newId('op'), eventId));
  }

  /** 6.6：给一条消息点表情（再点同一个就是取消） */
  react(eventId: string, emoji: string) {
    return this.op((d, c) => userReact(d, c, newId('op'), eventId, emoji));
  }

  async pat(where: { dm?: string; group?: string }, target: string): Promise<OpResult> {
    const r = await this.op((d, c) => userPat(d, c, newId('op'), where, target));
    if (r.ok && !r.duplicate && target !== 'user') this.scheduleReply(where.group ? { groupId: where.group } : { personId: where.dm! });
    return r;
  }

  async sendRedPacket(where: { dm?: string; group?: string }, amount: string, count: number, mode: 'normal' | 'lucky' | 'exclusive', note: string, opId: string, forId?: string): Promise<OpResult> {
    const r = await this.op((d, c) => userSendRedPacket(d, c, opId, where, amount, count, mode, note, forId));
    if (r.ok && !r.duplicate) {
      // 群红包：群里醒着的人一个个来抢（4.4）
      const p = where.group && this.state ? [...redPacketStates(this.state, host.chatView()).values()].find(x => x.eventId === r.eventId) : undefined;
      if (p) this.scheduleGrabs(p.id);
      this.scheduleReply(where.group ? { groupId: where.group } : { personId: where.dm! });
    }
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











  // ---------- 商店 ----------
  shopBusy = new Set<string>();




  /** 购物车、地址、搜索记录：不算剧情，直接改存档 */
  local(fn: (a: Archive) => void): Promise<OpResult> {
    return this.op(d => {
      fn(d);
      return { ok: true, eventId: 'shop', duplicate: false };
    });
  }










  deliveryTimer: ReturnType<typeof setTimeout> | undefined;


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



  // ---------- 信件 / 邮件 ----------


  mailBusy = false;





  /** 存档里的非剧情数据直接改（例如删掉图片后清掉引用） */
  mutate(fn: (d: Archive) => void): Promise<OpResult> {
    return this.op(d => {
      fn(d);
      return { ok: true, eventId: 'mutate', duplicate: false };
    });
  }




  // ---------- 电话 ----------




  ringTried = new Set<string>();





  // ---------- 约会（匿名） ----------
  datingBusy = new Set<string>();





  datingTimers = new Map<string, ReturnType<typeof setTimeout>>();


  // ---------- 小游戏 ----------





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
    return this.opUndoable('删除了一条“TA 不会做的事”', d => {
      const p = d.people[personId];
      if (!p) return { ok: false, reason: '人物不存在' };
      p.donts = (p.donts ?? []).filter(x => x !== text);
      return { ok: true, eventId: personId, duplicate: false };
    });
  }

  // ---------- 收藏、备忘录（不算剧情，存在这个聊天的存档里） ----------




  lastMemTime = '';

  /**
   * 记忆插件（数据库、柏宝书）读到的东西用到手机上：
   * 它们记的“当前时间”变了就更新剧情时间；每个人的关系描述记成关系阶段（所有 App 的态度按它来）。
   */
  async syncMemory(): Promise<void> {
    const store = this.store;
    const s = this.state;
    if (!store || !s) return;
    const m = memoryInfo();
    const chat = host.chatView();
    const lastAi = [...chat.messages].map((x, i) => ({ x, i })).reverse().find(o => !o.x.isUser && !o.x.isSystem);
    const anchor = lastAi ? host.replyAnchor(lastAi.i) : null;
    const now = storyNow(s, chat);
    const minutes = m.time && this.settings.statusTime !== false ? parseStoryTime(m.time, now.source === 'real' ? null : now.minutes) : null;
    const timeKey = `${store.chatKey}|${m.time ?? ''}`;
    const roles = m.roles
      .map(r => ({ r, pid: findOne(s, r.name) ?? Object.values(s.people).find(p => r.name === p.name || r.name.includes(p.name) || p.aliases.some(x => x.length > 1 && r.name.includes(x)))?.id }))
      .filter((x): x is { r: (typeof m.roles)[number]; pid: string } => !!x.pid && s.stages?.[`${x.pid}@mem`]?.text !== x.r.text);
    const setTime = minutes !== null && anchor && timeKey !== this.lastMemTime && minutes !== now.minutes;
    if (!setTime && !roles.length) return;
    this.lastMemTime = timeKey;
    await store.commit(d => {
      if (setTime) setClock(d, { chat, source: { kind: 'reply', requestId: newId('rq'), anchor: anchor! }, limits: DEFAULT_LIMITS, now: Date.now() }, { minutes: minutes!, source: 'story', ...(m.place ? { place: m.place.slice(0, 40) } : {}) });
      d.stages ??= {};
      for (const { r, pid } of roles) d.stages[`${pid}@mem`] = { text: r.text, src: r.src, at: storyNow(d, chat).minutes };
      return { changed: true, value: null };
    });
  }

  /** 其他插件给正文的记忆（总结、数据库、柏宝书），带“多久以前” */
  memory(): string {
    const s = this.state;
    const now = s ? storyNow(s, host.chatView()) : null;
    return host.memoryExcerpt(3000, 1500, now && now.source !== 'real' ? now.minutes : null);
  }

  // ---------- 备份恢复 ----------
  /** 用备份里的存档替换这个聊天的手机内容（保留本聊天的存档编号，旧的进行中请求作废） */
  async restoreArchive(raw: unknown): Promise<OpResult> {
    const store = this.store;
    if (!store) return { ok: false, reason: '先在酒馆里打开一个聊天' };
    const r = loadArchive(raw, host.integrity());
    if (r.kind === 'unsupported') return { ok: false, reason: r.reason };
    const next = r.archive;
    let before: Archive | null = null;
    try {
      await store.commit(
        d => {
          const keep = { archiveId: d.archiveId, epoch: d.epoch + 1, boundIntegrity: host.integrity(), lineage: d.lineage, rev: d.rev };
          for (const k of Object.keys(d)) delete (d as unknown as Record<string, unknown>)[k];
          Object.assign(d, next, keep);
          return { changed: true, value: null };
        },
        undefined,
        { capture: b => (before = b) },
      );
    } catch (e) {
      return { ok: false, reason: `恢复失败：${(e as Error).message}` };
    }
    this.loadChat();
    // 5.3 换成备份后也能后悔一次（换回恢复之前的手机内容）
    const was = before as Archive | null;
    if (was && this.store) {
      const u = makeUndo(was, this.store.state as Archive, '用备份替换了手机内容');
      if (u) {
        this.undo = u;
        this.onUndoReady?.(u);
      }
    }
    return { ok: true, eventId: 'restore', duplicate: false };
  }

  // ---------- 我的资料 ----------
  setMe(patch: Partial<MeProfile>): Promise<OpResult> {
    return this.op(d => {
      const me: MeProfile = { ...(d.me ?? {}) };
      for (const [k, v] of Object.entries(patch) as [keyof MeProfile, string | undefined][]) {
        if (k === 'momentRange') {
          const r = readRange(v);
          if (r === 'all') delete me.momentRange;
          else me.momentRange = r;
        } else if (v) me[k] = k === 'signature' ? v.trim().slice(0, 60) : k === 'nickname' ? v.trim().slice(0, 40) : v;
        else delete me[k];
      }
      d.me = me;
      return { ok: true, eventId: 'me', duplicate: false };
    });
  }

  // ---------- 人物：导入、生成、摇一摇 ----------
  async askJson(system: string, user: string, feature: 'people' | 'live' = 'people'): Promise<any | string> {
    try {
      const raw = await host.generateQuiet({ system, user, feature });
      if (isRefusal(raw) && looseJson(raw) === undefined) return '模型拒绝了这次请求（多半是内容原因），可以换个说法或者换个模型再试';
      const j = parseJson(raw);
      return j ?? '没有得到可用的结果，可以再试一次';
    } catch (e) {
      return `请求失败：${(e as Error).message || '已中止'}`;
    }
  }

  knownNames(): string {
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
3. 资料里没写的内容不要编造；summary 用资料里的身份、性格概括（不超过 60 字），speechStyle 写说话特点（资料没有就留空），signature 写个性签名：资料里写了签名、Bio 就照写，没写才按这个人会填的样子写，像这个人真会填的，很多人随手写一句、写个日期或歌名，甚至空着，不要写成有意境的句子，relation 写资料里明确的与 {{user}} 的关系（没有就留空）。
4. 已经在通讯录里的人不要重复：${this.knownNames()}
5. status：这个人在当前剧情时间点的状态——"alive"（在世、能联系）、"dead"（已故）、"missing"（失踪、下落不明、被囚禁等联系不上）。资料里明确写了死亡或失踪才用 dead / missing。死后复活、以别的形式回来、正在剧情里活动的人按现在的状态算（通常是 alive），但别人不一定知道 TA 回来了，写进 note。
6. knows：按设定 {{user}} 现在认不认识这个人——"yes"（明确认识，例如同学、同事、家人、朋友）、"no"（明确不认识，或只是 {{char}} 的亲友而 {{user}} 没见过）、"unclear"（资料没交代）。不要因为人物出现在世界书里就当成认识。
7. note：一句话说明 status 和 knows 的依据（不超过 30 字）。
8. birthday：资料里明确写了生日才填，格式 MM-DD，否则留空。
9. aliases：资料里写明的英文名、昵称、外号、别的称呼（数组，没有就空数组），不要自己起。
10. ${ONLINE_RULE_TEXT}
只输出 JSON 数组：[{"name":"","aliases":[],"summary":"","speechStyle":"","signature":"","relation":"","status":"alive","knows":"yes","note":"","birthday":"","online":{"talk":"","speed":"","typing":"","diff":"","sleep":"","busy":"","city":"","initiative":"","posts":"","postStyle":"","social":"","calls":false,"avatar":"","guessed":[]}}]，最多 24 人。`.replaceAll('{{user}}', user);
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
    const list: PersonDraft[] = arr.map(toDraft).filter((x: PersonDraft | null): x is PersonDraft => !!x && x.name !== user && !names.has(x.name));
    // 角色卡原文里写明的英文名、昵称直接补上（模型漏了也不怕）
    for (const c of host.characterCards(20000)) {
      const al = cardAliases(c.text);
      const d = list.find((x: PersonDraft) => x.name === c.name || c.text.includes(`name: ${x.name}`) || (x.name.length > 1 && c.name.includes(x.name)));
      if (d && al.length) d.aliases = [...new Set([...(d.aliases ?? []), ...al])].filter(a => a !== d.name).slice(0, 10);
    }
    // 世界书 / 角色卡里写了头像图片链接的：记下来，导入时问要不要用
    const allText = [...entries.map(e => e.content), ...host.characterCards(20000).map(c => c.text)].join('\n');
    for (const d of list) {
      const url = findAvatarLink(allText, nameForms(d.name, d.aliases ?? []));
      if (url) d.avatarUrl = url;
    }
    return { list, books: new Set(entries.map(e => e.book)).size };
  }

  /** 按提示生成符合世界观的新人物（不写成与 {{user}} 已有的关系） */
  async generatePeople(hint: string, count = 1): Promise<PersonDraft[] | string> {
    const { user } = host.names();
    const n = Math.max(1, Math.min(5, count));
    const system = `你在为角色扮演生成${n}个新的配角（NPC），会出现在{{user}}的手机通讯录里。
要求：符合下面的世界观和时代背景；名字自然、不与已有人物重名（已有：${this.knownNames()}）；不要编造与{{user}}的共同经历或确定关系。新人物的性格和说话方式要和已有人物明显不同，也不要套“温柔 / 高冷 / 毒舌 / 霸道”这类模板；写得像真人，不用网文腔，不写占有欲、控制欲强的设定（除非玩家要求）。
只输出 JSON 数组：[{"name":"姓名","summary":"身份与性格（不超过60字）","speechStyle":"说话习惯（不超过30字）","signature":"个性签名（不超过20字，像真人随手填的，可以空）"}]`.replaceAll('{{user}}', user);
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
    const system = `你在模拟手机“摇一摇”：找到一个此刻也在摇手机、离{{user}}不远的陌生人。新人物的性格和说话方式要和已有人物明显不同，也不要套“温柔 / 高冷 / 毒舌 / 霸道”这类模板；写得像真人，不用网文腔，不写占有欲、控制欲强的设定（除非玩家要求）。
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
  /** 导入以后：把世界书里的头像链接下载成本地头像（图床不让读的就跳过）；返回没下载成的名字 */
  async importAvatars(list: PersonDraft[], save: (blob: Blob, name: string) => Promise<string>): Promise<string[]> {
    const failed: string[] = [];
    for (const d of list) {
      if (!d.avatarUrl || d.useAvatar === false) continue;
      const p = Object.values(this.state?.people ?? {}).find(x => x.name === d.name);
      if (!p || p.avatar) continue;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        const r = await fetch(d.avatarUrl, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!r.ok) throw new Error(String(r.status));
        const blob = await r.blob();
        if (!/^image\//.test(blob.type) || blob.size < 200) throw new Error('不是图片');
        const id = await save(blob, `${d.name} 的头像`);
        await this.updatePerson(p.id, { avatar: id });
      } catch {
        failed.push(d.name);
      }
    }
    return failed;
  }

  async importPeople(list: PersonDraft[], source: PersonSource, addContact: boolean): Promise<OpResult> {
    return this.op((d, c) => {
      let last = '';
      for (const p of list) {
        const person = userCreatePerson(d, { name: p.name, summary: p.summary, speechStyle: p.speechStyle, signature: p.signature, source, ...(p.status ? { status: p.status } : {}) });
        if (typeof person === 'string') continue;
        last = person.id;
        if (p.birthday) person.birthday = p.birthday;
        if (p.aliases?.length) person.aliases = [...new Set([...person.aliases, ...p.aliases])].slice(0, 10);
        if (p.online) person.online = p.online;
        if (p.knows) person.knows = p.knows;
        if (addContact && !p.status && p.knows !== 'no' && p.knows !== 'unclear') userAddContact(d, c, newId('op'), person.id);
      }
      return last ? { ok: true, eventId: last, duplicate: false } : { ok: false, reason: '没有可导入的人物' };
    });
  }

  people(): Person[] {
    return Object.values(this.store?.state.people ?? {});
  }
}

Object.assign(PhoneApp.prototype, squareMethods, shopMethods, mailMethods, callsMethods, datingMethods, gamesMethods, notesMethods, rhythmMethods, memoMethods, moneyMethods, slipsMethods, wallMethods, coupleMethods, theirPhoneMethods);
