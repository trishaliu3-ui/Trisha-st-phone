import { isCounted, isEventEffective, type ChatView, idSet } from './archive.ts';
import { REACT_EXAMPLE, REACT_RULE, reactionNote } from './reaction-defs.ts';
import { reactionsMap } from './reactions.ts';
import { asleepFor } from './online.ts';
import { shareables, type ShareCatalog } from './share-ref.ts';
import { mediaMentioned } from './story-media.ts';
import { formatMoney, friendRequests, groupStates, momentStates, transferStates, walletState } from './social.ts';
import { PROTOCOL_VERSION, type Anchor, type Archive, type PhoneEvent, type ShareContent } from './types.ts';
import { displayName } from './views.ts';
import { recalledMap, redPacketStates, richLabel } from './wechat.ts';
import { chatTimeLabel, parts, storyNow, timeline, timeStr, WEEKDAYS, type StoryTime, agoText } from './clock.ts';
import { busyLine, lunarOf, overduePlans, upcoming } from './calendar.ts';
import { describeSquare, squareRelated, squareState, type SquareState } from './square.ts';
import { describeGift, describeOrder, shopState } from './shop.ts';
import { describeMail, mailState } from './mail.ts';
import { callFromEvent, callState, describeCall } from './calls.ts';
import { datingMeetBlock, datingSummary, meetRelation } from './dating.ts';
import { datingStoryLines } from './dating-story.ts';
import { compose, layered } from './layers.ts';
import { GUARD_BUDGET, personGuard } from './style.ts';
import { weatherLine } from './weather.ts';
import { describeDelete, describePeek, recentPeeks, storyDeletes } from './knowing.ts';
import { strangerNumber, strangerThread } from './apply.ts';
import { GROUP_LIFE_RULE, groupLifeLine } from './group-life.ts';
import { awayLine, groupPace } from './rhythm.ts';
import { archiveGroupLife } from './group-life-archive.ts';
import { SLIP_RULE, slipNote, type SlipKind } from './slips.ts';
import { WALL_LABEL, WALL_RULE, wallPostNote } from './wall.ts';
import { readScope, scopeNote, SCOPE_RULE } from './moment-scope.ts';
import { activeShares, liveLine } from './live-loc.ts';
import { momentOutOfRange } from './social.ts';
import { COUPLE_EXAMPLES, COUPLE_RULE } from './couple-rule.ts';
import { COUPLE_PROMPT_PEOPLE, coupleLines, coupleStateIn } from './couple-story.ts';

// ---------- 事件的文字描述（注入与提示词共用） ----------

const GAME_NAMES: Record<string, string> = { gomoku: '五子棋', truth: '真心话大冒险', guess: '你说我猜', soup: '海龟汤', chain: '接龙' };

const INJECT_TYPES = ['music.like', 'game.result', 'call.log', 'dm.send', 'group.send', 'transfer.send', 'transfer.accept', 'transfer.return', 'moment.post', 'moment.comment', 'moment.like', 'group.create', 'group.invite', 'group.leave', 'group.kick', 'group.rename', 'group.notice', 'contact.request', 'contact.respond', 'contact.add', 'msg.recall', 'pat', 'redpacket.send', 'redpacket.grab', 'dm.read', 'calendar.add', 'post.delete', 'peek', 'loc.stop'];

function who(a: Archive, id: string): string {
  return id === 'user' ? '{{user}}' : displayName(a, id);
}

function contentOf(e: PhoneEvent): string {
  return richLabel(e.payload);
}

export function describeEvent(a: Archive, e: PhoneEvent, opts: { read?: boolean; groupNames?: Map<string, string>; sq?: SquareState } = {}): string {
  if (e.type.startsWith('sq.')) return opts.sq ? describeSquare(a, opts.sq, e, id => who(a, id)) : '';
  const unread = opts.read === false && e.actor !== 'user' ? '（{{user}} 尚未查看）' : '';
  const gname = (gid: unknown) => opts.groupNames?.get(String(gid)) ?? '群聊';
  switch (e.type) {
    case 'dm.send': {
      const kind = e.payload.via === 'sms' ? '短信' : '私聊';
      const strange = e.payload.stranger ? `（陌生人，不在{{user}}通讯录里${e.payload.number ? `，号码 ${String(e.payload.number)}` : ''}）` : '';
      // 4.7：给墙投稿、墙的自动回复
      if (e.actor === 'user' && e.payload.wall) {
        const anon = (e.payload.wall as { anon?: boolean }).anon !== false;
        return `{{user}} 给「${who(a, String(e.payload.to))}」投了一条${anon ? '匿名' : '署名'}稿：${contentOf(e)}${anon ? '（只有{{user}}自己知道是 TA 投的）' : ''}`;
      }
      if (e.payload.wallAck) return `「${who(a, e.actor)}」自动回复：${contentOf(e)}`;
      return e.actor === 'user' ? `${kind} {{user}} → ${who(a, String(e.payload.to))}${strange}：${contentOf(e)}` : `${kind} ${who(a, e.actor)}${strange} → {{user}}：${contentOf(e)}${unread}`;
    }
    case 'post.delete':
      return describeDelete(a, e, id => who(a, id));
    case 'peek':
      return describePeek(a, e, id => who(a, id));
    case 'group.send':
      return `群「${gname(e.payload.group)}」${who(a, e.actor)}：${contentOf(e)}${unread}`;
    case 'transfer.send':
      return `转账 ${who(a, e.actor)} → ${who(a, String(e.payload.to))} ${formatMoney(Number(e.payload.amount))}${e.payload.note ? `（备注：${String(e.payload.note)}）` : ''}${unread}`;
    case 'transfer.accept':
      return `${who(a, e.actor)} 收下了一笔转账`;
    case 'transfer.return':
      return e.payload.auto ? `一笔转账超过 24 小时没收款，钱自动退回给了转账的人` : `${who(a, e.actor)} 退还了一笔转账`;
    case 'redpacket.refund':
      return `${who(a, e.actor)} 的红包超过 24 小时没领完，剩下的钱自动退回`;
    case 'moment.post':
      if (a.people[e.actor]?.wall) return `朋友圈 ${who(a, e.actor)} 发布：${String(e.payload.text ?? '')}${wallPostNote(e.payload)}`;
      return `朋友圈 ${who(a, e.actor)} 发布：${String(e.payload.text ?? '')}${e.payload.image ? ` [图片：${String(e.payload.image)}]` : ''}${e.actor === 'user' ? scopeNote(readScope(e.payload), id => who(a, id)) : ''}`;
    case 'moment.comment':
      return `朋友圈 ${who(a, e.actor)} 评论：${String(e.payload.text ?? '')}`;
    case 'moment.like':
      return `朋友圈 ${who(a, e.actor)} 点了赞`;
    case 'group.create':
      return `建立了群聊「${String(e.payload.name ?? '')}」`;
    case 'group.invite':
      return `群「${gname(e.payload.group)}」有新成员加入`;
    case 'group.leave':
      return `${who(a, e.actor)} 退出了群「${gname(e.payload.group)}」`;
    case 'group.kick':
      return `${who(a, e.actor)} 把 ${((e.payload.members as string[]) ?? []).map(m => who(a, m)).join('、')} 移出了群「${gname(e.payload.group)}」`;
    case 'group.rename':
      return `${who(a, e.actor)} 把群名改成了「${String(e.payload.name ?? '')}」`;
    case 'group.notice':
      return String(e.payload.text ?? '').trim() ? `${who(a, e.actor)} 把群「${gname(e.payload.group)}」的群公告改成：${String(e.payload.text ?? '')}` : `${who(a, e.actor)} 清空了群「${gname(e.payload.group)}」的群公告`;
    case 'contact.request':
      return `${who(a, e.actor)} 向 ${who(a, String(e.payload.to))} 发送了好友申请${e.payload.greeting ? `：“${String(e.payload.greeting)}”` : ''}`;
    case 'contact.respond':
      return `${who(a, e.actor)} ${e.payload.action === 'accept' ? '通过了' : '没有通过'}好友申请`;
    case 'contact.add':
      return `{{user}} 和 ${who(a, String(e.payload.personId))} 成为了联系人`;
    case 'msg.recall': {
      const t = a.events.find(x => x.id === e.payload.target);
      const why = e.payload.slip ? `，${slipNote(e.payload.slip as SlipKind)}` : '';
      return `${who(a, e.actor)} 撤回了一条消息${t ? `（原内容：${contentOf(t)}${why}；对方可能已经看到）` : ''}`;
    }
    case 'loc.stop':
      return `${who(a, e.actor)} ${e.payload.group ? `在群「${gname(e.payload.group)}」里` : ''}结束了实时位置共享，对方从这时起看不到 TA 在哪儿了`;
    case 'typing.abandon': {
      const where = e.payload.group ? `在群「${gname(e.payload.group)}」里` : '';
      return `${who(a, e.actor)} ${where}打了字又没发出去（{{user}}只看到一会儿“正在输入…”）`;
    }
    case 'pat': {
      const t = String(e.payload.target);
      const where = e.payload.group ? `在群「${gname(e.payload.group)}」里` : '在私聊里';
      return `${who(a, e.actor)} ${where}拍了拍${t === e.actor ? '自己' : who(a, t)}`;
    }
    case 'redpacket.send': {
      const where = e.payload.group ? `在群「${gname(e.payload.group)}」发了${e.payload.mode === 'exclusive' && e.payload.for ? `给 ${who(a, String(e.payload.for))} 的专属红包` : `${e.payload.mode === 'lucky' ? '拼手气' : '普通'}红包（${Number(e.payload.count ?? 1)} 个）`}` : `给 ${who(a, String(e.payload.to))} 发了红包`;
      return `${who(a, e.actor)} ${where}，共 ${formatMoney(Number(e.payload.amount))}「${String(e.payload.note ?? '')}」${unread}`;
    }
    case 'redpacket.grab':
      return `${who(a, e.actor)} 领取了红包`;
    case 'dm.read':
      return `${who(a, e.actor)} 看了 {{user}} 的消息，暂时没有回复`;
    case 'music.like':
      return `${who(a, e.actor)} 把{{user}}分享的${String(e.payload.title ?? '歌')}收藏进了自己的歌单`;
    case 'game.result':
      return `{{user}} 和 ${who(a, String(e.payload.with))} 在手机上玩了${String(e.payload.kindName ?? GAME_NAMES[String(e.payload.kind)] ?? '小游戏')}：${String(e.payload.result ?? '')}${e.payload.highlight ? `（${String(e.payload.highlight)}）` : ''}`;
    case 'call.log':
      return describeCall(callFromEvent(e), id => who(a, id));
    case 'calendar.add':
      return `${e.payload.changed ? '日历上的约定改到' : '日历记下'}：${String(e.payload.date ?? '')}${e.payload.time ? ` ${String(e.payload.time)}` : ''} ${String(e.payload.title ?? '')}`;
    default:
      return '';
  }
}

