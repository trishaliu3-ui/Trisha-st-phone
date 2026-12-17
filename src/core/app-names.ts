// 0.50（任务 3.3）：App 的叫法。
// 1. 世界书里写了这个世界的 App 叫什么（“这里的社交平台叫「回音」”），就用世界书的；
// 2. 没写的，按世界观（欧美 / 古代架空）给一套建议；
// 3. 你手动改的名字永远优先。
// 改过的名字要跟着走到图标、标题、通知、设置，还有交给正文和更新器的内容（正文用你的叫法写，更新器认得出来）。
import { WORLD_NAMES, type WorldKind } from './world-style.ts';

/** 每个 App 的默认名字（主屏幕 APPS 用的就是这些） */
export const DEFAULT_APP_NAMES: Record<string, string> = {
  phone: '电话', messages: '消息', square: '回声广场', shop: '好物', settings: '设置', wallet: '钱包', calendar: '日程', weather: '晴雨', reader: '书房',
  photos: '相册', favorites: '拾光', notes: '便签', search: '搜索', mail: '信笺', games: '游园会', music: '声波', dating: '心动',
};

/** 从设置里的自定义名字列出所有 App（给不在界面层的代码用：交给正文、判断正文提到手机） */
export function namedApps(custom: Record<string, { name?: string } | undefined> | undefined): { id: string; name: string; defaultName: string }[] {
  return Object.entries(DEFAULT_APP_NAMES).map(([id, d]) => ({ id, defaultName: d, name: custom?.[id]?.name || d }));
}

/** 每个 App 在世界书里可能被怎么描述（用来认“××叫「X」”说的是哪个 App） */
export const APP_KIND_WORDS: Record<string, RegExp> = {
  messages: /聊天软件|聊天工具|通讯软件|通讯工具|即时通讯|聊天App|聊天APP|社交软件|messaging/i,
  square: /社交平台|社交媒体|论坛|广场|微博类|公开平台|social media|forum/i,
  shop: /购物软件|购物平台|购物App|网购平台|电商平台|电商|商城|shopping/i,
  mail: /邮箱|邮件|信件|书信|e-?mail/i,
  dating: /约会软件|交友软件|约会App|交友App|相亲软件|dating/i,
  music: /音乐软件|音乐App|音乐平台|听歌软件|music/i,
  reader: /阅读软件|小说软件|阅读App|看书软件|小说平台/,
  phone: /通话软件|电话App/,
  wallet: /支付软件|支付App|钱包|支付平台|payment/i,
  calendar: /日历|日程/,
  weather: /天气软件|天气App/,
  photos: /相册/,
  notes: /便签|备忘录/,
  favorites: /收藏夹/,
  games: /游戏平台|小游戏/,
  search: /搜索引擎|搜索软件/,
};

/** 名字本身：2–8 个字（中文、英文、数字、·），不含句读 */
const NAME = '([A-Za-z0-9\\u4e00-\\u9fa5·&\' ]{1,12}?)';
const OPEN = '[「“"『《]';
const CLOSE = '[」”"』》]';

function clean(n: string): string | null {
  const t = n.trim();
  if (t.length < 2 || t.length > 8) return null;
  if (/^(一个|一款|这个|那个|我们|他们|她们|大家|手机|软件|平台|App|APP)$/i.test(t)) return null;
  return t;
}

/**
 * 从世界书 / 角色卡文字里找 App 的名字。只认写得明确的两种说法：
 * - “社交平台叫「回音」”“聊天软件：鸽信”“邮箱名为《云笺》”（先说是什么，再说名字）
 * - “「回音」是这里最火的社交平台”“《鸽信》（聊天软件）”（名字带引号或书名号，后面紧跟是什么）
 * 一个 App 只取第一次出现的名字。
 */
