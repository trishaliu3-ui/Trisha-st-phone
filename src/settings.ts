import type { UsageData } from './core/usage.ts';
import type { TextSize } from './core/text-scale.ts';
/** 用户设置与外观（存在扩展设置里，按酒馆用户隔离；不随剧情回退）。 */

export interface BubbleStyle {
  bg: string;
  /** 透明度 0–100，0 = 不透明 */
  transparency: number;
  text: string;
}

/** 公仔壳背面造型 */
export type CaseCharacter = 'none' | 'dog' | 'bear' | 'bunny' | 'cat' | 'panda' | 'frog' | 'sheep';

export const CASE_CHARACTERS: { value: CaseCharacter; label: string; ears: Theme['caseEars'] }[] = [
  { value: 'none', label: '无', ears: 'none' },
  { value: 'dog', label: '垂耳小狗', ears: 'dog' },
  { value: 'bear', label: '小熊', ears: 'bear' },
  { value: 'bunny', label: '兔子', ears: 'bunny' },
  { value: 'cat', label: '小猫', ears: 'cat' },
  { value: 'panda', label: '熊猫', ears: 'bear' },
  { value: 'frog', label: '青蛙', ears: 'frog' },
  { value: 'sheep', label: '小羊', ears: 'sheep' },
];

/** 整套主题：决定界面底色、图标、启动按钮的风格 */
export type Family = 'porcelain' | 'morandi' | 'noir' | 'cream' | 'sakura' | 'mint' | 'mist' | 'film' | 'ink' | 'cyber' | 'starry';

/** 界面底色：新主题直接给出整套颜色，不再为每套写一份样式 */
export interface Palette {
  bg: string;
  card: string;
  text: string;
  sub: string;
  line: string;
  onWall: string;
  /** 图标底色（彩色底以外的样式用） */
  icon: string;
  iconFg: string;
}

export interface Theme {
  family: Family;
  /** 新主题的整套底色；旧的三套用样式表里的配色 */
  palette?: Palette | null;
  /** 花纹 */
  pattern?: string;
  patternOn?: 'both' | 'wall' | 'app';
  patternStrength?: number;
  /** 图标样式：线条 / 实心 / 手绘 / 彩色底 */
  iconStyle?: 'line' | 'solid' | 'hand' | 'tile';
  /** 圆角：圆润 / 标准 / 方正 */
  corner?: 'round' | 'normal' | 'square';
  /** 广场、商店等 App 的强调色：跟随主题 / 各自品牌色 */
  appAccent?: 'theme' | 'brand';
  caseColor: string;
  caseTransparency: number;
  /** 壳厚度 px */
  caseThickness: number;
  caseStyle: 'none' | 'solid' | 'frosted' | 'clear' | 'plush' | 'jelly' | 'leather' | 'fabric';
  /** 机身（金属边框与按键）颜色 */
  bodyColor: string;
  caseEars: 'none' | 'bear' | 'cat' | 'bunny' | 'dog' | 'frog' | 'sheep';
  /** 耳朵大小（1 = 流行毛绒壳的比例，直径约为手机宽度的 1/3） */
  earScale: number;
  /** 公仔大头：壳顶上一颗毛绒脑袋（形状跟耳朵类型走） */
  plushHead: boolean;
  /** 公仔小爪子（抱住手机底部） */
  plushPaws: boolean;
  /** 毛绒小尾巴 */
  plushTail: boolean;
  /** 自己上传的装饰图片（透明底 PNG 最好）：耳朵（左耳，右耳自动镜像）、公仔头、挂饰 */
  earImage: string | null;
  headImage: string | null;
  charmImage: string | null;
  /** 壁纸图片（素材库），有它时代替渐变壁纸 */
  wallpaperImage: string | null;
  /** 手机背面：自己上传的整张壳背面照片 */
  backImage: string | null;
  /** 背面的公仔造型（毛绒 / 软胶等壳上画出来的立体公仔） */
  caseCharacter: CaseCharacter;
  charm: 'none' | 'strap' | 'chain' | 'pearl' | 'star' | 'bear';
  charmColor: string;
  wallpaper: string;
  mine: BubbleStyle;
  other: BubbleStyle;
  bubbleRadius: number;
  bubbleFontSize: number;
  bubbleMaxWidth: number;
  bubblePadding: number;
  font: string;
  dark: boolean;
  chatBgColor: string;
  /** 0–100，0 = 不透明 */
  chatBgTransparency: number;
  /** 本机素材 ID */
  chatBgImage: string | null;
  /** 背景图压暗 0–60% */
  chatBgDim: number;
  mineImage: string | null;
  otherImage: string | null;
  /** 气泡图片边角保护（px），边角不被拉伸 */
  bubbleSlice: number;
  bubbleImageRepeat: boolean;
  /** 私聊也显示双方头像 */
  showAvatars: boolean;
  /** App 主题色：按钮、链接、名字等 */
  accent: string;
  /** 金额颜色：转账卡片、收入 */
  money: string;
}

