/**
 * 小手机正式存档的数据结构。
 * 存档保存在聊天元数据 chat_metadata.stphone 中，是该聊天唯一的正式剧情状态来源。
 */

export const ARCHIVE_VERSION = 1;
export const PROTOCOL_VERSION = 1;

/** 楼层锚点：插件给每条酒馆消息盖的稳定 ID（message.extra.stphone_mid）+ 回复序号。 */
export interface Anchor {
  mid: string;
  /** 省略时表示锚定整条楼层，不区分回复序号（用于玩家手机操作及其回应）。 */
  swipe?: number;
}

export type EventStatus = 'proposed' | 'needs_info' | 'committed' | 'rejected' | 'cancelled';

export type SourceKind =
  /** 正文回复完成后的自动更新 */
  | 'reply'
  /** 玩家在手机界面的按钮操作 */
  | 'phone_op'
  /** 对玩家手机操作的回应生成 */
  | 'phone_reply'
  /** 玩家点击刷新 */
  | 'refresh';

export interface EventSource {
  kind: SourceKind;
  /** 程序生成的请求或操作 ID */
  requestId: string;
  /** 事件依附的楼层；楼层不存在或回复序号不符时事件失效（不显示、不注入）。 */
  anchor: Anchor | null;
}

export type Origin = 'user' | 'extracted' | 'npc_initiative' | 'system';

export type EventType =
  | 'dm.send'
  | 'contact.add'
  | 'contact.block'
  | 'contact.unblock'
  | 'person.create'
  | 'group.create'
  | 'group.invite'
  | 'group.leave'
  | 'group.kick'
  | 'group.rename'
  /** 群公告（4.3）：text 为空 = 清空公告 */
  | 'group.notice'
  /** 人物打了字又没发（4.6）：你只看到一会儿“正在输入…”，聊天里不留东西 */
  | 'typing.abandon'
  /** 你结束了实时位置共享（4.8）：payload.live 是那条位置消息的事件 ID */
  | 'loc.stop'
  | 'contact.request'
  | 'contact.respond'
  | 'group.send'
  | 'moment.post'
  | 'moment.like'
  | 'moment.unlike'
  | 'moment.comment'
  | 'transfer.send'
  | 'transfer.accept'
  | 'transfer.return'
  | 'wallet.init'
  | 'wallet.adjust'
  /** 正文里写到 {{user}} 在店里、路上付的钱（扫码付款、打车、请吃饭……），确认后从钱包扣 */
  | 'wallet.pay'
  /** 撤回消息（剧情内的动作，对方可能已经看到） */
  | 'msg.recall'
  /** 表情回应（6.6）：payload.target 消息 ID，payload.emoji 表情键，空 = 取消 */
  | 'msg.react'
  /** 拍一拍 */
  | 'pat'
  | 'redpacket.send'
  | 'redpacket.grab'
  /** 红包超过 24 小时没领完，剩下的退回发红包的人（4.4，程序自动记） */
  | 'redpacket.refund'
  /** 人设随剧情变化 */
  | 'person.evolve'
  /** 情侣空间（6.2d）：TA 答今天的题、TA 提想一起做的事、剧情里做到了清单上的事 */
  | 'couple.answer'
  | 'couple.wish'
  | 'couple.done'
  /** 剧情时间、地点、天气 */
  | 'clock.set'
  /** 人物看了私聊但没回 */
  | 'dm.read'
  /** 人物把 {{user}} 分享的歌收藏进自己的歌单 */
  | 'music.like'
  | 'calendar.add'
  | 'calendar.remove'
  /** 广场（类似 Twitter） */
  | 'sq.account'
  | 'sq.post'
  | 'sq.repost'
  | 'sq.unrepost'
  | 'sq.like'
  | 'sq.unlike'
  | 'sq.follow'
  | 'sq.unfollow'
  | 'sq.dm'
  | 'sq.trend'
  /** 作者删帖（4.5）、抽奖开奖（程序记） */
  | 'sq.delete'
  | 'sq.draw'
  /** 商店 */
  | 'shop.item'
  | 'shop.order'
  | 'shop.refund'
  | 'shop.review'
  /** 人物给 {{user}} 买的东西 */
  | 'shop.gift'
  /** 信件 / 邮件 */
  | 'mail.send'
  /** 小游戏的结果（提供给正文） */
  | 'game.result'
  /** 电话：人物打来（响铃）、通话记录 */
  | 'call.ring'
  | 'call.log'
  | 'dating.story'
  /** 删帖 / 删评论（剧情里的动作）：从这一刻起别人看不到了，删之前看过的人还记得 */
  | 'post.delete'
  /** 有人瞄到 / 偷看到 / 听到了手机上的一点内容：只知道那几个字 */
  | 'peek'
  /** 翻 TA 的手机（6.3）：{{user}} 翻到的 TA 手机里的内容（跟剧情回退） */
  | 'their.phone';

/** 消息内容类型：图片、语音、位置、表情都只保存文字（描述 / 转写 / 地点 / 含义） */
export type MsgKind = 'text' | 'image' | 'voice' | 'location' | 'sticker' | 'share';