export function loreAppNames(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!text) return out;
  for (const [id, words] of Object.entries(APP_KIND_WORDS)) {
    const w = words.source;
    const flags = words.flags.includes('i') ? 'i' : '';
    const link = '(?:名为|名叫|名字叫|名字是|叫做|叫作|称为|叫|是|为|：|:)';
    // 先说是什么再说名字：带引号的名字可以直接跟在后面（“社交平台「回音」”），不带引号的要有“叫 / 是 / ：”
    const before = new RegExp(`(?:${w})(?:App|APP|app|软件|平台)?\\s*(?:${link}\\s*)?${OPEN}${NAME}${CLOSE}|(?:${w})(?:App|APP|app|软件|平台)?\\s*${link}\\s*([A-Za-z][A-Za-z0-9]{1,11}|[\\u4e00-\\u9fa5]{2,4})(?=[，。,.;；、\\s）)]|$)`, flags);
    // 名字带引号在前，紧跟着说是什么：“「回音」是这里最火的社交平台”“《鸽信》（聊天软件）”
    const after = new RegExp(`${OPEN}${NAME}${CLOSE}\\s*(?:[（(]|是|为|，|,)[^。，,.\\n]{0,8}?(?:${w})`, flags);
    const m1 = text.match(before);
    const n1 = m1 ? clean(m1[1] ?? m1[2] ?? '') : null;
    if (n1) {
      out[id] = n1;
      continue;
    }
    const m2 = text.match(after);
    const n2 = m2 ? clean(m2[1] ?? '') : null;
    if (n2) out[id] = n2;
  }
  // 同一个名字被两个 App 认走了（比如“社交软件”同时像消息和广场）：只留第一个
  const seen = new Set<string>();
  for (const id of Object.keys(out)) {
    if (seen.has(out[id]!)) delete out[id];
    else seen.add(out[id]!);
  }
  return out;
}

/** 给某个 App 的建议名字：世界书写了的优先，其次按世界观。和默认名字一样的不算建议。 */
export function suggestedName(id: string, defaultName: string, lore: Record<string, string>, world: WorldKind): { name: string; from: 'lore' | 'world' } | null {
  const fromLore = lore[id];
  if (fromLore && fromLore !== defaultName) return { name: fromLore, from: 'lore' };
  const fromWorld = world === 'modern' ? undefined : WORLD_NAMES[world][id];
  if (fromWorld && fromWorld !== defaultName) return { name: fromWorld, from: 'world' };
  return null;
}

/** 这个 App 是做什么的（交给正文和更新器时说明，免得改了名就认不出来） */
export const APP_ROLE: Record<string, string> = {
  phone: '打电话',
  messages: '聊天（私聊、群聊、朋友圈）',
  square: '公开社交平台（广场）',
  shop: '网购（好物）',
  wallet: '钱包',
  calendar: '日历',
  weather: '天气',
  reader: '看小说',
  photos: '相册',
  favorites: '收藏',
  notes: '便签',
  search: '搜索',
  mail: '信件和邮件（信笺）',
  games: '小游戏（游园会）',
  music: '听歌（声波）',
  dating: '匿名约会软件（心动）',
};

/**
 * 改过名字的 App 列成一行，交给正文和正文后的更新：
 * “这部手机上的 App 叫法：「Feed」是公开社交平台（广场），「Shop」是网购（好物）。写到时用这些名字。”
 * 没改过名字时返回空串（提示词不变）。
 */
export function appNamesLine(apps: { id: string; name: string; defaultName: string }[]): string {
  const changed = apps.filter(a => a.name && a.name !== a.defaultName && APP_ROLE[a.id]);
  if (!changed.length) return '';
  return `这部手机上的 App 叫法：${changed.map(a => `「${a.name}」是${APP_ROLE[a.id]}`).join('，')}。写到时用这些名字。`;
}

/** 改过的名字做成一个正则片段，加进“正文提到手机才更新”的判断。没改过返回 null。 */
export function appNamesPattern(apps: { name: string; defaultName: string }[]): RegExp | null {
  const names = apps.filter(a => a.name && a.name !== a.defaultName && a.name.length >= 2).map(a => a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return names.length ? new RegExp(names.join('|'), 'i') : null;
}