export interface Settings {
  visible: boolean;
  /** 折叠屏：true = 合上（单屏） */
  folded: boolean;
  /** 展开时左右分屏 */
  split: boolean;
  /** 约会 App（可选，成年人模块），默认不显示 */
  datingApp: boolean;
  /** 0.25 起约会 App 默认打开（只改一次） */
  datingAsked: boolean;
  /** 通知中心里清除过的通知 */
  noticeHidden: string[];
  /** 自己加的禁用词（人物说了就丢掉） */
  bannedWords: string;
  /** 额度档位：省额度 / 标准 / 热闹（custom = 自己改过细项） */
  budgetMode: 'save' | 'normal' | 'lively' | 'custom';
  /** 基础写法要求开关和自己改过的文字（空 = 内置） */
  styleGuide: boolean;
  styleGuideText?: string;
  /** 存下来的写法方案和当前用的是哪套 */
  writingProfiles?: import('./core/prompt-extra.ts').WritingProfile[];
  writingActive?: string;
  /** 从酒馆预设带上的条目（按名字） */
  presetPicks: string[];
  /** 自己写的额外要求：全局和按功能 */
  extraReq: string;
  extraReqBy: Partial<Record<ApiFeatureKey, string>>;
  /** 手机浏览器里铺满屏幕：auto 自动判断 */
  mobileMode: 'auto' | 'on' | 'off';
  /** 新手引导：已关掉 / 看过回复方式 */
  guideDone: boolean;
  guideReply: boolean;
  lockScreen: boolean;
  banners: boolean;
  /** 来电时响铃（3.6） */
  ringtone: boolean;
  /** 新消息提示音（4b.4，默认关）：响的时候音乐短暂调小；勿扰、静音时不响 */
  chime?: boolean;
  pos: { x: number; y: number } | null;
  /** 收起后：decor = 缩小成锁屏摆件；icon = 合上的小折叠屏（3.7，原来是小图标） */
  idle: 'decor' | 'icon';
  decorPos: { x: number; y: number } | null;
  decorScale: number;
  launcherPos: { x: number; y: number } | null;
  /** 合上的小折叠屏（收起后，3.7）的大小 */
  coverSize: 'small' | 'large';
  recentColors: string[];
  /** 单个会话的背景图：键为 聊天|会话 */
  convBgs: Record<string, string>;
  /** 0 = 自动适配窗口高度 */
  scale: number;
  enterToSend: boolean;
  autoReply: boolean;
  /** extract：只记正文里写了的手机动作，人物不主动（正文提到手机时才调用） */
  autoUpdate: 'off' | 'smart' | 'mention' | 'always' | 'extract';
  /** 智能模式下最多隔几轮检查一次 */
  updateEvery: number;
  inject: boolean;
  injectDepth: number;
  verifySave: boolean;
  receipts: boolean;
  /** 正文里手机卡片的位置、是否跟随小手机的外观 */
  receiptAlign?: 'left' | 'center' | 'right';
  receiptTheme?: boolean;
  /** 玩家上传的表情：图片在本机素材库，含义发给模型 */
  stickers: { id: string; meaning: string }[];
  /** 自己导入的游戏题库（所有聊天共用） */
  gameBank?: import('./core/game-bank.ts').GameBank;
  /** 表情商店下载过的：风格:表情 → 素材 ID */
  stickerStore?: Record<string, string>;
  /** MVU 变量路径（留空 = 自动找） */
  /** 用量统计（这台设备上，所有聊天合计） */
  usage: UsageData;
  /** 每个功能每天最多调用几次，0 = 不限 */
  usageLimit: Record<string, number>;
  mvuTimePath: string;
  /** 没有 MVU 时，从正文后的状态栏 / 日历栏 / 摘要里读时间和地点 */
  statusTime: boolean;
  mvuPlacePath: string;
  mvuWeatherPath: string;
  /** 日历显示现实节日（含农历） */
  festivals: boolean;
  /** 装扮方案：保存下来的整套外观 */
  outfits: { id: string; name: string; theme: Theme; created: number }[];
  /** 收起成摆件时显示背面 */
  decorBack: boolean;
  /** 对方什么时候回复：auto 停顿后自动；manual 点按钮才回；story 等下一段正文后一起更新 */
  replyMode: 'auto' | 'manual' | 'story';
  /** 自动模式下停顿多少秒后请求回复 */
  replyDelay: number;
  /** 单个会话的回复方式（覆盖全局）：键为 聊天|人物或群 ID */
  convReply: Record<string, 'auto' | 'manual' | 'story'>;
  /** 外观版本：旧版配色升级时整体换成新主题 */
  themeRev: number;
  theme: Theme;
  /** 广场的显示与通知偏好（所有聊天通用） */
  square: SquarePrefs;
  /** 阅读器：护眼配色、字号、行距、暖色滤镜、翻页方式 */
  reader: ReaderPrefs;
  /** 其他 API：可以保存多套（OpenAI 兼容），按功能选择用酒馆的主 API 还是其中一套 */
  api: ApiSettings;
  /** 商品用网上开放授权的图片 */
  webImages: boolean;
  /** 已读不回、在睡觉、在忙时，聊天里显示一行灰色提示（默认开） */
  replyHints?: boolean;
  /** 正文里的线上聊天：你自己用的格式（除了默认认识的 [类型|发送方|接收方|内容]） */
  chatFormats?: import('./core/storytext.ts').ChatFormat[];
  /** 正文里的聊天行要不要画成气泡：auto = 没有别的气泡脚本时才画；phone = 总是用小手机的；off = 不画 */
  inlineBubbles?: 'auto' | 'phone' | 'off';
  /** 把手机天气预报也交给写正文的模型（默认关：正文自由写，手机只做参考） */
  weatherToStory?: boolean;
  /** 人物的消息太长时：拆成几条连发（默认）/ 照原样一整段发 / 拦下 */
  longMsg?: 'split' | 'keep' | 'reject';
  /** 上次运行的插件版本（升级前自动备份用） */
  lastVersion?: string;
  /** 手机少带正文原文（你的模型因为正文内容拒绝时用） */
  storyBrief?: boolean;
  /** 一键方案（只是记下选了哪个；单独改过开关后显示“自己调过”） */
  playStyle?: PlayStyle;
  /** 设置里显示高级选项 */
  showAdvanced?: boolean;
  /** 群像真的群（4.2）：群里有人话多、有人潜水，公告、接龙、投票（默认关，改的是提示词） */
  groupLife?: boolean;
  /** 人物会手滑（4.6）：打错字撤回再发、发错地方、深夜冲动撤回 / 第二天删、打了字没发（默认关，改的是提示词） */
  humanSlips?: boolean;
  /** 表情回应（6.6）：长按消息点表情；人物偶尔也点一个。默认关 */
  reactions?: boolean;
  /** 减少动效（4b.2）：音乐律动条、封面轻跳、飘音符都停下；系统开了“减少动态效果”时也一样 */
  lessMotion?: boolean;
  /** 情侣空间（6.2）：关系到了，人物资料页里出现“我们的空间”（默认关） */
  couple?: boolean;
  /** 翻 TA 的手机（6.3）：人物资料页里出现“翻 TA 的手机”（默认关） */
  theirPhone?: boolean;
  /** 尺度分档（6.4）：保守 / 暧昧 / 放开，没设是保守；只对资料页标了“TA 是成年人”的人、在私下的功能里生效 */
  contentTier?: import('./core/content-tier.ts').ContentTier;
  /** 选暧昧 / 放开时确认过“{{user}} 是成年人”；没确认时一律按保守 */
  tierAdultOk?: boolean;
  /** 只玩手机（6.5）：'phone' 时剧情时间靠手机推进（控制中心“让时间过去”），没设过是联动正文 */
  playMode?: 'story' | 'phone';
  /** 字号（5.4）：整部手机的文字一起放大缩小；没设就是标准 */
  textSize?: TextSize;
  /** 记忆摘要自动更新（默认开） */
  autoMemo?: boolean;
  /** 飞行模式：暂停所有自动调用模型（正文后的更新、自动回复、广场反应、约会回复） */
  airplane?: boolean;
  /** 勿扰（控制中心）：人物暂停主动找你，回复照常 */
  dnd?: boolean;
  /** 静音（控制中心）：来电不响铃、不响提示音，音乐照放 */
  silent?: boolean;
  /** 亮度（控制中心）：30–100，调暗手机画面，没设过是 100 */
  brightness?: number;
  /** 竖屏锁定（控制中心，只管手机浏览器）：横过来也用竖屏的单栏排版 */
  rotateLock?: boolean;
  /** 音乐音量（控制中心）：0–100，没设过是 100 */
  volume?: number;
  /** 好物里的常备商品（架空世界可以关掉） */
  shopBase?: boolean;
  /** 主屏幕：图标顺序、Dock、隐藏的 App、自定义名字 / 图标 / 颜色 */
  home: HomeLayout;
  /** 已经给过默认的主屏排法 */
  homeDefaulted?: boolean;
}