/** 现在在睡觉的人（按各自的作息和剧情时间）：他们不会主动做任何事 */
function asleepNow(a: Archive, t: StoryTime): string {
  if (t.source === 'real') return '';
  const mod = ((t.minutes % 1440) + 1440) % 1440;
  const list = Object.values(a.people).filter(p => !p.status && asleepFor(p.online, mod) > 0).map(p => `${p.name}（睡到 ${p.online!.sleep!.split(/[-~～到至]/)[1]}）`);
  return list.length ? `\n现在在睡觉：${list.join('、')}。他们不会主动发消息、发圈、打电话；正文里写了被吵醒才算醒。` : '';
}

/** 给模型看的“现在”：日期、星期、农历、时间、地点、天气 */
export function describeNow(t: StoryTime, a?: Archive, chat?: ChatView): string {
  if (t.source === 'real') return '（还不知道剧情时间）';
  const wl = a && chat ? weatherLine(a, chat, t) : '';
  const p = parts(t.minutes);
  const l = lunarOf(t.minutes);
  return `${t.label ? `${t.label}（约 ` : ''}${p.y}年${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}${t.label ? '）' : ''}${l ? ` 农历${l.month}${l.day}` : ''} ${timeStr(p)}${t.city && !(t.place ?? '').includes(t.city) ? `，城市：${t.city}` : ''}${t.place ? `，地点：${t.place}` : ''}${wl ? `\n天气（${t.weather ? '正文写的' : '手机上的天气预报，正文没写时就是这样'}）：${wl}` : t.weather ? `，天气：${t.weather}` : ''}`;
}

function upcomingLines(a: Archive, chat: ChatView, now: StoryTime, days: number, real: boolean, ids = false): string[] {
  if (now.source === 'real') return [];
  return upcoming(a, chat, now.minutes, days, { real }).map(u => {
    const p = parts(u.minutes);
    const when = u.inDays === 0 ? '今天' : u.inDays === 1 ? '明天' : `${p.m}月${p.d}日（${WEEKDAYS[p.wd]}）`;
    const it = u.item;
    const with_ = it.people?.length ? `，和 ${it.people.map(x => displayName(a, x)).join('、')}` : '';
    return `${ids && it.from === 'story' ? `[${it.id}] ` : ''}${when}：${it.title}${it.time ? ` ${it.time}${it.end ? `–${it.end}` : ''}` : ''}${it.place ? ` @${it.place}` : ''}${with_}${it.repeat && it.repeat !== 'none' ? `（${it.repeat === 'weekly' ? '每周' : it.repeat === 'monthly' ? '每月' : '每年'}重复）` : '（一次性）'}${it.from === 'user' ? '（{{user}} 自己记的，只有 {{user}} 知道，除非告诉过别人）' : ''}${it.note ? `（${it.note}）` : ''}`;
  });
}

// ---------- 正文生成前注入 ----------

/** 给正文的隐私规则：谁知道手机上的什么；瞄到一眼只知道那几个字 */
const PRIVACY_LINE =
  '隐私：手机里的内容默认只有当事人知道。私聊只有双方知道，群聊只有群成员知道；{{user}} 自己的购物、账单、日历、听歌、相册、备忘录、匿名账号和约会软件只有 {{user}} 知道。除非 {{user}} 分享过、当面说过或让人看到了手机，其他人物不会知道。' +
  '别人瞄到屏幕、偷看手机、看到弹出的通知、听到电话的片段，只知道看到、听到的那几个字，不知道前因后果、是谁的完整对话、之前聊了什么；可以按性格猜、试探、问或者误会，但猜的不一定对，不能说出没看到的内容。';

export interface Injection {
  text: string;
  /** 本次作为“新事件”提供给正文的事件 ID；正文完成后标记为已计入 */
  newEventIds: string[];
}

const MAX_NEW_IN_INJECTION = 40;
const HISTORY_PER_CONV = 4;

/**
 * 给主模型的手机状态。新事件 = 生效且尚未被有效正文计入；之后只作为历史参考，避免重复结算。
 */
export function buildInjection(a: Archive, chat: ChatView, opts: { festivals?: boolean; weather?: boolean; appNames?: string } = {}): Injection {
  const groups = groupStates(a, chat);
  const groupNames = new Map([...groups].map(([k, g]) => [k, g.name]));
  const sq = squareState(a, chat);
  // 广场只把和 {{user}} 有关的内容交给正文
  const effective = a.events.filter(e => (INJECT_TYPES.includes(e.type) || squareRelated(a, sq, e)) && isEventEffective(a, e, chat));
  const fresh = effective.filter(e => !isCounted(e, chat)).slice(-MAX_NEW_IN_INJECTION);
  const freshIds = new Set(fresh.map(e => e.id));
  const convOf = (e: PhoneEvent) => (e.payload.group ? `grp_${String(e.payload.group)}` : `dm_${e.actor === 'user' ? String(e.payload.to) : e.actor}`);
  const recalled = recalledMap(a, chat);
  const isRead = (e: PhoneEvent) => e.seq <= (a.convs[convOf(e)]?.readSeq ?? 0);

  const out: string[] = [];
  if (fresh.length) {
    out.push(
      '【手机：本轮之前新发生的互动】',
      '以下是 {{user}} 手机上已经实际发生、尚未在剧情中体现的事。它们是既定事实，请在本轮剧情和变量判断中按角色设定自然考虑；不要重复描写成新发生，也不要让人物知道他们无从得知的内容。转账以记录状态为准。',
      PRIVACY_LINE,
      ...fresh.map(e => `- ${describeEvent(a, e, { read: isRead(e), groupNames, sq })}`),
    );
  }
  const history: string[] = [];
  for (const conv of Object.values(a.convs)) {
    const msgs = effective
      // 本地删除的消息不再作为历史原文注入；尚未计入的仍作为“已发生的事”交给正文一次
      .filter(e => (e.type === 'dm.send' || e.type === 'group.send') && !freshIds.has(e.id) && !idSet(a.deletedEvents).has(e.id) && !recalled.has(e.id) && e.seq > conv.clearedSeq && convOf(e) === conv.id)
      .slice(-HISTORY_PER_CONV);
    history.push(...msgs.map(e => `- ${describeEvent(a, e, { groupNames })}`));
  }
  const pending = [...transferStates(a, chat).values()].filter(t => t.status === 'pending' && !freshIds.has(t.eventId));
  history.push(...pending.map(t => `- 仍待领取的转账：${who(a, t.from)} → ${who(a, t.to)} ${formatMoney(t.amount)}`));
  for (const p of redPacketStates(a, chat).values()) {
    if (p.grabs.length >= p.shares.length || p.expired || freshIds.has(p.eventId)) continue;
    history.push(`- 还没领完的红包：${who(a, p.from)} ${p.group ? `在群「${groupNames.get(p.group) ?? ''}」` : `给 ${who(a, p.to ?? '')}`}（已领 ${p.grabs.length}/${p.count}）`);
  }
  // 删掉的帖子：看过的人还记得（已经交给过正文的，作为背景留着）
  for (const e of storyDeletes(a, chat).slice(-3)) if (!freshIds.has(e.id)) history.push(`- ${describeDelete(a, e, id => who(a, id))}`);
  // 谁瞄到过什么：只知道那几个字
  for (const e of recentPeeks(a, chat)) if (!freshIds.has(e.id)) history.push(`- ${describePeek(a, e, id => who(a, id))}`);
  if (a.sqMe?.name && sq.posts.size) history.push(`- {{user}} 在广场（公开社交平台）的网名是「${a.sqMe.name}」@${a.sqMe.handle}，粉丝 ${sq.followers.size}；${a.sqMe.public ? '认识 {{user}} 的人知道这个账号是 TA' : '路人和认识的人都不知道这个账号是 {{user}}，除非剧情里公开过'}${a.sqMe.locked ? '；帖子受保护，只有关注者能看到' : ''}`);
  // 商店：在路上的快递、最近三天送达的东西（礼物送达后对方知道）
  const shop = shopState(a, chat);
  for (const o of shop.orders.slice(0, 20)) {
    const recent = o.stage !== 'delivered' || shop.now - (o.at + o.span) < 3 * 1440;
    if (recent && !(o.refunded && o.to === 'user')) history.push(`- ${describeOrder(a, o, id => who(a, id), shop.now)}`);
  }
  const ms = mailState(a, chat);
  for (const m of ms.mails.slice(0, 12)) if (!m.delivered || ms.now - m.arrive < 3 * 1440) history.push(`- ${describeMail(m, id => who(a, id), ms.now)}`);
  for (const g of shop.received.slice(0, 10)) if (g.stage !== 'delivered' || shop.now - (g.at + g.span) < 3 * 1440) history.push(`- ${describeGift(g, id => who(a, id), shop.now)}`);
  history.push(...datingSummary(a, id => who(a, id), storyNow(a, chat).minutes, chat).map(l => (l.startsWith('  ') ? l : `- ${l}`)));
  if (history.length) out.push('【手机：近期记录（已在剧情中体现，仅供参考，不要重复结算）】', ...(fresh.length ? [] : [PRIVACY_LINE]), ...history);
  {
    const t = storyNow(a, chat);
    if (t.source !== 'real') out.push(...datingMeetBlock(a, id => who(a, id), t.minutes, chat));
  }
  const soon = upcomingLines(a, chat, storyNow(a, chat), 7, opts.festivals ?? true);
  if (soon.length) out.push('【手机日历：接下来 7 天】', ...soon.map(x => `- ${x}`));
  if (opts.weather) {
    const wl = weatherLine(a, chat);
    if (wl) out.push('【手机天气预报】', `- ${wl}`, '- 正文没写天气时可以照这个写；剧情需要别的天气也可以，以正文为准。');
  }
  // 0.50：改过名字的 App（一行；没改过不带）
  if (opts.appNames) out.push('【手机 App 的叫法】', `- ${opts.appNames}`);
  return { text: out.join('\n'), newEventIds: fresh.map(e => e.id) };
}