/** 分享卡片：朋友圈动态、链接/文章、聊天记录，以及以后其他 App 的内容 */
export interface ShareContent {
  /** 来源：moment / link / chat，或其他 App 的 ID */
  source: string;
  title: string;
  desc: string;
  /** 原作者（朋友圈动态） */
  author?: string;
  /** 原始内容 ID（动态 ID 等） */
  ref?: string;
  /** 聊天记录：每条“说话人：内容” */
  items?: { name: string; text: string }[];
}

export interface PhoneEvent {
  id: string;
  /** 存档内单调递增序号，决定发生顺序 */
  seq: number;
  type: EventType;
  status: EventStatus;
  origin: Origin;
  /** 'user' 或人物 ID */
  actor: string;
  payload: Record<string, unknown>;
  source: EventSource;
  /** 玩家操作的幂等 ID；同一 opId 只提交一次 */
  opId?: string;
  /** 拒绝或待补充的原因 */
  reason?: string;
  /** 已被哪条正文回复计入（用于 MVU 判断与防重复注入） */
  countedBy?: Anchor;
  createdAt: number;
}

export type PersonSource = 'manual' | 'worldbook' | 'character' | 'story' | 'generated';

export interface Person {
  id: string;
  name: string;
  aliases: string[];
  source: PersonSource;
  /** 一句人物设定 */
  summary: string;
  speechStyle?: string;
  /** 个性签名 */
  signature?: string;
  /** 生日 MM-DD */
  birthday?: string;
  /** 已故 / 失踪：不能成为联系人，不会主动做任何事 */
  status?: 'dead' | 'missing';
  /** 头像：本机素材 ID（图片存在浏览器里，不发给模型） */
  avatar?: string;
  /** {{user}} 记下的“不像 TA”的注意事项，生成时都会带上 */
  donts?: string[];
  /** 手机上的样子：话多话少、回复速度、打字习惯、线上线下差别、作息 */
  online?: import('./online.ts').OnlineStyle;
  /** 表白墙、二手墙、失物招领这类公共账号（4.7）：不是人物，收投稿、定时发朋友圈；墙主是谁没人知道 */
  wall?: import('./wall.ts').WallInfo;
  /** {{user}} 在资料页确认过“TA 是成年人”（6.4 尺度分档只对这样的人生效）；没确认就没有这个字段 */
  adult?: boolean;
  /** 导入时判断的：{{user}} 现在认不认识 TA */
  knows?: 'yes' | 'no' | 'unclear';
  /** 自动生成的人物所属的楼层；手动创建的人物为空，不随重新生成删除 */
  anchor?: Anchor | null;
}

export interface Contact {
  personId: string;
  app: 'messages';
  remark?: string;
  blocked: boolean;
  pinned: boolean;
  muted: boolean;
  addedSeq: number;
  /** 建立这条联系的事件；该事件失效（回复被重新生成等）时联系也失效 */
  eventId?: string;
}

export interface Conversation {
  id: string;
  app: 'messages';
  kind: 'dm' | 'group';
  /** 私聊对象；群聊时为群 ID */
  personId: string;
  /** 玩家已读到的事件 seq */
  readSeq: number;
  /** 本地删除会话时的 seq：此前的消息不再显示 */
  clearedSeq: number;
  hidden: boolean;
  /** 消息免打扰（群聊用；私聊的免打扰在联系人上）：不算进未读总数、不弹横幅，有人 @ 我除外 */
  muted?: boolean;
}

export interface Lineage {
  parentArchiveId: string;
  forkedAt: number;
}

