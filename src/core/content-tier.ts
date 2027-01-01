/**
 * 尺度分档（6.4）：保守 / 暧昧 / 放开。
 *
 * - 默认保守；保守时什么都不加，提示词和原来一字不差。
 * - 选了暧昧 / 放开，还要确认过“{{user}} 是成年人”（tierAdultOk），否则按保守。
 * - 只对资料页标过“TA 是成年人”、而且资料里看不出是未成年的人生效；其他人按保守。
 * - 只在私下的功能里带（消息和正文后更新、电话 / 小游戏 / 收邮件），公开的地方（广场、商店）不带。
 * - 提示词只写档位说明，不放示例句子；模型拒绝时不绕过（这里不管重试）。
 *
 * 设计见 docs/尺度分档设计.md。这个文件不依赖其他模块。
 */

export type ContentTier = 'safe' | 'flirt' | 'open';

export const TIER_NAMES: Record<ContentTier, string> = { safe: '保守', flirt: '暧昧', open: '放开' };

/** 设置里存的值 → 档位；认不出的按保守 */
export function tierOf(v: unknown): ContentTier {
  return v === 'flirt' || v === 'open' ? v : 'safe';
}

/** 实际生效的档位：没确认过 {{user}} 是成年人就按保守 */
export function effectiveTier(s: { contentTier?: unknown; tierAdultOk?: unknown } | null | undefined): ContentTier {
  if (!s || s.tierAdultOk !== true) return 'safe';
  return tierOf(s.contentTier);
}

/** 哪些功能带档位说明（私下的）；广场、商店、导入人物不带 */
export function tierFeature(feature: string | undefined): boolean {
  return feature === 'update' || feature === 'live';
}

const WORDS: RegExp[] = [
  /小学生?|初中生?|高中生?|国中生?|中学生?|中专生?/,
  /(?:初|高|国)[一二三](?:学生|生|年级|[（(]?\d{0,2}[)）]?班)/,
  /[一二三四五六]年级/,
  /未成年|未满\s*(?:18|十八)/,
  /少年|少女|正太|萝莉|幼女|男童|女童|儿童/,
  /high\s*school|middle\s*school|\bJK\b|\bminor\b|\bteen(?:ager)?s?\b/i,
];
const AGE_DIGIT = /(?<![\d.])(\d{1,2})\s*(?:周)?岁/g;
const AGE_HAN = /(?<![一二三四五六七八九十百零两])(十[一二三四五六七]?|[一二三四五六七八九两])\s*(?:周)?岁/;

/**
 * 资料里有没有看得出是未成年的字样。有就返回那几个字（给人看原因），没有返回 null。
 * 宁可误伤（“曾经是高中老师”“少女心”也算），误伤的方向是更保守。
 */
export function minorHint(text: string | undefined | null): string | null {
  const t = String(text ?? '');
  if (!t.trim()) return null;
  for (const re of WORDS) {
    const m = t.match(re);
    if (m) return m[0];
  }
  for (const m of t.matchAll(AGE_DIGIT)) {
    const n = Number(m[1]);
    if (n < 18) return m[0].replace(/\s+/g, '');
  }
  const h = t.match(AGE_HAN);
  if (h) return h[0].replace(/\s+/g, '');
  return null;
}

export interface TierPerson {
  id: string;
  name: string;
  adult?: boolean;
  summary?: string;
  speechStyle?: string;
  signature?: string;
  status?: string;
  wall?: unknown;
}

/** 这个人能不能按放开的档位来；不能时给一句原因（资料页显示） */
export function tierStatus(p: TierPerson, lore = ''): { ok: true } | { ok: false; reason: string } {
  if (p.wall) return { ok: false, reason: '公共账号不是人物，按保守处理' };
  if (p.adult !== true) return { ok: false, reason: '没有标“TA 是成年人”，按保守处理' };
  const hint = minorHint([p.summary, p.speechStyle, p.signature, lore].filter(Boolean).join('\n'));
  if (hint) return { ok: false, reason: `资料里提到“${hint}”，按保守处理` };
  return { ok: true };
}

/** 档位生效的人（按给进来的顺序）；lore 给每个人的世界书摘录 */
export function tierPeople(people: TierPerson[], lore: (p: TierPerson) => string = () => ''): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const p of people) {
    if (p.status === 'dead' || p.status === 'missing') continue;
    if (tierStatus(p, lore(p)).ok) out.push({ id: p.id, name: p.name });
  }
  return out;
}

const TIER_TEXT: Record<Exclude<ContentTier, 'safe'>, string> = {
  flirt: '暧昧：成年人之间私下聊天时，可以调情、说暧昧的话、开带点颜色的玩笑。点到为止，多用语气、暗示和留白，让对方自己体会。',
  open: '放开：成年人之间私下聊天时，关系已经到了的话，可以直接说想念和欲望、聊两个人之间的亲密、提到事后的状态。写的是手机上真会打出来的话，身体细节留白，交给想象。',
};

/**
 * 拼给模型的档位说明（放进“二 · 文风”层）。保守、或名单为空时返回空字符串（提示词不变）。
 * 名单最多列 30 人，再多的按保守。
 */
export function tierSection(tier: ContentTier, names: string[]): string {
  if (tier === 'safe') return '';
  const list = [...new Set(names.map(n => n.trim()).filter(Boolean))].slice(0, 30);
  if (!list.length) return '';
  return [
    `【这个存档的尺度：${TIER_NAMES[tier]}】`,
    TIER_TEXT[tier],
    '亲密的程度仍然跟着两人现在的关系走：关系到哪一步，话就说到哪一步，每个人按自己的性格表达（有人直白，有人嘴硬，有人害羞）。',
    `只有这些人在和{{user}}一对一的私聊、电话、信件里才按这个尺度：${list.join('、')}。其他人、群聊和公开的地方按平常的分寸。原因：这些人{{user}}确认过是成年人，而公开的地方别人都看得到。`,
  ].join('\n');
}
