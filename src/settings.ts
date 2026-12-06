/** 用户设置与外观（存在扩展设置里，按酒馆用户隔离；不随剧情回退）。 */

export interface BubbleStyle {
  bg: string;
  /** 透明度 0–100，0 = 不透明 */
  transparency: number;
  text: string;
}

export interface Theme {
  caseColor: string;
  caseTransparency: number;
  /** 壳厚度 px */
  caseThickness: number;
  caseStyle: 'none' | 'solid' | 'frosted' | 'clear' | 'plush' | 'jelly';
  /** 机身（金属边框与按键）颜色 */
  bodyColor: string;
  caseEars: 'none' | 'bear' | 'cat' | 'bunny';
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
  { label: '晨雾', value: 'linear-gradient(160deg, #a8c0ff 0%, #f6d5f7 100%)' },
  { label: '奶白', value: 'linear-gradient(160deg, #fdfbfb 0%, #ebedee 100%)' },
  { label: '莫兰迪', value: 'linear-gradient(160deg, #c9b8a8 0%, #8e9aaf 100%)' },
  { label: '暮色', value: 'linear-gradient(160deg, #2c3e50 0%, #4ca1af 100%)' },
  { label: '深夜', value: 'linear-gradient(160deg, #0f2027 0%, #203a43 50%, #2c5364 100%)' },
];

export const BODY_COLORS = ['#d8d2c8', '#2c2c2e', '#e9e4f5', '#cfe0f2', '#f3d9d9', '#c9d6c2'];

export const CASE_COLORS = ['#f4efe9', '#e8d5d0', '#c7d3c0', '#b8c5d6', '#2b2b2e', '#d9c3e6'];

export const DEFAULT_THEME: Theme = {
  caseColor: '#f4efe9',
  caseTransparency: 0,
  caseThickness: 12,
  caseStyle: 'solid',
  bodyColor: '#d8d2c8',
  caseEars: 'none',
  charm: 'none',
  charmColor: '#ff8fab',
  wallpaper: WALLPAPERS[0]!.value,
  mine: { bg: '#34c759', transparency: 0, text: '#ffffff' },
  other: { bg: '#e9e9eb', transparency: 0, text: '#111111' },
  bubbleRadius: 18,
  bubbleFontSize: 15,
  bubbleMaxWidth: 72,
  bubblePadding: 9,
  font: FONTS[0]!.value,
  dark: false,
  chatBgColor: '#ffffff',
  chatBgTransparency: 0,
  chatBgImage: null,
  chatBgDim: 0,
  mineImage: null,
  otherImage: null,
  bubbleSlice: 16,
  bubbleImageRepeat: false,
  showAvatars: false,
  accent: '#007aff',
  money: '#ff9500',
};

export const DEFAULT_SETTINGS: Settings = {
  visible: false,
  folded: true,
  split: false,
  datingApp: false,
  lockScreen: true,
  banners: true,
  pos: null,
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
  theme: DEFAULT_THEME,
};

/** 把 #rrggbb + 透明度(0–100) 转成 rgba。 */
export function rgba(hex: string, transparency: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1]!, 16) : 0;
  const alpha = Math.max(0, Math.min(1, 1 - transparency / 100));
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** 气泡与聊天背景的预设样式 */
export const CHAT_PRESETS: { label: string; apply: Partial<Theme> }[] = [
  {
    label: 'iOS 风格',
    apply: { mine: { bg: '#34c759', transparency: 0, text: '#ffffff' }, other: { bg: '#e9e9eb', transparency: 0, text: '#111111' }, bubbleRadius: 18, chatBgColor: '#ffffff', showAvatars: false, accent: '#007aff', money: '#ff9500' },
  },
  {
    label: '常见聊天软件风格',
    apply: { mine: { bg: '#95ec69', transparency: 0, text: '#111111' }, other: { bg: '#ffffff', transparency: 0, text: '#111111' }, bubbleRadius: 6, chatBgColor: '#ededed', showAvatars: true, accent: '#07c160', money: '#fa9d3b' },
  },
];

export const ACCENTS = ['#007aff', '#34c759', '#07c160', '#ff2d55', '#af52de', '#ff9500', '#5856d6'];