export interface AppCustom {
  name?: string;
  /** 内置图标名 */
  glyph?: string;
  /** 素材库图片 ID（代替图标） */
  image?: string;
  /** 底色（两色渐变）和图标颜色 */
  c1?: string;
  c2?: string;
  fg?: string;
}

export interface HomeLayout {
  grid: string[];
  dock: string[];
  hidden: string[];
  custom: Record<string, AppCustom>;
  /** 文件夹：ID（f_ 开头，排在 grid 里）→ 名字和里面的 App */
  folders?: Record<string, { name: string; apps: string[] }>;
}

export interface ApiProfile {
  id: string;
  name: string;
  url: string;
  key: string;
  model: string;
  /** 上次从接口获取到的模型列表 */
  models: string[];
  /** 接口格式：OpenAI 兼容（没写时）、Claude、Gemini */
  format?: 'openai' | 'claude' | 'gemini';
  /** 怎么连：经过酒馆转发（新建的默认）或浏览器直连（没写时，老配置原来就是这样） */
  via?: 'tavern' | 'direct';
  /** 自定义请求头，一行一个“名字: 值” */
  headers?: string;
}

/** 额度档位：改的是自动更新频率和广场每次的帖子数，另外在提示里说明主动程度 */
export const BUDGET_HINT: Record<string, string> = {
  save: '只在正文提到手机时更新，广场每次少刷几条，人物少主动',
  normal: '智能更新，每隔几轮检查一次',
  lively: '每轮都检查，广场多刷几条，人物更主动（更费额度）',
  custom: '自己改过下面的细项',
};

/** 一键方案：把一堆分散的开关按用法一次设好（之后单独改哪项都行） */
export type PlayStyle = 'save' | 'balance' | 'immerse' | 'watch';
export const PLAY_STYLES: { id: PlayStyle; label: string; hint: string }[] = [
  { id: 'save', label: '省额度', hint: '只在正文提到手机时更新，不自动整理记忆，人物少主动' },
  { id: 'balance', label: '平衡', hint: '推荐。智能更新，人物按人设主动，自动整理记忆' },
  { id: 'immerse', label: '沉浸', hint: '每轮都检查，人物更活跃，正文照着手机天气写（更费额度）' },
  { id: 'watch', label: '只看不动', hint: '人物不主动；正文里写了的手机动作照样记（正文提到手机时调用一次）' },
];