export interface Archive {
  v: number;
  archiveId: string;
  /** 绑定的聊天文件 integrity；不一致说明是分支或复制来的 */
  boundIntegrity: string;
  lineage: Lineage[];
  /** 运行代次：每次恢复/分叉 +1，使在途请求失效 */
  epoch: number;
  /** 状态版本：每次成功提交 +1 */
  rev: number;
  seq: number;
  people: Record<string, Person>;
  contacts: Record<string, Contact>;
  convs: Record<string, Conversation>;
  events: PhoneEvent[];
  /** 本地删除的单条消息事件 ID */
  deletedEvents: string[];
  /** 回收站：删除的消息、信、评论、动态（7 天内可以恢复） */
  trash?: { id: string; kind: string; label: string; at: number }[];
  /** 撤销（作废）的事件 ID */
  revokedEvents: string[];
  /** opId → 事件 ID，防止重复提交 */
  ops: Record<string, string>;
  /** {{user}} 在手机里的资料（头像、签名、朋友圈封面） */
  me?: MeProfile;
  /** {{user}} 在广场上的网名账号 */
  sqMe?: SqMe;
  /** 商店里不算剧情的东西：购物车、收货地址、已提醒过送达的订单 */
  shop?: ShopLocal;
  /** 备忘录（只在你的手机里，别人不知道，除非你分享） */
  notes?: MemoNote[];
  /** 收藏（保存当时的内容快照） */
  favs?: Fav[];
  /** 读过的信（邮件 ID） */
  mailRead?: string[];
  /** 小游戏的进行中对局（不算剧情；结束后记一条 game.result） */
  games?: GameSession[];
  /** 人物现在和 {{user}} 的关系阶段（来自正文状态栏或记忆插件；不跟剧情回退，每次读到就更新） */
  stages?: Record<string, { text: string; src: string; at: number }>;
  /** 约会 App（匿名，只有 {{user}} 知道；不跟剧情回退） */
  dating?: import('./dating.ts').DatingState;
  /** 电话：看过的未接来电（seq） */
  callSeen?: number;
  /** 最近通话里删掉的记录（只是不显示，剧情里通话还在） */
  callHidden?: string[];
  /** 每个人记得的事（记忆摘要）：人物 ID → 摘要、摘要覆盖到哪条事件 */
  memos?: Record<string, import('./memo.ts').Memo>;
  /** 群里每个人的样子（你在群聊信息里手动定的）：群 ID → 人物 ID → 样子（4.2） */
  groupVoices?: Record<string, Record<string, import('./group-life.ts').Voice>>;
  /** 我在群里的群昵称（4.3）：群 ID → 昵称；群成员看到的是这个名字 */
  groupNicks?: Record<string, string>;
  /** 等剧情时间到了再回的消息（睡觉、忙、已读不回之后补一句） */
  later?: { scope: { personId?: string; groupId?: string }; at: number; reason: string; kind: 'wake' | 'free' | 'followup' }[];
  /** 聊天里的灰色提示（“林澈看了消息，没回”），只显示，不算剧情 */
  replyNotes?: { conv: string; afterSeq: number; text: string }[];
  /** 城市的气候（手动改过的）：城市 → 气候类型；'*' 是不认识的城市默认用的 */
  climate?: Record<string, import('./climate.ts').Zone>;
  /** 压缩掉的旧聊天：会话 → 条数、到哪个剧情时间 */
  compacted?: Record<string, { count: number; until: number }>;
  /** 记账：手动记的手机外的花销（现金、线下），以及月预算 */
  bills?: { items: ManualBill[]; budget?: number };
  /** 情侣空间（6.2，默认关）：人物 ID → 这段关系的空间；每段关系分开，互不相通 */
  couple?: { spaces: Record<string, import('./couple.ts').CoupleSpace> };
}

export interface ManualBill {
  id: string;
  /** 分；支出为负、收入为正 */
  amount: number;
  cat: string;
  note: string;
  /** 剧情时间（分钟） */
  at: number;
  /** 同时改了钱包余额（对应一条余额修正） */
  wallet?: boolean;
}

export interface MemoNote {
  id: string;
  title: string;
  text: string;
  pinned?: boolean;
  created: number;
  updated: number;
}

export type FavKind = 'msg' | 'moment' | 'square' | 'shop' | 'book' | 'photo' | 'note' | 'link';

export interface Fav {
  id: string;
  kind: FavKind;
  title: string;
  desc: string;
  /** 原内容 ID（消息、帖子、商品、书） */
  ref?: string;
  /** 来自谁 */
  from?: string;
  /** 图片素材 ID（照片收藏） */
  image?: string;
  at: number;
}

export interface ShopLocal {
  cart: { id: string; item: string; qty: number; option?: string; picked: boolean }[];
  /** 已经请对方回应过的送达礼物订单 */
  notified: string[];
  address?: string;
  /** 最近搜索 */
  history?: string[];
  /** 商品的网络配图：商品 ID → 素材 ID、来源、第几张 */
  images?: Record<string, { asset: string; credit: string; n: number }>;
}

export interface SqMe {
  handle: string;
  name: string;
  bio?: string;
  avatar?: string;
  /** 通知已读到的 seq */
  seenSeq?: number;
  /** 保护帖子：只有关注你的人能看到、互动 */
  locked?: boolean;
  /** 谁可以私信你 */
  dmFrom?: 'all' | 'following' | 'none';
  /** 认识的人知道这个账号是你 */
  public?: boolean;
  /** 静音（不看 TA 的帖子和通知）、屏蔽（TA 不能和你互动）的账号 */
  muted?: string[];
  blocked?: string[];
  /** 静音词：含这些词的帖子不显示 */
  mutedWords?: string[];
}

export interface MeProfile {
  avatar?: string;
  signature?: string;
  cover?: string;
  /** 手机里显示的昵称；空 = 用酒馆的用户名 */
  nickname?: string;
  /** 生日 MM-DD */
  birthday?: string;
  /** 我的邮箱地址和签名 */
  email?: string;
  mailSign?: string;
  /** 朋友查看朋友圈的范围（4.8）：all（默认）/ 180d / 30d / 3d */
  momentRange?: 'all' | '180d' | '30d' | '3d';
}

export type GameKind = 'gomoku' | 'truth' | 'guess' | 'soup' | 'chain';

export interface GameSession {
  id: string;
  kind: GameKind;
  with: string;
  /** 游戏自己的状态（棋盘、谜底、轮到谁……） */
  state: Record<string, unknown>;
  log: { who: string; text: string }[];
  over?: string;
  created: number;
}
