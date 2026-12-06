/** 用户设置与外观（存在扩展设置里，按酒馆用户隔离；不随剧情回退）。 */

export interface BubbleStyle {
  bg: string;
  /** 透明度 0–100，0 = 不透明 */
  transparency: number;
  text: string;
}

/** 整套主题：决定界面底色、图标、启动按钮的风格 */
export type Family = 'porcelain' | 'morandi' | 'noir';

export interface Theme {
  family: Family;
  caseColor: string;
  caseTransparency: number;
  /** 壳厚度 px */
  caseThickness: number;
  caseStyle: 'none' | 'solid' | 'frosted' | 'clear' | 'plush' | 'jelly' | 'leather' | 'fabric';
  /** 机身（金属边框与按键）颜色 */
  bodyColor: string;
  caseEars: 'none' | 'bear' | 'cat' | 'bunny';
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
  lockScreen: boolean;
  banners: boolean;
  pos: { x: number; y: number } | null;
  /** 收起后：decor = 缩小成锁屏摆件；icon = 小图标 */
  idle: 'decor' | 'icon';
  decorPos: { x: number; y: number } | null;
  decorScale: number;
  launcherPos: { x: number; y: number } | null;
  recentColors: string[];
  /** 单个会话的背景图：键为 聊天|会话 */
  convBgs: Record<string, string>;
  /** 0 = 自动适配窗口高度 */
  scale: number;
  enterToSend: boolean;
  autoReply: boolean;
  autoUpdate: 'off' | 'smart' | 'mention' | 'always';
  /** 智能模式下最多隔几轮检查一次 */
  updateEvery: number;
  inject: boolean;
  injectDepth: number;
  verifySave: boolean;
  receipts: boolean;
  /** 玩家上传的表情：图片在本机素材库，含义发给模型 */
  stickers: { id: string; meaning: string }[];
  /** MVU 变量路径（留空 = 自动找） */
  mvuTimePath: string;
  mvuPlacePath: string;
  mvuWeatherPath: string;
  /** 日历显示现实节日（含农历） */
  festivals: boolean;
  /** 外观版本：旧版配色升级时整体换成新主题 */
  themeRev: number;
  theme: Theme;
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
];

export const BODY_COLORS = ['#d6d0c6', '#c9c4bd', '#b7aca2', '#8f8a84', '#3a332a', '#2b2b2d'];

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
];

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
  datingApp: false,
  lockScreen: true,
  banners: true,
  pos: null,
  idle: 'decor',
  decorPos: null,
  decorScale: 0.32,
  launcherPos: null,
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
  mvuTimePath: '',
  mvuPlacePath: '',
  mvuWeatherPath: '',
  festivals: true,
  themeRev: 2,
  theme: DEFAULT_THEME,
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