export function applyPlayStyle(s: Settings, id: PlayStyle): void {
  s.playStyle = id;
  s.airplane = false;
  s.budgetMode = id === 'save' ? 'save' : id === 'immerse' ? 'lively' : 'normal';
  applyBudget(s);
  if (id === 'watch') {
    s.autoUpdate = 'extract';
    s.budgetMode = 'custom';
  }
  s.autoMemo = id === 'balance' || id === 'immerse';
  s.weatherToStory = id === 'immerse';
  s.inject = true;
}

export function applyBudget(s: Settings): void {
  if (s.budgetMode === 'save') {
    s.autoUpdate = 'mention';
    s.updateEvery = 6;
    s.square.batch = 'small';
  } else if (s.budgetMode === 'normal') {
    s.autoUpdate = 'smart';
    s.updateEvery = 3;
    s.square.batch = 'medium';
  } else if (s.budgetMode === 'lively') {
    s.autoUpdate = 'always';
    s.updateEvery = 1;
    s.square.batch = 'large';
  }
}

export type ApiFeatureKey = 'update' | 'square' | 'shop' | 'people' | 'live';

export interface ApiSettings {
  profiles: ApiProfile[];
  /** 每个功能用哪个：'main' = 酒馆当前的 API，或某套配置的 ID */
  use: Record<ApiFeatureKey, string>;
  /** 0.20 的旧字段（只有一套），读取时迁移 */
  url?: string;
  key?: string;
  model?: string;
}

export interface ReaderPrefs {
  theme: 'white' | 'paper' | 'green' | 'gray' | 'night';
  fontSize: number;
  lineHeight: number;
  /** 暖色护眼滤镜强度 0–60 */
  warm: number;
  font: 'serif' | 'sans' | 'kai';
  /** 点屏幕左右两侧翻页 */
  tap: boolean;
}

export interface SquarePrefs {
  /** 外语帖子直接显示翻译 */
  autoTranslate: boolean;
  /** 外国网友的比例 */
  foreign: 'few' | 'some' | 'many';
  /** 每次刷新的帖子数量 */
  batch: 'small' | 'medium' | 'large';
  /** 平台氛围 */
  platform?: 'auto' | 'weibo' | 'xhs' | 'x' | 'tieba' | 'douban' | 'forum';
  /** 广场像真的社交平台（4.5，改提示词，默认关） */
  live?: boolean;
  /** 哪些通知要显示 */
  notify: { like: boolean; repost: boolean; reply: boolean; quote: boolean; follow: boolean; dm: boolean; draw?: boolean };
  /** 只显示我关注的人的通知 */
  notifyFollowingOnly: boolean;
  /** 帖子字号 */
  fontSize: number;
}

