/**
 * 按世界观建议 App 的叫法：美式校园不太会叫“消息、回声广场”，古代世界也不会叫“好物”。
 * 只是建议（不用品牌名），你点了才改；改过的名字随时能恢复。
 */
export type WorldKind = 'modern' | 'western' | 'ancient';

export const WORLD_NAMES: Record<Exclude<WorldKind, 'modern'>, Record<string, string>> = {
  western: { messages: 'Messages', square: 'Feed', shop: 'Shop', mail: 'Mail', dating: 'Match' },
  ancient: { messages: '传书', square: '告示墙', shop: '集市', mail: '信笺', dating: '红线' },
};

export const WORLD_LABEL: Record<WorldKind, string> = { modern: '现代中文', western: '欧美', ancient: '古代 / 架空' };

/** 看世界观文字像哪种（数线索，最多的那种；都很少就当现代中文） */
export function guessWorld(text: string): WorldKind {
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const western = count(/美国|英国|伦敦|纽约|洛杉矶|加州|欧洲|寄宿学校|学院|Instagram|Snapchat|iMessage|推特|Twitter|ins\b|Facebook|WhatsApp|Mr\.|Ms\.|darling|honey/gi) + count(/[A-Za-z]{4,}/g) / 40;
  const ancient = count(/朝廷|皇上|陛下|殿下|王爷|江湖|宗门|修仙|仙尊|府邸|丫鬟|侍卫|公子|小姐|本宫|朕|京城|驿站|銀两|银两/g);
  if (ancient >= 3 && ancient >= western) return 'ancient';
  if (western >= 3) return 'western';
  return 'modern';
}