export function markCounted(a: Archive, eventIds: string[], anchor: Anchor): boolean {
  let changed = false;
  for (const e of a.events) {
    if (eventIds.includes(e.id) && (e.countedBy?.mid !== anchor.mid || e.countedBy?.swipe !== anchor.swipe)) {
      e.countedBy = { ...anchor };
      changed = true;
    }
  }
  return changed;
}

// ---------- 后置更新请求 ----------

export type UpdateMode = 'reply' | 'refresh' | 'phone_reply';

export interface UpdateInput {
  mode: UpdateMode;
  charName: string;
  userName: string;
  /** 角色卡与世界书中与手机相关的设定摘录（由宿主层按预算准备） */
  lore: string;
  /** 最近几楼正文（旧 → 新） */
  recentStory: { speaker: string; text: string }[];
  /** mode=reply 时：本轮玩家输入与回复 */
  userInput?: string;
  replyText?: string;
  /** 刷新/回应的范围：人物 ID、群 ID，或 'moments' */
  scopePersonId?: string;
  scopeGroupId?: string;
  scopeMoments?: boolean;
  /** 你音乐里、书架上的东西（人物分享实物用） */
  shareCatalog?: ShareCatalog;
  /** 可用表情的含义 */
  stickers?: string[];
  /** 其他插件（总结、长期记忆等）注入给正文的内容 */
  memory?: string;
  /** 日历里是否包含现实节日 */
  festivals?: boolean;
  /** 改过名字的 App（appNamesLine 给的一行；没改过不传） */
  appNames?: string;
  /** 你手动叫醒的：在睡觉的人这次也可以回 */
  wake?: boolean;
  /** 只提取正文里明确发生的手机动作，人物不主动（“只看不动”） */
  extractOnly?: boolean;
  /** 正文里固定格式的线上聊天，程序已经记进手机的条数 */
  parsedChat?: number;
  /** 送给 scopePersonId 的礼物刚送到 */
  giftArrived?: string;
  /** 程序安排的回复（睡醒了、忙完了、之前已读不回现在补一句、被叫醒） */
  nudge?: string;
  /** {{user}} 给 scopePersonId 打电话没打通（附留言） */
  callMissed?: string;
  /** 群像真的群（4.2，设置里开了才有）：每个群写一行“群里的样子” */
  groupLife?: boolean;
  /** 人物会手滑（4.6，设置里开了才有）：打错字撤回、发错地方、深夜冲动、打了字没发 */
  humanSlips?: boolean;
  /** 表情回应（6.6）：开着才带规则和消息后面的回应标注 */
  reactions?: boolean;
  /** 情侣空间（6.2d）：设置开着时是世界观（出题用），关着不传 */
  couple?: import('./world-style.ts').WorldKind;
  /** {{user}} 写给 scopePersonId 的信刚送到 */
  mailArrived?: { id: string; style: 'email' | 'letter'; text: string };
}

/**
 * 消息和正文后更新的规则：按这次用得上的功能拼，用不上的不带（提示词短一些，模型注意力也集中些）。
 * 设置里“写法要求”能看到完整的一份。
 */
const UPDATE_INTRO = `你是“小手机”插件的后台更新器。你不写剧情，只根据给定资料，判断{{user}}手机上是否需要新增内容，并按格式输出候选提议。程序会校验后才正式生效。`;