export const FONTS: { label: string; value: string }[] = [
  { label: '系统默认', value: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif' },
  { label: '苹方', value: '"PingFang SC", -apple-system, sans-serif' },
  { label: '微软雅黑', value: '"Microsoft YaHei", sans-serif' },
  { label: '思源黑体', value: '"Source Han Sans SC", "Noto Sans SC", sans-serif' },
  { label: '思源宋体', value: '"Source Han Serif SC", "Noto Serif SC", serif' },
  { label: '宋体', value: 'SimSun, "Songti SC", serif' },
  { label: '楷体', value: 'KaiTi, "Kaiti SC", STKaiti, serif' },
  { label: '仿宋', value: 'FangSong, STFangsong, serif' },
  { label: '圆体', value: '"Yuanti SC", "YouYuan", sans-serif' },
];

export const WALLPAPERS: { label: string; value: string }[] = [
  { label: '白瓷', value: 'radial-gradient(120% 80% at 15% 0%, #ffffff 0%, #f4f1eb 45%, #e6e0d5 100%)' },
  { label: '宣纸', value: 'radial-gradient(100% 70% at 80% 10%, #fbf8f2 0%, #efe9dd 60%, #e2d9c8 100%)' },
  { label: '雾灰', value: 'linear-gradient(170deg, #eceeef 0%, #d9dcdf 55%, #c7ccd1 100%)' },
  { label: '莫兰迪', value: 'linear-gradient(165deg, #dcd2c8 0%, #c5cbc1 52%, #a9b4be 100%)' },
  { label: '豆沙', value: 'linear-gradient(165deg, #e6d3cc 0%, #cdb4ad 55%, #b3a1a6 100%)' },
  { label: '青瓷', value: 'linear-gradient(165deg, #e3ebe5 0%, #c3d3cb 55%, #9fb5ae 100%)' },
  { label: '暮山', value: 'linear-gradient(170deg, #b9bfc9 0%, #8e95a3 55%, #5f6675 100%)' },
  { label: '黑金', value: 'radial-gradient(90% 60% at 75% 8%, #2c251a 0%, #141314 55%, #0a0a0b 100%)' },
  { label: '夜航', value: 'radial-gradient(100% 70% at 20% 0%, #1d2633 0%, #11151c 60%, #08090c 100%)' },
  { label: '奶油', value: 'radial-gradient(110% 80% at 20% 0%, #fffaf0 0%, #fbefd9 55%, #f3e0c2 100%)' },
  { label: '樱花', value: 'radial-gradient(110% 80% at 80% 0%, #fff4f6 0%, #fbdfe6 55%, #f1c3d0 100%)' },
  { label: '薄荷', value: 'linear-gradient(165deg, #f1fbf6 0%, #d6f0e3 55%, #b5e0cc 100%)' },
  { label: '雾蓝', value: 'linear-gradient(170deg, #eef3fa 0%, #d5e0ee 55%, #b6c6dc 100%)' },
  { label: '胶片', value: 'linear-gradient(170deg, #efe3cf 0%, #d9c4a3 55%, #b79a73 100%)' },
  { label: '水墨', value: 'radial-gradient(120% 90% at 70% 10%, #fbfaf7 0%, #ecebe6 50%, #d3d2cc 100%)' },
  { label: '霓虹', value: 'radial-gradient(90% 70% at 80% 0%, #3a1a5c 0%, #160d2b 55%, #07060f 100%)' },
  { label: '星空', value: 'radial-gradient(120% 80% at 30% 0%, #23305c 0%, #121a36 55%, #070a17 100%)' },
];

/** 花纹：图形在 src/core/pattern-tile.ts，画成小块图片平铺（0.49 起，不再用整屏渐变） */
export const PATTERNS: { id: string; label: string }[] = [
  { id: 'none', label: '无' },
  { id: 'dots', label: '波点' },
  { id: 'grid', label: '方格' },
  { id: 'gingham', label: '格纹布' },
  { id: 'stripe', label: '斜条纹' },
  { id: 'check', label: '棋盘格' },
  { id: 'floral', label: '碎花' },
  { id: 'wave', label: '波浪' },
  { id: 'stars', label: '星点' },
  { id: 'lattice', label: '回纹' },
  { id: 'paper', label: '纸纹' },
];

/** 机身颜色：前两个是 iPhone Duo 的官方配色（星光白、夜空） */
export const BODY_COLORS = ['#e8e4dc', '#1f2b45', '#d6d0c6', '#c9c4bd', '#b7aca2', '#8f8a84', '#3a332a', '#2b2b2d'];

export const CASE_COLORS = ['#ece7df', '#d8cfc4', '#c8b9ad', '#b9c1b5', '#aab3bd', '#3a3430', '#1b1b1d'];

/** 三套整体主题：选中后一并换掉壁纸、配色、气泡、手机壳 */
export const FAMILIES: { id: Family; label: string; desc: string; swatch: [string, string, string]; apply: Partial<Theme> }[] = [
  {
    id: 'porcelain',
    label: '白瓷极简',
    desc: '暖白底，墨蓝点缀，干净克制',
    swatch: ['#f4f1eb', '#3d4b5c', '#a8834f'],
    apply: {
      family: 'porcelain',
      dark: false,
      wallpaper: WALLPAPERS[0]!.value,
      accent: '#3d4b5c',
      money: '#a8834f',
      mine: { bg: '#3d4b5c', transparency: 0, text: '#ffffff' },
      other: { bg: '#ffffff', transparency: 0, text: '#1f2328' },
      chatBgColor: '#f4f2ee',
      caseStyle: 'solid',
      caseColor: '#ece7df',
      caseTransparency: 0,
      caseThickness: 10,
      bodyColor: '#d6d0c6',
      charmColor: '#a8834f',
    },
  },
  {
    id: 'morandi',
    label: '莫兰迪',
    desc: '低饱和灰调，柔和安静',
    swatch: ['#dcd2c8', '#8e9a88', '#b08a64'],
    apply: {
      family: 'morandi',
      dark: false,
      wallpaper: WALLPAPERS[3]!.value,
      accent: '#7f8c7a',
      money: '#b08a64',
      mine: { bg: '#8e9a88', transparency: 0, text: '#ffffff' },
      other: { bg: '#f7f4ef', transparency: 0, text: '#3b3733' },
      chatBgColor: '#ebe6df',
      caseStyle: 'fabric',
      caseColor: '#c8b9ad',
      caseTransparency: 0,
      caseThickness: 10,
      bodyColor: '#b7aca2',
      charmColor: '#b08a64',
    },
  },
  {
    id: 'noir',
    label: '黑金',
    desc: '深黑底，香槟金细线',
    swatch: ['#121112', '#c8a86b', '#ece6da'],
    apply: {
      family: 'noir',
      dark: true,
      wallpaper: WALLPAPERS[7]!.value,
      accent: '#c8a86b',
      money: '#d6b77a',
      mine: { bg: '#c8a86b', transparency: 0, text: '#17130c' },
      other: { bg: '#1f1f22', transparency: 0, text: '#ece6da' },
      chatBgColor: '#0e0e10',
      caseStyle: 'leather',
      caseColor: '#1d1b1a',
      caseTransparency: 0,
      caseThickness: 10,
      bodyColor: '#3a332a',
      charmColor: '#c8a86b',
    },
  },
  fam('cream', '奶油', '奶黄底、焦糖色，圆润软糯', 9, { bg: '#fbf4e8', card: '#fffbf3', text: '#4a3a2a', sub: '#a08c74', line: 'rgba(120, 90, 50, 0.14)', onWall: '#4a3a2a', icon: '#fff6e6', iconFg: '#c0844a' }, '#c0844a', '#d9963f', { pattern: 'dots', iconStyle: 'solid', corner: 'round', caseStyle: 'jelly', caseColor: '#f6e2c3', bodyColor: '#e8e4dc', mineText: '#ffffff' }),
  fam('sakura', '樱花', '粉白底、樱花粉，碎花点缀', 10, { bg: '#fdf3f5', card: '#fffafb', text: '#4b3036', sub: '#b08a93', line: 'rgba(160, 80, 100, 0.13)', onWall: '#5a3440', icon: '#fff0f3', iconFg: '#e07a95' }, '#e07a95', '#e6a23c', { pattern: 'floral', iconStyle: 'line', corner: 'round', caseStyle: 'plush', caseColor: '#f7d3dc', bodyColor: '#e8e4dc', mineText: '#ffffff' }),
  fam('mint', '薄荷', '薄荷绿、清爽干净', 11, { bg: '#eef8f3', card: '#fbfffd', text: '#22392f', sub: '#7c9a8c', line: 'rgba(40, 110, 80, 0.13)', onWall: '#22392f', icon: '#e3f5ec', iconFg: '#2f9e75' }, '#2f9e75', '#e08a3c', { pattern: 'gingham', iconStyle: 'solid', corner: 'normal', caseStyle: 'frosted', caseColor: '#cbeadb', bodyColor: '#e8e4dc', mineText: '#ffffff' }),
  fam('mist', '雾蓝', '灰蓝调、安静理性', 12, { bg: '#eef2f7', card: '#fbfcfe', text: '#1f2a3a', sub: '#7f8ba0', line: 'rgba(40, 60, 100, 0.12)', onWall: '#1f2a3a', icon: '#f4f7fb', iconFg: '#4d6a92' }, '#4d6a92', '#c58a3a', { pattern: 'grid', iconStyle: 'line', corner: 'normal', caseStyle: 'solid', caseColor: '#cdd8e6', bodyColor: '#1f2b45', mineText: '#ffffff' }),
  fam('film', '复古胶片', '牛皮纸色、旧照片的暖黄', 13, { bg: '#efe4d1', card: '#f8f0e1', text: '#3d2f22', sub: '#97836a', line: 'rgba(90, 60, 30, 0.16)', onWall: '#3d2f22', icon: '#f3e6cf', iconFg: '#8a5a32' }, '#8a5a32', '#b5552f', { pattern: 'paper', iconStyle: 'hand', corner: 'square', caseStyle: 'leather', caseColor: '#8a5a32', bodyColor: '#d6d0c6', mineText: '#fff8ec' }),
  fam('ink', '水墨', '宣纸白、墨黑、朱砂红，回纹边', 14, { bg: '#f5f3ee', card: '#fdfcf9', text: '#1c1c1c', sub: '#86827a', line: 'rgba(0, 0, 0, 0.12)', onWall: '#1c1c1c', icon: '#fdfcf9', iconFg: '#1c1c1c' }, '#a8322d', '#a8322d', { pattern: 'lattice', iconStyle: 'hand', corner: 'square', caseStyle: 'fabric', caseColor: '#e9e4d8', bodyColor: '#e8e4dc', mineText: '#ffffff' }),
  fam('cyber', '赛博霓虹', '深紫黑、霓虹粉蓝', 15, { bg: '#0d0a18', card: '#171228', text: '#ece6ff', sub: '#8a80b0', line: 'rgba(160, 120, 255, 0.2)', onWall: '#f1e9ff', icon: '#1e1736', iconFg: '#ff4fd8' }, '#ff4fd8', '#3de0ff', { pattern: 'grid', iconStyle: 'line', corner: 'square', caseStyle: 'clear', caseColor: '#2a1f4a', bodyColor: '#2b2b2d', mineText: '#120a1c', dark: true }),
  fam('starry', '星空', '夜空蓝、星点、月光金', 16, { bg: '#0b1024', card: '#141b36', text: '#e7ecff', sub: '#8790b8', line: 'rgba(150, 170, 255, 0.16)', onWall: '#eef1ff', icon: '#1a2347', iconFg: '#f3d17a' }, '#f3d17a', '#f3d17a', { pattern: 'stars', iconStyle: 'solid', corner: 'round', caseStyle: 'solid', caseColor: '#1f2b45', bodyColor: '#1f2b45', mineText: '#141b36', dark: true }),
];

// 旧的三套没有整套底色和花纹：切换回去时清掉新主题留下的设置
for (const f of FAMILIES.slice(0, 3)) Object.assign(f.apply, { palette: null, pattern: 'none', iconStyle: 'line', corner: 'normal' });

function fam(
  id: Family,
  label: string,
  desc: string,
  wall: number,
  palette: Palette,
  accent: string,
  money: string,
  o: { pattern: string; iconStyle: Theme['iconStyle']; corner: Theme['corner']; caseStyle: Theme['caseStyle']; caseColor: string; bodyColor: string; mineText: string; dark?: boolean },
): (typeof FAMILIES)[number] {
  return {
    id,
    label,
    desc,
    swatch: [palette.bg, accent, palette.text],
    apply: {
      family: id,
      dark: !!o.dark,
      palette,
      wallpaper: WALLPAPERS[wall]!.value,
      accent,
      money,
      mine: { bg: accent, transparency: 0, text: o.mineText },
      other: { bg: palette.card, transparency: 0, text: palette.text },
      chatBgColor: palette.bg,
      caseStyle: o.caseStyle,
      caseColor: o.caseColor,
      caseTransparency: o.caseStyle === 'clear' ? 70 : 0,
      caseThickness: o.caseStyle === 'plush' || o.caseStyle === 'jelly' ? 20 : 10,
      bodyColor: o.bodyColor,
      charmColor: accent,
      pattern: o.pattern,
      patternOn: 'both',
      patternStrength: o.dark ? 14 : 18,
      iconStyle: o.iconStyle,
      corner: o.corner,
      appAccent: 'theme',
    },
  };
}

export const DEFAULT_THEME: Theme = {
  family: 'porcelain',
  caseColor: '#ece7df',
  caseTransparency: 0,
  caseThickness: 10,
  caseStyle: 'solid',
  bodyColor: '#d6d0c6',
  caseEars: 'none',
  earScale: 1,
  plushHead: false,
  plushPaws: false,
  plushTail: false,
  earImage: null,
  headImage: null,
  charmImage: null,
  wallpaperImage: null,
  backImage: null,
  caseCharacter: 'none',
  charm: 'none',
  charmColor: '#a8834f',
  wallpaper: WALLPAPERS[0]!.value,
  mine: { bg: '#3d4b5c', transparency: 0, text: '#ffffff' },
  other: { bg: '#ffffff', transparency: 0, text: '#1f2328' },
  bubbleRadius: 18,
  bubbleFontSize: 15,
  bubbleMaxWidth: 72,
  bubblePadding: 9,
  font: FONTS[0]!.value,
  dark: false,
  chatBgColor: '#f4f2ee',
  chatBgTransparency: 0,
  chatBgImage: null,
  chatBgDim: 0,
  mineImage: null,
  otherImage: null,
  bubbleSlice: 16,
  bubbleImageRepeat: false,
  showAvatars: false,
  accent: '#3d4b5c',
  money: '#a8834f',
};

export const DEFAULT_SETTINGS: Settings = {
  visible: false,
  folded: true,
  split: false,
  datingApp: true,
  datingAsked: false,
  noticeHidden: [],
  bannedWords: '',
  budgetMode: 'normal',
  styleGuide: true,
  presetPicks: [],
  extraReq: '',
  extraReqBy: {},
  mobileMode: 'auto',
  guideDone: false,
  guideReply: false,
  lockScreen: true,
  banners: true,
  ringtone: true,
  pos: null,
  idle: 'decor',
  decorPos: null,
  decorScale: 0.32,
  launcherPos: null,
  coverSize: 'small',
  recentColors: [],
  convBgs: {},
  scale: 0,
  enterToSend: true,
  autoReply: true,
  autoUpdate: 'smart',
  updateEvery: 3,
  inject: true,
  injectDepth: 1,
  verifySave: true,
  receipts: true,
  stickers: [],
  usage: { days: {} },
  usageLimit: {},
  mvuTimePath: '',
  statusTime: true,
  mvuPlacePath: '',
  mvuWeatherPath: '',
  festivals: true,
  outfits: [],
  decorBack: true,
  replyMode: 'auto',
  replyDelay: 6,
  convReply: {},
  themeRev: 2,
  theme: DEFAULT_THEME,
  api: { profiles: [], use: { update: 'main', square: 'main', shop: 'main', people: 'main', live: 'main' } },
  webImages: false,
  home: { grid: [], dock: [], hidden: [], custom: {} },
  reader: { theme: 'paper', fontSize: 18, lineHeight: 1.9, warm: 0, font: 'serif', tap: true },
  square: { autoTranslate: false, foreign: 'some', batch: 'medium', notify: { like: true, repost: true, reply: true, quote: true, follow: true, dm: true }, notifyFollowingOnly: false, fontSize: 14.5 },
};

/** 把 #rrggbb + 透明度(0–100) 转成 rgba。 */
export function rgba(hex: string, transparency: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1]!, 16) : 0;
  const alpha = Math.max(0, Math.min(1, 1 - transparency / 100));
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** 气泡与聊天背景的一键样式（只换聊天相关的颜色和形状，不换整套主题） */
export const CHAT_PRESETS: { label: string; apply: Partial<Theme> }[] = [
  { label: '墨蓝', apply: { mine: { bg: '#3d4b5c', transparency: 0, text: '#ffffff' }, other: { bg: '#ffffff', transparency: 0, text: '#1f2328' }, bubbleRadius: 18, chatBgColor: '#f4f2ee', showAvatars: false } },
  { label: '苹果蓝', apply: { mine: { bg: '#0a84ff', transparency: 0, text: '#ffffff' }, other: { bg: '#e9e9eb', transparency: 0, text: '#111111' }, bubbleRadius: 18, chatBgColor: '#ffffff', showAvatars: false } },
  { label: '经典绿', apply: { mine: { bg: '#95ec69', transparency: 0, text: '#111111' }, other: { bg: '#ffffff', transparency: 0, text: '#111111' }, bubbleRadius: 6, chatBgColor: '#ededed', showAvatars: true } },
  { label: '鼠尾草', apply: { mine: { bg: '#8e9a88', transparency: 0, text: '#ffffff' }, other: { bg: '#f7f4ef', transparency: 0, text: '#3b3733' }, bubbleRadius: 16, chatBgColor: '#ebe6df', showAvatars: true } },
  { label: '豆沙', apply: { mine: { bg: '#b98f8a', transparency: 0, text: '#ffffff' }, other: { bg: '#faf6f3', transparency: 0, text: '#433836' }, bubbleRadius: 20, chatBgColor: '#efe5e1', showAvatars: true } },
  { label: '雾蓝', apply: { mine: { bg: '#8a9bb0', transparency: 0, text: '#ffffff' }, other: { bg: '#f5f6f8', transparency: 0, text: '#2f3640' }, bubbleRadius: 14, chatBgColor: '#e7eaee', showAvatars: false } },
  { label: '奶茶', apply: { mine: { bg: '#d9c3a5', transparency: 0, text: '#3d2f22' }, other: { bg: '#fffaf3', transparency: 0, text: '#4a3f35' }, bubbleRadius: 22, chatBgColor: '#f3ebe0', showAvatars: true } },
  { label: '樱粉', apply: { mine: { bg: '#f2b8c6', transparency: 0, text: '#4a2630' }, other: { bg: '#ffffff', transparency: 0, text: '#3a2b30' }, bubbleRadius: 22, chatBgColor: '#fbf0f2', showAvatars: true } },
  { label: '黑金', apply: { mine: { bg: '#c8a86b', transparency: 0, text: '#17130c' }, other: { bg: '#1f1f22', transparency: 0, text: '#ece6da' }, bubbleRadius: 16, chatBgColor: '#0e0e10', showAvatars: false } },
  { label: '夜间', apply: { mine: { bg: '#3a3a3c', transparency: 0, text: '#ffffff' }, other: { bg: '#1c1c1e', transparency: 0, text: '#e5e5ea' }, bubbleRadius: 18, chatBgColor: '#000000', showAvatars: false } },
  { label: '玻璃', apply: { mine: { bg: '#ffffff', transparency: 35, text: '#1f2328' }, other: { bg: '#ffffff', transparency: 60, text: '#1f2328' }, bubbleRadius: 20, chatBgTransparency: 100, showAvatars: false } },
  { label: '方正', apply: { mine: { bg: '#2f3640', transparency: 0, text: '#ffffff' }, other: { bg: '#ffffff', transparency: 0, text: '#2f3640' }, bubbleRadius: 4, chatBgColor: '#f1f1f1', showAvatars: true } },
];

