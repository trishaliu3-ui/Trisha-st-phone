/**
 * 控制中心（任务 3.8）：从状态栏右边往下拉（电脑上点状态栏右边）。
 * 左边仍是通知中心。这里只放纯逻辑：点在哪一边、面板上有哪些开关、各显示什么。
 */

export type StatusZone = 'notices' | 'controls';

/** 状态栏右边这一段（信号、电池那边）算控制中心，和真手机一样 */
export const CONTROL_ZONE = 0.4;

/** 点 / 划在状态栏的哪一边。宽度不对时一律当通知中心（保持老习惯） */
export function statusZone(x: number, left: number, width: number): StatusZone {
  if (!(width > 0) || !Number.isFinite(x)) return 'notices';
  return x - left >= width * (1 - CONTROL_ZONE) ? 'controls' : 'notices';
}

export type TileId = 'airplane' | 'dnd' | 'silent' | 'dark' | 'fold' | 'rotate' | 'mode' | 'extract' | 'refresh';

export interface Tile {
  id: TileId;
  label: string;
  /** 开关下面的一小行：现在是什么状态 */
  sub: string;
  /** 开关类有 on；按钮类没有 */
  on?: boolean;
  hint: string;
  /** 现在点不了（比如没打开聊天） */
  disabled?: boolean;
}

export interface CcInput {
  airplane: boolean;
  /** 勿扰：人物暂停主动找你，回复照常 */
  dnd: boolean;
  /** 静音：来电不响铃（音乐照放） */
  silent: boolean;
  dark: boolean;
  /** 电脑上：手机现在是不是合着；手机浏览器里没法展开时为 null */
  folded: boolean | null;
  /** 手机浏览器里：转屏锁定开着没有；电脑上没有这个开关，为 null */
  rotateLock?: boolean | null;
  /** 有没有打开聊天（没打开时更新、刷新点不了） */
  hasChat: boolean;
  /** 刷新还要等几秒（0 = 现在能点） */
  refreshWait: number;
  /** 正在从正文更新 */
  busy: boolean;
  /** 只玩手机（6.5）：没有正文，不显示“从正文更新” */
  phoneOnly?: boolean;
}

export function ccTiles(i: CcInput): Tile[] {
  const out: Tile[] = [
    { id: 'airplane', label: '飞行模式', on: i.airplane, sub: i.airplane ? '已暂停自动调用' : '关', hint: '暂停所有自动调用模型（正文后的更新、自动回复、广场反应、约会回复）；你手动点的照常' },
    { id: 'dnd', label: '勿扰', on: i.dnd, sub: i.airplane ? '飞行模式下都暂停了' : i.dnd ? '人物不主动找你' : '关', hint: '人物暂停主动找你（不主动发消息、发圈、打电话）；你发的消息照常回，正文里写了的手机上的事照常记；不响铃、不响提示音' },
    { id: 'silent', label: '静音', on: i.silent, sub: i.silent ? '来电不响铃' : '关', hint: '来电和提示音都不响；音乐照放，横幅照常' },
    { id: 'dark', label: i.dark ? '深色' : '浅色', on: i.dark, sub: i.dark ? '点一下换浅色' : '点一下换深色', hint: '换手机的深色 / 浅色（只改深浅，主题和壁纸不变）' },
  ];
  if (i.folded !== null) out.push({ id: 'fold', label: i.folded ? '展开' : '合上', sub: i.folded ? '现在是外屏' : '现在是内屏', hint: '展开成两栏的内屏，或合上用外屏' });
  if (i.rotateLock !== null && i.rotateLock !== undefined) out.push({ id: 'rotate', label: '竖屏锁定', on: i.rotateLock, sub: i.rotateLock ? '横过来也是竖屏排版' : '关', hint: '手机横过来时也保持竖屏的单栏排版（不换成两栏的内屏）' });
  out.push({ id: 'mode', label: '只玩手机', on: !!i.phoneOnly, sub: i.phoneOnly ? '时间靠手机推进' : '现在联动正文', hint: '不写正文、只玩小手机：剧情时间用下面的“让时间过去”推进，人物按作息主动找你；存档是同一份，随时能切回联动正文' });
  if (!i.phoneOnly) out.push({ id: 'extract', label: '从正文更新', sub: i.busy ? '正在更新…' : i.hasChat ? '读最新一段正文' : '先打开一个聊天', disabled: !i.hasChat || i.busy, hint: '自动更新没触发、或者漏了：从最新一段正文里提取手机上的动作（发消息、发圈、发帖……），人物不主动' });
  out.push({ id: 'refresh', label: '全部刷新', sub: !i.hasChat ? '先打开一个聊天' : i.refreshWait > 0 ? `${Math.ceil(i.refreshWait / 1000)} 秒后能再刷` : '大家看看要不要找你', disabled: !i.hasChat || i.refreshWait > 0, hint: '一次请求：让所有联系人看看要不要发消息、发朋友圈、打电话或写信' });
  return out;
}

export interface NowPlaying {
  title: string;
  artist?: string;
  playing: boolean;
  canToggle: boolean;
  canNext: boolean;
}

/** 正在播放卡片上的两行字；没在放歌时给一句空状态 */
export function nowPlayingText(m: NowPlaying | null): { title: string; sub: string } {
  if (!m) return { title: '没有在放歌', sub: '去音乐里挑一首' };
  const sub = [m.artist?.trim(), m.playing ? '正在播放' : '已暂停'].filter(Boolean).join(' · ');
  return { title: m.title.trim() || '未命名的歌', sub: m.canToggle ? sub : `${sub}（链接里的歌在音乐里控制）` };
}

/**
 * 正文后的自动更新这次按哪种方式走：
 * 飞行模式全停；勿扰时只记正文里写了的手机动作、人物不主动（和“只看不动”同一种），原来关着的仍关着。
 */
export function updateModeOf<M extends string>(s: { airplane?: boolean; dnd?: boolean; autoUpdate: M }): M | 'off' | 'extract' {
  if (s.airplane) return 'off';
  if (s.dnd && s.autoUpdate !== 'off') return 'extract';
  return s.autoUpdate;
}

/** 亮度、音量这类 0–100 的值：没设过用默认，超出范围夹回来 */
export function level(v: unknown, min: number, def: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : def;
  return Math.round(Math.min(100, Math.max(min, n)));
}

/** 亮度最低调到三成，免得调成全黑找不回来 */
export const MIN_BRIGHTNESS = 30;

/** 亮度 → 盖在屏幕上那层黑的透明度（100 = 不盖） */
export function dimOpacity(brightness: unknown): number {
  const b = level(brightness, MIN_BRIGHTNESS, 100);
  return Math.round((1 - b / 100) * 100) / 100;
}