/** 每条规则：哪些情况下要带（need 里有任一标记）；always = 一直带 */
const UPDATE_RULES: { need: string[] | 'always'; text: string; ex?: string[] }[] = [
  { need: 'always', text: `只引用下方列出的 ID（人物、群、动态、转账、消息）；需要新人物时先用 person.create 提议，再用 "$ref" 在同批引用。`, ex: [`{"ref":"n1","type":"person.create","kind":"new","origin":"extracted","person":{"name":"…","summary":"一句设定"}}`, `{"ref":"k1","type":"contact.add","kind":"new","origin":"extracted","to":"$n1"}`] },
  { need: 'always', text: `区分两类来源：
   - origin "extracted"：正文里已经明确发生的手机动作，忠实提取，保留原文，不改写、不重复。
   - origin "npc_initiative"：人物基于人设、关系和刚发生的事主动做的事。必须符合人设、所在时间地点和知识范围；不能替{{user}}承诺、消费，也不能编造未发生的共同经历。` },
  { need: ['reply'], text: `{{user}} 的发言只能来自正文或玩家输入中明确的内容（actor "user"，origin "extracted"，content.quote 为 true，text 为玩家原话）。“想发”“打了又删”“没有发”都不算。指代或内容不清时用 kind "unsure" 并写 missing。{{user}} 的转账只能提出待确认（actor "user"），由玩家自己在手机里确认。`, ex: [`{"ref":"u1","type":"dm.send","kind":"new","origin":"extracted","actor":"user","to":"<人物ID>","content":{"text":"玩家原话","quote":true}}`] },
  { need: 'always', text: `提到过去已发生的消息时用 kind "refers"，refers 填事件 ID，不要当成新消息。` },
  { need: 'always', text: `人设与分寸：严格遵守上面的共用规则 A~E。另外，同一个人一轮里主动做的事一般不超过一两件；转账、红包、送礼、拍一拍、撤回、改人设都是偶尔才有的事。程序会自动丢掉带动作描写、过长、表情过多、和自己最近说过的话几乎一样的消息。` },
  { need: 'always', text: `没有合理的新内容就返回空数组。不是每个人每轮都要说话。图片只用文字描述，写在 content.image。` },
  { need: ['reply'], text: `正文里明确写了某人给{{user}}发来短信或消息、但 TA 不是联系人（陌生号码、刚认识的人、送快递的、同学群里加的人……）时，照样用 dm.send 记（origin "extracted"，照原文），程序会放进“陌生人”，不用先加联系人；人物列表里还没有这个人（刚出场）就先 person.create 再用 "$ref"。发的是短信加 "via":"sms"；正文写了号码就加 "number"。`, ex: [`{"ref":"n2","type":"person.create","kind":"new","origin":"extracted","person":{"name":"<正文里的称呼>","summary":"<正文里能看出的一句>"}}`, `{"ref":"m2","type":"dm.send","kind":"new","origin":"extracted","actor":"$n2","to":"user","via":"sms","number":"<正文写了才填>","content":{"text":"<正文原文>"}}`] },
  { need: ['reply'], text: `瞄到一眼：正文里写到有人瞄到{{user}}的屏幕、偷看手机、看到弹出的通知、听到电话的片段，用 peek 记下：actor 是看到的人，content.text 只写 TA 真正看到 / 听到的那几个字（不是整段对话），from 写消息是谁发的（人物 ID，或 "user"，不知道就省略），how 写怎么看到的。这个人以后只知道这几个字。`, ex: [`{"ref":"pk1","type":"peek","origin":"extracted","actor":"<看到的人ID>","from":"<消息是谁发的>","how":"瞄到通知","content":{"text":"<只看到的几个字>"}}`] },
  { need: 'always', text: `只能给已是联系人、且未被拉黑的人物生成私聊、转账和朋友圈内容（陌生人对话里已经在聊的，可以接着回）。`, ex: [`{"ref":"m1","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"<人物ID>","to":"user","content":{"text":"…"},"basis":"一句话依据"}`, `{"ref":"v1","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"<人物ID>","to":"user","content":{"voice":"语音里说的话"}}`, `{"ref":"s1","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"<人物ID>","to":"user","content":{"sticker":"表情含义"}}`] },
  { need: 'always', text: `消息形式：除了 content.text，人物也可以发 content.voice（语音，写说的话）、content.location（位置，写地点名）、content.sticker（表情，只能写【可用表情】里列出的含义之一）、content.image（图片描述）。每条只用一种。私聊也可以用 replyTo 引用某条消息。真人发消息多半短；话多的时候会分几条连着发。真需要认真说一大段（吵架、解释、道歉、表白、深夜长谈）时，可以发一整段，在这条提议里加 "long": true，不要常用。` },
  { need: ['group'], text: `群聊：成员之间可以互相接话、讨论安排，不必每句都对着{{user}}；replyTo 可填被回复的消息 ID。只给{{user}}仍在其中的群生成消息。`, ex: [`{"ref":"g1","type":"group.send","kind":"new","origin":"npc_initiative","group":"<群ID>","actor":"<人物ID>","content":{"text":"…"},"replyTo":"<可选：消息ID>"}`, `{"ref":"q1","type":"group.create","origin":"extracted","name":"群名","members":["<人物ID>","<人物ID>"]}`] },
  { need: ['group-life'], text: GROUP_LIFE_RULE },
  { need: ['slips'], text: SLIP_RULE },
  { need: ['react'], text: REACT_RULE, ex: [REACT_EXAMPLE] },
  { need: ['couple'], text: COUPLE_RULE, ex: COUPLE_EXAMPLES },
  { need: ['wall'], text: WALL_RULE },
  { need: ['mscope'], text: SCOPE_RULE },
  { need: ['moments'], text: `朋友圈：人物可以按性格发动态、给可见的动态点赞或评论；不是每个人都要参与，普通动态可以没人回应。不要替{{user}}编朋友圈、点赞或评论；只有正文或玩家输入里明确写了{{user}}发了 / 评论了 / 点赞了的，才用 actor "user"、origin "extracted" 记下来（照原文，不改写）。`, ex: [`{"ref":"p1","type":"moment.post","origin":"npc_initiative","actor":"<人物ID>","content":{"text":"…","image":"可选：图片描述"}}`, `{"ref":"l1","type":"moment.like","origin":"npc_initiative","actor":"<人物ID>","post":"<动态ID>"}`, `{"ref":"c1","type":"moment.comment","origin":"npc_initiative","actor":"<人物ID>","post":"<动态ID>","content":{"text":"…"},"replyTo":"<可选：评论ID>"}`] },
  { need: ['share-in'], text: `分享：{{user}}分享来的文章、链接、动态、聊天记录，人物要真的“看了内容”再回应：怎么回由这个人的性格、兴趣和与{{user}}的关系决定（同一个人前后要一致，不感兴趣也可以只回一句或不回），不要每次都用同一种反应；群里不同的人看法可以不同、互相接话。` },
  { need: ['shareables'], text: `人物也可以用 content.share 分享东西：清单里有的写 source 和 ref（商品、广场帖子、自己的朋友圈、{{user}} 分享过的歌），点开就是实物；清单外的写 title、desc 当链接。`, ex: [`{"ref":"z2","type":"dm.send","kind":"new","origin":"npc_initiative","actor":"<人物ID>","to":"user","content":{"share":{"title":"标题","desc":"内容摘要"}}}`] },
  { need: ['share-shop'], text: `{{user}} 分享商品时，喜欢的人可以说要买给 {{user}}（用送礼物的方式真的下单），不要光说不做；也可以只是评论。` },
  { need: ['share-book'], text: `{{user}}分享的小说片段，人物按自己的阅读口味和性格去读、去评，像真的读过这段一样，就内容本身说话，不要硬扯到自己和{{user}}的关系上，只能根据分享出来的内容说话，不要假装知道后面的情节，也不要替{{user}}剧透。` },
  { need: ['share-music'], text: `{{user}}分享的歌（source 为 music），人物按自己的音乐口味和性格回应：只针对分享出来的歌名、歌词和“听感”描述（节奏、能量、起伏）说话；对这首歌真实的背景知道就可以聊，不知道不要编；没分享的歌词不要接着往下唱。真的喜欢的话可以收藏进自己的歌单：{"type":"music.like","actor":"<人物ID>","ref":"<歌的 ID>"}（只能是{{user}}分享给 TA 的歌，不要每首都收藏）。“一起听”时两个人在同一时间听同一首歌，可以像真的在听一样，但别每首都长篇评论。` },
  { need: ['share-game'], text: `{{user}} 发来的小游戏邀请（“来玩xx吗？”）按心情和性格答应、推脱或者讨价还价；` },
  { need: ['share-misc'], text: `{{user}} 分享的天气、位置、账单、小游戏战绩，就当朋友之间顺手发的，自然接话（提醒带伞、问到了没、吐槽花钱、不服再来一局），别小题大做。` },
  { need: ['share-dating'], text: `{{user}} 分享的约会软件截图（source 为 dating）：收到的人从这一刻起知道{{user}}在用约会软件，按两人的关系和性格反应（八卦、帮着看、吃醋、劝两句都行），只能就截图里的内容说话，不要认出截图里的人是谁。` },
  { need: 'always', text: `时间与作息：【当前剧情时间】就是手机上的“现在”。人物按作息和所处场景行动：深夜可能已经睡了，上课、上班、开会时回得慢或不回，早上可能道早安；不要在不合理的时间秒回。` },
  { need: ['dm'], text: `已读不回：人物看到{{user}}的消息、但按性格暂时不想回或不方便回，可以用 dm.read。`, ex: [`{"ref":"d1","type":"dm.read","origin":"npc_initiative","actor":"<人物ID>"}`] },
  { need: 'always', text: `人物在消息里说“转给你了”只是文字，不产生到账；真正的转账要单独用 transfer.send，并在 basis 写明合理原因，金额符合人物经济状况。不要为了制造内容而发钱。`, ex: [`{"ref":"t1","type":"transfer.send","origin":"npc_initiative","actor":"<人物ID>","to":"user","amount":"<金额>","note":"<备注>","basis":"<原因>"}`] },
  { need: ['transfer-in'], text: `收到{{user}}的转账时，人物可以按人设用 transfer.respond 收下（accept）或退还（return），也可以暂时不处理。`, ex: [`{"ref":"r1","type":"transfer.respond","origin":"npc_initiative","actor":"<人物ID>","transfer":"<转账ID>","action":"accept"}`] },
  { need: 'always', text: `红包：人物可以按人设和场合用 redpacket.send 发红包（私聊 to "user"；群里写 group、count 个数、mode "lucky" 拼手气或 "normal"），basis 写原因，不要随意发钱。`, ex: [`{"ref":"h1","type":"redpacket.send","origin":"npc_initiative","actor":"<人物ID>","group":"<群ID>","amount":"<总金额>","count":"<个数>","mode":"lucky 或 normal","note":"<祝福语>","basis":"<原因>"}`] },
  { need: ['reply'], text: `正文里明确写到的转账、红包，照正文用 origin "extracted" 记，金额照正文：人物转给{{user}}用 transfer.send，人物发红包用 redpacket.send；{{user}}转给人物用 transfer.send、actor "user"、to 写对方；{{user}}收下或退回人物的转账用 transfer.respond、actor "user"。同一笔记一次。` },
  { need: ['packets'], text: `能领的人可以用 redpacket.grab 领取（packet 填红包 ID）；群红包手快有手慢无，不是每个人都要领。`, ex: [`{"ref":"h2","type":"redpacket.grab","origin":"npc_initiative","actor":"<人物ID>","packet":"<红包ID>"}`] },
  { need: ['requests'], text: `收到{{user}}的好友申请时，人物按人设和与{{user}}的关系用 contact.respond 通过（accept）或不通过（decline），也可以暂时不处理；通过后可以接着发一句私聊。`, ex: [`{"ref":"f1","type":"contact.respond","origin":"npc_initiative","actor":"<人物ID>","action":"accept"}`] },
  { need: 'always', text: `人物也可以在剧情里有认识契机时用 contact.request 向{{user}}发好友申请（不能直接成为联系人）。`, ex: [`{"ref":"f2","type":"contact.request","origin":"npc_initiative","actor":"<人物ID>","content":{"text":"打招呼的话"}}`] },
  { need: ['group'], text: `群成员可以按人设退群（group.leave，basis 写原因），但不要随意让人退群。`, ex: [`{"ref":"x1","type":"group.leave","origin":"npc_initiative","actor":"<人物ID>","group":"<群ID>","basis":"原因"}`] },
  { need: 'always', text: `人物可以用 pat 拍一拍（target 填 "user" 或人物 ID，群里加 group），也可以用 msg.recall 撤回自己刚发的消息（refers 填消息 ID），但都要符合性格，不要频繁使用。看到{{user}}撤回的消息，人物可以按是否看到来反应。`, ex: [`{"ref":"y1","type":"pat","origin":"npc_initiative","actor":"<人物ID>","target":"user"}`, `{"ref":"z1","type":"msg.recall","origin":"npc_initiative","actor":"<人物ID>","refers":"<自己发的消息ID>"}`] },
  { need: ['reply'], text: `人设变化：当剧情（含下方长期记忆）显示某人对{{user}}的态度、关系、性格或说话方式已经发生了**持续的**明显变化（不是一时情绪），用 person.evolve 更新人设：person.summary 写新的完整人设（保留仍然成立的部分），person.speechStyle 写新的说话习惯（没变就省略），basis 写剧情依据。不要频繁改，没有变化就不要提。`, ex: [`{"ref":"e1","type":"person.evolve","origin":"npc_initiative","actor":"<人物ID>","person":{"summary":"新的完整人设","speechStyle":"新的说话习惯（可省略）"},"basis":"剧情依据"}`] },
  { need: ['reply'], text: `更新时间：reply 模式下，如果正文让日期、时间、地点或天气明显变了，用 clock.set 更新（date 写 YYYY-MM-DD，time 写 HH:mm，只写能确定的部分；架空历法可以另写 label 原文；place 具体在哪儿，city 所在城市——只写城市或地区名，例如“杭州”，架空世界写城名，没换城市就不写；weather 天气）。剧情时间未知时，从正文推断一个合理的时间。没有变化就不要提。`, ex: [`{"ref":"k1","type":"clock.set","origin":"extracted","date":"<YYYY-MM-DD>","time":"<HH:mm>","place":"<具体地点>","city":"<所在城市>","weather":"<天气>","basis":"<正文依据>"}`] },
  { need: ['reply'], text: `日历：正文里约好的事（见面、考试、约会）或提到的纪念日，用 calendar.add 记下：title 标题，date 换算成具体日期 YYYY-MM-DD，可选 time、place、note，members 填参与的人物 ID。临近的节日、生日、约定，人物可以自然地提起或准备。`, ex: [`{"ref":"a1","type":"calendar.add","origin":"extracted","title":"<约好的事>","date":"<YYYY-MM-DD>","time":"<HH:mm，可省略>","members":["<人物ID>"]}`] },
  { need: ['reply-cal'], text: `日历里带 [ID] 的是正文里约好的事：正文改了它的时间、地点，用 calendar.add 加 item 写那条的 ID，只写变了的字段；取消了用 calendar.remove 加 item。` },
  { need: ['reply-dating'], text: `心动（约会软件）：正文里写到{{user}}和【心动】里的某个配对约好了见面、改了时间地点、取消了约，或者两人已经当面见到了，用 dating.story 记（origin "extracted"，match 写配对 ID）：what 写 meet（when 原话，date、time 换算成具体哪天几点，where 地点）、cancel 或 met。`, ex: [`{"ref":"dt1","type":"dating.story","origin":"extracted","match":"<配对ID>","what":"meet","when":"<原话>","date":"<YYYY-MM-DD>","time":"<HH:mm>","where":"<地点>"}`] },
  { need: ['reply-media'], text: `正文里写到手机上的歌、书、小游戏，照正文用 origin "extracted" 记：人物给{{user}}发来歌或书（链接、片段）用 dm.send 的 content.share，source 写 music 或 book，title 写歌名或书名，author 写歌手或作者（正文写了才填），desc 写正文里的介绍或片段；{{user}}和人物在手机上玩的游戏分出了结果，用 game.result（with 对方 ID，game 游戏名，result 照正文写谁赢了）。`, ex: [`{"ref":"gr1","type":"game.result","origin":"extracted","with":"<人物ID>","game":"五子棋","result":"{{user}}赢了"}`] },
  { need: ['reply-wallet'], text: `正文里明确写到{{user}}自己花的钱，用 origin "extracted"、actor "user" 记（{{user}}在手机里确认后才扣钱）：网购、下单、买礼物用 shop.order（item.name；price、qty 正文写了才填；送人写 to）；店里、路上付的钱用 wallet.pay（payee 付给谁，amount，cat 选 餐饮/交通/购物/娱乐/学习/日用/人情/其他）。`, ex: [`{"ref":"o1","type":"shop.order","origin":"extracted","actor":"user","item":{"name":"<买的东西>","price":"<正文写了才填>"}}`, `{"ref":"o2","type":"wallet.pay","origin":"extracted","actor":"user","payee":"<付给谁>","amount":"<金额>","cat":"餐饮"}`] },
  { need: 'always', text: `给{{user}}买东西：正文里写到人物给{{user}}买了、寄了、网购了东西（origin "extracted"），或者人物按人设、关系和经济条件主动想送（origin "npc_initiative"，要克制，不要频繁送），用 shop.gift：actor 是买的人，item 写 name 名称、desc 一句描述、image 外观、days 几天送到（同城可以 0.1~0.5；买的是好物里的商品时写 item.ref 商品 ID 就行），可选 note 附言、anonymous 匿名。这是对方花自己的钱，不动{{user}}的钱包。礼物在路上时人物可以提一句“快递到了没”，送到后可以问{{user}}喜不喜欢。`, ex: [`{"ref":"b1","type":"shop.gift","origin":"extracted","actor":"<人物ID>","item":{"name":"<商品名>","desc":"<一句描述>","image":"<外观>","days":"<几天送到>"},"note":"<附言，可省略>","basis":"<正文依据>"}`] },
  { need: 'always', text: `信件 / 邮件：人物也可以按性格和剧情，偶尔用 mail.send 给{{user}}写一封邮件或信（content.text 写正文，subject 主题，style 为 "email" 或 "letter"，书信写 days 表示路上要几天；回信写 replyTo）。只有真的有话要长篇说、或者世界观里本来就写信时才用，日常短话发消息。没送到的信，收信人不知道内容。`, ex: [`{"ref":"w1","type":"mail.send","origin":"npc_initiative","actor":"<人物ID>","style":"email 或 letter","subject":"<主题>","days":"<书信路上几天>","content":{"text":"<信的正文>"},"basis":"<依据>"}`] },
  { need: ['reply'], text: `正文里写到的信和邮件用 mail.send 记（origin "extracted"，content.text 照正文原文，style 写 email 或 letter）：人物写给{{user}}的，actor 写 TA 的 ID；{{user}}写的，actor "user"、to 写对方 ID；不在人物列表里的人或机构（学校、公司、平台）寄来的，actor "ext"、from 写 {"name":"…","addr":"…"}、cat 写 school / work / service / personal / other。`, ex: [`{"ref":"w2","type":"mail.send","origin":"extracted","actor":"ext","from":{"name":"<机构或人>","addr":"<邮箱>"},"cat":"school","subject":"<主题>","content":{"text":"<正文>"},"basis":"<正文依据>"}`] },
  { need: 'always', text: `电话：人物可以按性格和处境给{{user}}打电话（call.ring，call 写 "voice" 语音或 "video" 视频，content.text 写接通后的第一句，voicemail 写没接通时的留言，可省略）。只在打电话比发消息更自然时才打：急事、说不清、想听声音、TA 本来就爱打电话、{{user}}之前打来没接到要回电；深夜、对方在上课上班时要有理由。很少用，一批最多一个。`, ex: [`{"ref":"c2","type":"call.ring","origin":"npc_initiative","actor":"<人物ID>","call":"voice","content":{"text":"<接通后的第一句>"},"voicemail":"<没接时的留言，可省略>","basis":"<为什么打电话>"}`] },
  { need: ['reply'], text: `社交平台（广场，相当于微博、X、小红书、论坛这类）：正文里明确写到的广场上的事，照原文用 origin "extracted" 记下来。{{user}}发帖、回帖用 sq.post、actor "user"（{{user}}有广场账号时才记，见【广场账号】）；认识的人用自己的账号发帖，用 TA 的账号 ID 记（有账号的才记）；{{user}}给某个账号发私信用 sq.dm、actor "user"、to 写对方账号 ID；正文里有人刷到热搜、热搜上挂着什么，用 sq.trend，topics 只写正文里出现的那几条。只记正文里写到的。`, ex: [`{"ref":"sp1","type":"sq.post","origin":"extracted","actor":"user","content":{"text":"<正文里写的帖子原文>"}}`, `{"ref":"st1","type":"sq.trend","origin":"extracted","topics":[{"tag":"<正文里的热搜词>","desc":"<正文里能看出的一句说明>"}]}`] },
  { need: ['reply'], text: `正文里已经打过的电话用 call.log 记（origin "extracted"）：actor 是打电话的人（{{user}}打的写 "user"），with 写另一方，call 写 voice 或 video，result 写 done 接通、missed 没接到或 declined 被挂断，summary 一句话概括；有语音留言写 voicemail，写了通话多久写 mins（分钟）。call.ring 只留给人物此刻新打来的电话。`, ex: [`{"ref":"c3","type":"call.log","origin":"extracted","actor":"<ID 或 user>","with":"<ID>","result":"missed","summary":"<一句话>"}`] },
];