export const ACCENTS = ['#3d4b5c', '#7f8c7a', '#c8a86b', '#b98f8a', '#8a9bb0', '#0a84ff', '#07c160'];
/** 内置装扮方案：一键换上整套（主题 + 手机壳 + 公仔） */
export const OUTFIT_PRESETS: { name: string; theme: Partial<Theme> }[] = [
  { name: '垂耳小狗', theme: { ...FAMILIES[0]!.apply, caseStyle: 'plush', caseColor: '#f4f1ea', caseThickness: 20, caseCharacter: 'dog', caseEars: 'dog', earScale: 1, plushHead: false, plushTail: false, charm: 'none' } },
  { name: '奶油小熊', theme: { ...FAMILIES[0]!.apply, caseStyle: 'plush', caseColor: '#ead8c2', caseThickness: 20, caseCharacter: 'bear', caseEars: 'bear', earScale: 1, plushHead: false, plushTail: true, charm: 'none' } },
  { name: '果冻兔', theme: { ...FAMILIES[1]!.apply, caseStyle: 'jelly', caseColor: '#f2c4cf', caseThickness: 18, caseCharacter: 'bunny', caseEars: 'bunny', earScale: 1, plushHead: false, plushTail: false, charm: 'none' } },
  { name: '熊猫', theme: { ...FAMILIES[0]!.apply, caseStyle: 'plush', caseColor: '#f7f6f3', caseThickness: 20, caseCharacter: 'panda', caseEars: 'bear', earScale: 0.9, plushHead: false, plushTail: false, charm: 'none' } },
  { name: '小青蛙', theme: { ...FAMILIES[1]!.apply, caseStyle: 'jelly', caseColor: '#b9d39a', caseThickness: 18, caseCharacter: 'frog', caseEars: 'frog', earScale: 1, plushHead: false, plushTail: false, charm: 'none' } },
  { name: '小羊', theme: { ...FAMILIES[1]!.apply, caseStyle: 'plush', caseColor: '#f3ede2', caseThickness: 20, caseCharacter: 'sheep', caseEars: 'sheep', earScale: 1, plushHead: false, plushTail: true, charm: 'none' } },
  { name: '灰猫', theme: { ...FAMILIES[1]!.apply, caseStyle: 'plush', caseColor: '#b8bcc4', caseThickness: 20, caseCharacter: 'cat', caseEars: 'cat', earScale: 1, plushHead: false, plushTail: true, charm: 'none' } },
  { name: '黑金皮革', theme: { ...FAMILIES[2]!.apply, caseCharacter: 'none', caseEars: 'none', plushHead: false, plushTail: false } },
];

/** 把 0.20 的单套“备用 API”迁移成配置列表 */
export function normalizeApi(api: ApiSettings): ApiSettings {
  api.profiles ??= [];
  api.use ??= { update: 'main', square: 'main', shop: 'main', people: 'main', live: 'main' };
  api.use.live ??= 'main';
  if (api.url && !api.profiles.length) {
    api.profiles.push({ id: 'p_old', name: '备用 API', url: api.url, key: api.key ?? '', model: api.model ?? '', models: api.model ? [api.model] : [] });
    for (const k of Object.keys(api.use) as ApiFeatureKey[]) if ((api.use[k] as string) === 'alt') api.use[k] = 'p_old';
  }
  delete api.url;
  delete api.key;
  delete api.model;
  for (const k of Object.keys(api.use) as ApiFeatureKey[]) if (api.use[k] !== 'main' && !api.profiles.some(p => p.id === api.use[k])) api.use[k] = 'main';
  return api;
}