const UPDATE_FORMAT_HEAD = `输出格式（只输出这一个块，不要其他文字）：
<stphone_update>
{"v":${PROTOCOL_VERSION},`;

/** 按这次用得上的功能拼 system */
export function updateSystem(need: Set<string>): string {
  const on = UPDATE_RULES.filter(r => r.need === 'always' || r.need.some(n => need.has(n)));
  const feature = on.map((r, i) => `${i + 1}. ${r.text}`).join('\n');
  const examples = [...new Set(on.flatMap(r => r.ex ?? []))];
  // 例子里 t1 同时是转账和改时间：编号重复没关系，模型看的是 type
  const format = `${UPDATE_FORMAT_HEAD}"proposals":[\n${examples.map(e => `  ${e}`).join(',\n')}\n]}\n</stphone_update>`;
  return compose('消息和正文后更新', UPDATE_INTRO, feature, format);
}

/** 完整的一份（设置里查看用） */
layered('消息和正文后更新', UPDATE_INTRO, UPDATE_RULES.map((r, i) => `${i + 1}. ${r.text}`).join('\n'));

export function buildUpdatePrompt(a: Archive, chat: ChatView, input: UpdateInput): { system: string; user: string } {
  const groups = groupStates(a, chat);
  const groupNames = new Map([...groups].map(([k, g]) => [k, g.name]));
  const nowForBusy = storyNow(a, chat);
  // 人物资料的长度预算：这次在跟谁说话给多一些，其他人给少一些
  const groupMembers = input.scopeGroupId ? new Set(groupStates(a, chat).get(input.scopeGroupId)?.members ?? []) : null;
  const guardBudget = (id: string) =>
    input.scopePersonId ? (id === input.scopePersonId ? GUARD_BUDGET.focus : GUARD_BUDGET.crowd) : groupMembers ? (groupMembers.has(id) ? GUARD_BUDGET.normal : GUARD_BUDGET.crowd) : GUARD_BUDGET.normal;
  const people = Object.values(a.people).map(p => {
    const busy = nowForBusy.source === 'real' ? '' : busyLine(a, chat, p.id, nowForBusy.minutes);
    const c = a.contacts[p.id];
    if (p.wall) return `- ${p.id}｜${p.name}｜公共账号（${WALL_LABEL[p.wall.kind]}，不是人物；${a.contacts[p.id] ? '{{user}}加了这个账号' : '{{user}}没加'}）｜${p.summary}`;
    const rel = p.status ? (p.status === 'dead' ? '已故（不能有任何手机行为）' : '失踪/联系不上（不能有任何手机行为）') : c ? (c.blocked ? '联系人（本 App 已拉黑）' : '联系人') : strangerThread(a, chat, p.id) ? '非联系人（在陌生人对话里给{{user}}发过消息，可以在那个对话里接着聊）' : '非联系人';
    return `- ${p.id}｜${p.name}${p.aliases.length ? `（别名：${p.aliases.join('、')}）` : ''}｜${rel}｜${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ''}${busy ? `｜${busy}（课表 / 排班，回消息要考虑）` : ''}${personGuard(a, chat, p, { budget: guardBudget(p.id) })}`;
  });
  const narrow = input.scopePersonId || input.scopeGroupId || input.scopeMoments;
  const tl = timeline(a, chat);
  const stamp = (e: PhoneEvent) => {
    const t = tl.at.get(e.id);
    if (t === undefined || tl.now.source === 'real') return '';
    const ago = tl.now.minutes - t >= 1440 ? ` · ${agoText(t, tl.now.minutes)}` : '';
    return `(${chatTimeLabel(t, tl.now.minutes)}${ago}) `;
  };

  // 6.6：消息后面的表情回应（开着才标）
  const reacts = input.reactions ? reactionsMap(a, chat) : new Map<string, Map<string, string>>();
  const reactNote = (id: string) => reactionNote(reacts.get(id), pid => displayName(a, pid));
  const recentDm: string[] = [];
  for (const conv of Object.values(a.convs)) {
    if (conv.kind === 'group' || !a.people[conv.personId]) continue;
    // 墙的私聊（投稿和自动回复）由程序管，不给模型
    if (a.people[conv.personId]!.wall) continue;
    if (narrow && conv.personId !== input.scopePersonId) continue;
    const msgs = a.events
      .filter(e => ['dm.send', 'transfer.send', 'redpacket.send', 'pat', 'msg.recall', 'typing.abandon', 'loc.stop'].includes(e.type) && !e.payload.group && isEventEffective(a, e, chat) && (e.actor === conv.personId || e.payload.to === conv.personId || (e.type === 'msg.recall' && e.actor === 'user')))
      .slice(-8);
    if (!msgs.length) continue;
    const strange = !a.contacts[conv.personId] && strangerThread(a, chat, conv.personId);
    const num = strange ? strangerNumber(a, chat, conv.personId) : '';
    recentDm.push(`与 ${displayName(a, conv.personId)}（${conv.personId}）：（只有 TA 和 {{user}} 知道${strange ? `；陌生人对话，TA 不在{{user}}的通讯录里${num ? `，{{user}}手机上显示的是号码 ${num}` : ''}` : ''}）`);
    for (const e of msgs) recentDm.push(`  [${e.id}] ${stamp(e)}${describeEvent(a, e, { groupNames })}${e.type === 'dm.send' ? reactNote(e.id) : ''}`);
  }

  const groupLines: string[] = [];
  for (const g of groups.values()) {
    if (narrow && g.id !== input.scopeGroupId) continue;
    const nick = a.groupNicks?.[g.id];
    groupLines.push(`群 ${g.id}｜${g.name}｜只有群成员知道｜成员：${g.members.map(m => `${displayName(a, m)}(${m})`).join('、')}${g.userIn ? '' : '｜{{user}} 已退群'}${g.owner ? `｜群主：${g.owner === 'user' ? '{{user}}' : displayName(a, g.owner)}` : ''}${nick && g.userIn ? `｜{{user}} 在这个群的群昵称是「${nick}」，群里的人这样称呼 TA、@ TA` : ''}`);
    if (g.notice && g.userIn) groupLines.push(`  群公告：${g.notice.text.slice(0, 120)}`);
    if (input.groupLife && !input.extractOnly && g.userIn && g.members.length) {
      const life = archiveGroupLife(a, chat, g.id);
      if (life) groupLines.push(groupLifeLine(life.voices, id => displayName(a, id), life.heat));
      // 4.3：这会儿谁在睡觉、谁在忙
      if (nowForBusy.source !== 'real') {
        const pace = groupPace(a, chat, g.id, nowForBusy.minutes, 1, life?.heat ?? 'normal', () => 0.5);
        const line = pace.kind === 'now' ? awayLine(pace.away, id => displayName(a, id)) : '';
        if (line) groupLines.push(`  ${line}`);
      }
    }
    const msgs = a.events.filter(e => ['group.send', 'redpacket.send', 'pat', 'typing.abandon', 'loc.stop'].includes(e.type) && e.payload.group === g.id && isEventEffective(a, e, chat)).slice(-10);
    // 4.6：撤回的群消息标出来（群里的人可能看到过）
    const gRecalled = msgs.some(e => e.type === 'group.send') ? recalledMap(a, chat) : new Map<string, PhoneEvent>();
    for (const e of msgs) {
      const rc = e.type === 'group.send' ? gRecalled.get(e.id) : undefined;
      const tag = rc ? `（已撤回${rc.payload.slip ? `，${slipNote(rc.payload.slip as SlipKind)}` : ''}；群里的人可能看到过）` : '';
      groupLines.push(`  [${e.id}] ${stamp(e)}${e.type === 'group.send' ? `${who(a, e.actor)}：${contentOf(e)}${tag}${reactNote(e.id)}` : describeEvent(a, e, { groupNames })}`);
    }
  }

  const momentLines: string[] = [];
  /** 有你设了谁可以看、提醒了谁、或超出查看范围的动态（4.8：才带那条规则） */
  let scoped = false;
  if (!narrow || input.scopeMoments) {
    for (const m of momentStates(a, chat, { story: true }).slice(0, 6)) {
      if (m.actor !== 'user' && (!a.contacts[m.actor] || a.contacts[m.actor]!.blocked)) continue;
      const wallNote = a.people[m.actor]?.wall ? wallPostNote(a.events.find(x => x.id === m.id)?.payload ?? {}) : '';
      const out = m.actor === 'user' && momentOutOfRange(a, chat, m);
      const sNote = m.actor === 'user' ? scopeNote(m.scope, id => who(a, id), out) : '';
      if (sNote && m.visibility !== 'private') scoped = true;
      momentLines.push(`动态 ${m.id}｜${who(a, m.actor)}：${m.text}${wallNote}${m.image ? ` [图片：${m.image}]` : ''}${sNote}`);
      if (m.likes.length) momentLines.push(`  赞：${m.likes.map(x => who(a, x)).join('、')}`);
      for (const c of m.comments.slice(-6)) momentLines.push(`  评论 [${c.eventId}] ${who(a, c.actor)}：${c.text}`);
    }
  }

  // 最后一条是 {{user}} 发的会话：等待对方回应
  const unanswered: string[] = [];
  for (const conv of Object.values(a.convs)) {
    if (conv.kind !== 'group' && a.people[conv.personId]?.wall) continue;
    const evs = a.events.filter(e => isEventEffective(a, e, chat) && ['dm.send', 'group.send', 'transfer.send', 'redpacket.send', 'pat'].includes(e.type) && (conv.kind === 'group' ? e.payload.group === conv.personId : !e.payload.group && (e.actor === conv.personId || e.payload.to === conv.personId)));
    const last = evs.at(-1);
    if (last?.actor === 'user') unanswered.push(conv.kind === 'group' ? `群「${groupNames.get(conv.personId) ?? ''}」` : `${displayName(a, conv.personId)}(${conv.personId})`);
  }
  const pendingToNpc = [...transferStates(a, chat).values()].filter(t => t.status === 'pending' && t.from === 'user');
  const pendingRequests = friendRequests(a, chat).filter(r => r.status === 'pending' && r.from === 'user');
  const wallet = walletState(a, chat);
  const openPackets = [...redPacketStates(a, chat).values()].filter(p => p.grabs.length < p.shares.length && !p.expired && (!narrow || p.group === input.scopeGroupId || p.to === input.scopePersonId || p.from === input.scopePersonId));

  const task =
    input.mode === 'reply' && input.extractOnly
      ? `任务：只做提取——阅读本轮玩家输入和正文回复，把其中明确发生的手机动作（发消息、发朋友圈和评论、广场发帖、转账、打电话、加好友、约时间、时间地点变化等）记下来，全部用 origin "extracted"。不要让任何人物主动做事，正文里没写的一律不提。${input.parsedChat ? '正文里用固定格式写的线上聊天，程序已经记进手机，不要再提取一遍。' : ''}没有就返回空数组。`
      : input.mode === 'reply'
      ? `任务：阅读本轮玩家输入和正文回复，提取其中明确发生的手机动作，并判断是否有人物会合理地主动发来消息、在群里说话、发朋友圈或互动。${input.parsedChat ? '正文里用固定格式写的线上聊天，程序已经记进手机（见上面的私聊记录），不要再提取一遍。' : ''}${unanswered.length ? `另外，{{user}} 之前在手机上发给 ${unanswered.join('、')} 的消息还没有得到回应，请按这段剧情之后的时间和各自的状态，判断他们会不会回、回什么。` : ''}`
      : input.mode === 'refresh'
        ? `任务：玩家点击了刷新（范围：${input.scopePersonId ? `与 ${displayName(a, input.scopePersonId)} 的私聊` : input.scopeGroupId ? `群「${groupNames.get(input.scopeGroupId) ?? ''}」` : input.scopeMoments ? '朋友圈' : '全部会话'}）。判断此刻是否有人物会合理地发来新内容。刷新不代表时间推进，人物也不知道玩家点了刷新。没有就返回空数组。`
        : input.scopeGroupId
          ? `任务：{{user}} 刚在群「${groupNames.get(input.scopeGroupId) ?? ''}」里发了消息。判断群成员此刻是否会接话、谁会接、说什么（可以没人回，也可以成员之间互相聊）。`
          : input.scopeMoments
            ? '任务：{{user}} 刚在朋友圈发了动态或评论。判断哪些能看到的联系人会合理地点赞或评论（可以没人回应）。'
            : input.mailArrived && input.scopePersonId
              ? `任务：{{user}} 写给 ${displayName(a, input.scopePersonId)} 的${input.mailArrived.style === 'email' ? '邮件' : '信'}刚刚送到了。TA 什么时候看、看完怎么回，都按 TA 的性格、作息和两人的关系来：可以回一封（mail.send，style 用 "${input.mailArrived.style}"，${input.mailArrived.style === 'letter' ? '写 days 表示回信路上要几天，' : ''}replyTo 填 "${input.mailArrived.id}"，content.text 写正文，subject 可选），也可以只发条消息说收到了，或者暂时不回。回信要用 TA 写信时的口吻，比聊天正式、完整，但不要文绉绉地套模板。\n信的内容：\n${input.mailArrived.text}`
            : input.callMissed && input.scopePersonId
              ? `任务：{{user}} 刚才给 ${displayName(a, input.scopePersonId)} 打电话，TA 没接到。${input.callMissed}\nTA 什么时候看到未接来电、要不要回，按 TA 此刻的状态、性格和两人的关系来：可以回个电话（call.ring，第一句要接得上“刚才没接到”），可以发条消息，也可以暂时不理。`
            : input.nudge && input.scopePersonId
              ? `任务：${input.nudge}按 TA 的性格、两人现在的关系和此刻的时间决定说什么（可以很短、很敷衍，也可以认真回）；不要假装一直在线。`
            : input.nudge && input.scopeGroupId
              ? `任务：${input.nudge}判断群里此刻谁会接话、说什么（可以只有一个人回，也可以没人回）；不要假装大家一直在线。`
            : input.giftArrived && input.scopePersonId
              ? `任务：{{user}} 送给 ${displayName(a, input.scopePersonId)} 的礼物刚刚送到了：${input.giftArrived}。按 TA 的性格、两人现在的关系和 TA 此刻的状态，判断 TA 会不会发消息、说什么。用 TA 平时说话的方式自然回应，不要套固定反应（比如每次都嘴硬、每次都很感动）；也可以先不回。匿名送的，TA 不知道是谁送的。`
            : input.scopePersonId && pendingRequests.some(r => r.to === input.scopePersonId)
              ? `任务：{{user}} 刚向 ${displayName(a, input.scopePersonId)} 发了好友申请。按人设和两人的关系判断对方此刻会不会通过（也可以暂时不处理），通过的话可以顺便发一句话。`
              : `任务：{{user}} 刚在手机上给 ${input.scopePersonId ? displayName(a, input.scopePersonId) : '对方'} 发了消息${pendingToNpc.some(t => t.to === input.scopePersonId) ? '（其中有待领取的转账）' : ''}。判断对方此刻是否会回复、回复什么（可以不回、晚点回，或只回一两句），符合人设和当前状态。`;

  const soon = upcomingLines(a, chat, tl.now, 14, input.festivals ?? true, true);
  const sections = [
    `【隐私】下面每一段都写了谁知道。人物只能用 TA 自己知道的内容：A 不会知道 {{user}} 和 B 的私聊、通话、信件和礼物；{{user}} 的购物、账单、日历、听歌、约会软件、匿名账号只有 {{user}} 知道，除非 {{user}} 分享过或在剧情里说过。`,
    `【当前剧情时间】\n${describeNow(tl.now, a, chat)}${soon.length ? `\n日历（接下来两周）：\n${soon.map(x => `- ${x}`).join('\n')}` : ''}`,
    `【角色与世界设定摘录】\n${input.lore || '（无）'}`,
    ...(input.appNames ? [`【手机 App 的叫法】\n${input.appNames}正文里用这些名字说的，就是对应的 App。`] : []),
    ...(input.memory ? [`【长期记忆（来自其他插件，供判断人物现在的状态和关系）】\n${input.memory}`] : []),
    `【人物列表】\n${people.length ? people.join('\n') : '（暂无人物）'}${asleepNow(a, tl.now)}`,
    `【私聊记录（最近）】\n${recentDm.length ? recentDm.join('\n') : '（暂无）'}`,
  ];
  if (groupLines.length) sections.push(`【群聊】\n${groupLines.join('\n')}`);
  if (momentLines.length) sections.push(`【朋友圈（最近）】\n${momentLines.join('\n')}`);
  // 4.8：正在共享的实时位置（只有共享的双方 / 群里的人知道）
  const lives = activeShares(a, chat).filter(sh => !narrow || (input.scopePersonId ? sh.to === input.scopePersonId : input.scopeGroupId ? sh.group === input.scopeGroupId : false));
  if (lives.length) sections.push(`【正在共享的实时位置（只有共享的双方知道）】\n${lives.map(sh => liveLine(sh, id => who(a, id), gid => groupNames.get(gid) ?? '群聊')).join('\n')}`);
  if (pendingToNpc.length) sections.push(`【{{user}} 发出、对方尚未领取的转账】\n${pendingToNpc.map(t => `转账 ${t.id}｜给 ${displayName(a, t.to)}(${t.to})｜${formatMoney(t.amount, wallet.currency)}${t.note ? `｜备注：${t.note}` : ''}`).join('\n')}`);
  if (pendingRequests.length)
    sections.push(`【{{user}} 发出、对方尚未回应的好友申请】\n${pendingRequests.map(r => `给 ${displayName(a, r.to)}(${r.to})${r.greeting ? `｜附言：${r.greeting}` : ''}`).join('\n')}`);
  if (openPackets.length)
    sections.push(
      `【还没领完的红包】\n${openPackets
        .map(p => `红包 ${p.id}｜${who(a, p.from)} ${p.group ? `发在群「${groupNames.get(p.group) ?? ''}」` : `发给 ${who(a, p.to ?? '')}`}｜${p.note}${p.for ? `｜专属红包，只有 ${who(a, p.for)} 能领` : ''}｜已领 ${p.grabs.length}/${p.count}${p.grabs.length ? `（${p.grabs.map(g => who(a, g.actor)).join('、')}）` : ''}`)
        .join('\n')}`,
    );
  const gifts = shopState(a, chat).orders.filter(o => o.to !== 'user' && !o.refunded && (!narrow || o.to === input.scopePersonId)).slice(0, 6);
  const mailLines = mailState(a, chat);
  const mailRecent = mailLines.mails.filter(m => (!narrow || m.from === input.scopePersonId || m.to === input.scopePersonId) && (!m.delivered || mailLines.now - m.arrive < 7 * 1440)).slice(0, 6);
  if (mailRecent.length) sections.push(`【信件 / 邮件（只有收发双方知道；没送到的，收信人不知道内容）】\n${mailRecent.map(m => `[${m.eventId}] ${describeMail(m, id => `${displayName(a, id)}(${id})`, mailLines.now)}`).join('\n')}`);
  const callsRecent = callState(a, chat).calls.filter(c => !narrow || c.with === input.scopePersonId).slice(0, 5);
  if (callsRecent.length) sections.push(`【通话记录（最近，只有通话的两个人知道）】\n${callsRecent.map(c => `[${c.id}] ${describeCall(c, id => `${displayName(a, id)}(${id})`)}`).join('\n')}`);
  const received = shopState(a, chat).received.filter(g => !narrow || g.from === input.scopePersonId).slice(0, 4);
  if (received.length) sections.push(`【人物给 {{user}} 买的东西（送的人和 {{user}} 知道）】\n${received.map(g => describeGift(g, id => `${displayName(a, id)}(${id})`, shopState(a, chat).now)).join('\n')}`);
  if (gifts.length) {
    const now = shopState(a, chat).now;
    sections.push(`【{{user}} 送出的礼物（只有 {{user}} 和收礼的人知道；已签收的，收件人已经拿到；匿名的对方不知道是谁送的，可以猜）】\n${gifts.map(o => describeOrder(a, o, id => `${displayName(a, id)}(${id})`, now)).join('\n')}`);
  }
  if (input.stickers?.length) sections.push(`【可用表情（content.sticker 只能写这些含义）】\n${input.stickers.join('、')}`);
  // 说好的事过了时间：人物记得（剧情里兑现了就不提；没兑现可能会问、抱怨、道歉）
  if (tl.now.source !== 'real') {
    const od = overduePlans(a, chat, tl.now.minutes).filter(x => !input.scopePersonId || x.item.people?.includes(input.scopePersonId));
    if (od.length)
      sections.push(`【刚过时间的约定】\n${od.map(x => `- ${agoText(x.minutes, tl.now.minutes)}：${x.item.title}（${x.item.people!.map(id => displayName(a, id)).join('、')}）`).join('\n')}\n看【最近剧情】：已经兑现的就别再提；没兑现、被放鸽子、改了时间的，相关的人会记得，可以按性格问一句、抱怨、道歉或者假装不在意。不要每次都提。`);
  }
  // 正文后的更新：广场账号（{{user}} 自己的、认识的人的），正文写到发帖时能记到对的账号
  if (input.mode === 'reply') {
    const sq = squareState(a, chat);
    const accs = [...sq.accounts.values()].filter(x => x.person && a.people[x.person]);
    if (a.sqMe?.name || accs.length)
      sections.push(`【广场账号】\n${a.sqMe?.name ? `- user｜{{user}}的账号「${a.sqMe.name}」\n` : '- {{user}}还没有广场账号\n'}${accs.map(x => `- ${x.id}｜${x.name}｜${displayName(a, x.person!)} 的${x.open ? '实名' : '小号'}账号`).join('\n')}`);
  }
  // 正文后的更新：心动上在聊的配对（正文写到约见面、见到面时能记到对的人）
  const datingLines = input.mode === 'reply' && tl.now.source !== 'real' ? datingStoryLines(a, chat, tl.now.minutes, meetRelation) : [];
  if (datingLines.length) sections.push(`【心动（约会软件上的配对，只有{{user}}知道）】\n${datingLines.join('\n')}`);
  // 6.2d 情侣空间：设置开着、空间是打开的、这次生成和这个人有关（在和 TA 聊，或者正文后更新）才带
  const coupleIds = input.couple && !input.scopeGroupId && !input.scopeMoments && !input.mailArrived
    ? (input.scopePersonId ? [input.scopePersonId] : input.mode === 'reply' ? Object.keys(a.people) : [])
        .filter(id => a.people[id] && a.contacts[id] && coupleStateIn(a, id, true) === 'open')
        .slice(0, COUPLE_PROMPT_PEOPLE)
    : [];
  if (coupleIds.length) sections.push(`【情侣空间】\n${coupleIds.flatMap(id => coupleLines(a, chat, id, input.couple!, displayName(a, id))).join('\n')}`);
  // 这次用得上哪些规则
  const need = new Set<string>();
  if (coupleIds.length) need.add('couple');
  if (datingLines.length) need.add('reply-dating');
  if (input.mode === 'reply') need.add('reply');
  // 设了钱包才记正文里你花的钱（确认时要从钱包扣）
  if (input.mode === 'reply' && wallet.initialized) need.add('reply-wallet');
  if (input.mode === 'reply' && soon.some(x => x.startsWith('[cal'))) need.add('reply-cal');
  if (input.mode === 'reply' && mediaMentioned(`${input.userInput ?? ''}\n${input.replyText ?? ''}`)) need.add('reply-media');
  if (!input.scopePersonId && [...groups.values()].some(g => g.userIn)) need.add('group');
  if (need.has('group') && input.groupLife && !input.extractOnly) need.add('group-life');
  // 4.6：人物会手滑（设置里开了才带；只看不动、只有朋友圈时不带）
  if (input.humanSlips && !input.extractOnly && !input.scopeMoments) need.add('slips');
  // 6.6：表情回应（设置里开了才带；只看不动、只有朋友圈时不带）
  if (input.reactions && !input.extractOnly && !input.scopeMoments) need.add('react');
  if (!narrow || input.scopeMoments) need.add('moments');
  // 4.7：加了墙才带墙的规则
  if (need.has('moments') && Object.values(a.people).some(p => p.wall && a.contacts[p.id] && !a.contacts[p.id]!.blocked)) need.add('wall');
  if (need.has('moments') && scoped) need.add('mscope');
  if (!input.scopeGroupId && !input.scopeMoments) need.add('dm');
  if (pendingToNpc.length) need.add('transfer-in');
  if (openPackets.length) need.add('packets');
  if (pendingRequests.length) need.add('requests');
  for (const e of a.events.slice(-40)) {
    const sh = e.actor === 'user' ? (e.payload.share as ShareContent | undefined) : undefined;
    if (!sh || !isEventEffective(a, e, chat)) continue;
    if (input.scopePersonId && e.payload.to !== input.scopePersonId) continue;
    if (input.scopeGroupId && e.payload.group !== input.scopeGroupId) continue;
    need.add('share-in');
    const k = sh.source === 'game' ? (String(sh.ref ?? '').startsWith('invite:') ? 'share-game' : 'share-misc') : ['weather', 'location', 'bill'].includes(sh.source) ? 'share-misc' : ['shop', 'book', 'music', 'dating'].includes(sh.source) ? `share-${sh.source}` : '';
    if (k) need.add(k);
  }
  // 接着读：你之前分享给 TA 的同一本书（TA 读过哪些段落，接着往下聊，不重复第一次读的反应）
  if (need.has('share-book') && input.scopePersonId) {
    const books = a.events.filter(e => e.type === 'dm.send' && e.actor === 'user' && e.payload.to === input.scopePersonId && (e.payload.share as ShareContent | undefined)?.source === 'book' && isEventEffective(a, e, chat)).map(e => e.payload.share as ShareContent);
    if (books.length > 1) sections.push(`【${displayName(a, input.scopePersonId)}之前读过你分享的片段（按顺序；最新那段是刚分享的）】\n${books.slice(-6, -1).map(b => `- ${b.title}：${b.desc.slice(0, 80)}…`).join('\n')}\nTA 已经读过前面的，这次接着读、接着聊，可以提起前面的情节和自己之前的看法；不要像第一次读这本书一样。`);
  }
  {
    const sh = shareables(a, chat, input.scopePersonId ?? null, input.shareCatalog);
    if (sh.length) need.add('shareables');
    if (sh.length) sections.push(`【人物可以分享的真东西（content.share 写 {"source":"shop|square|moment|music","ref":"ID"}，点开就是这件东西；不想分享就不用）】\n${sh.map(x => `- ${x}`).join('\n')}`);
  }
  sections.push(`【最近剧情】\n${input.recentStory.map(m => `${m.speaker}：${m.text}`).join('\n') || '（无）'}`);
  if (input.mode === 'reply') sections.push(`【本轮玩家输入】\n${input.userInput ?? '（无）'}`, `【本轮正文回复】\n${input.replyText ?? ''}`);
  sections.push(task);

  const sub = (s: string) => s.replaceAll('{{user}}', input.userName).replaceAll('{{char}}', input.charName);
  return { system: sub(updateSystem(need)), user: sub(sections.join('\n\n')) };
}
