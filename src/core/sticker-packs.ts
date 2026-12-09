/** 表情商店的表情清单和下载地址（Fluent Emoji 3D：MIT；OpenMoji：CC BY-SA 4.0） */
export interface Item {
  e: string;
  meaning: string;
  /** Fluent Emoji 仓库里的文件夹名 */
  en: string;
  /** 手势类有肤色，用 Default */
  tone?: boolean;
}

export interface Pack {
  id: string;
  name: string;
  desc: string;
  items: Item[];
}

const FACES: Item[] = [
  { e: '😊', meaning: '开心', en: 'Smiling face with smiling eyes' },
  { e: '😂', meaning: '笑哭', en: 'Face with tears of joy' },
  { e: '🤣', meaning: '笑死', en: 'Rolling on the floor laughing' },
  { e: '😍', meaning: '喜欢', en: 'Smiling face with heart-eyes' },
  { e: '😘', meaning: '亲亲', en: 'Face blowing a kiss' },
  { e: '😳', meaning: '害羞', en: 'Flushed face' },
  { e: '😉', meaning: '眨眼', en: 'Winking face' },
  { e: '😏', meaning: '得意', en: 'Smirking face' },
  { e: '😎', meaning: '酷', en: 'Smiling face with sunglasses' },
  { e: '🥺', meaning: '委屈', en: 'Pleading face' },
  { e: '🥹', meaning: '感动', en: 'Face holding back tears' },
  { e: '😭', meaning: '大哭', en: 'Loudly crying face' },
  { e: '😠', meaning: '生气', en: 'Angry face' },
  { e: '😤', meaning: '哼', en: 'Face with steam from nose' },
  { e: '😑', meaning: '无语', en: 'Expressionless face' },
  { e: '🙄', meaning: '翻白眼', en: 'Face with rolling eyes' },
  { e: '🤔', meaning: '疑惑', en: 'Thinking face' },
  { e: '😮', meaning: '惊讶', en: 'Face with open mouth' },
  { e: '😱', meaning: '震惊', en: 'Face screaming in fear' },
  { e: '😅', meaning: '尴尬', en: 'Grinning face with sweat' },
  { e: '😓', meaning: '冷汗', en: 'Downcast face with sweat' },
  { e: '😪', meaning: '困了', en: 'Sleepy face' },
  { e: '😴', meaning: '睡着了', en: 'Sleeping face' },
  { e: '🤗', meaning: '抱抱', en: 'Smiling face with open hands' },
  { e: '🤫', meaning: '嘘', en: 'Shushing face' },
  { e: '🫣', meaning: '偷看', en: 'Face with peeking eye' },
  { e: '🫠', meaning: '融化', en: 'Melting face' },
  { e: '😶', meaning: '沉默', en: 'Face without mouth' },
  { e: '🥴', meaning: '晕乎乎', en: 'Woozy face' },
  { e: '🤮', meaning: '吐了', en: 'Face vomiting' },
  { e: '😮‍💨', meaning: '叹气', en: 'Face exhaling' },
  { e: '😈', meaning: '坏笑', en: 'Smiling face with horns' },
];

const THINGS: Item[] = [
  { e: '👍', meaning: '点赞', en: 'Thumbs up', tone: true },
  { e: '👌', meaning: '好的', en: 'OK hand', tone: true },
  { e: '🙏', meaning: '拜托', en: 'Folded hands', tone: true },
  { e: '👏', meaning: '鼓掌', en: 'Clapping hands', tone: true },
  { e: '💪', meaning: '加油', en: 'Flexed biceps', tone: true },
  { e: '🫶', meaning: '比心', en: 'Heart hands', tone: true },
  { e: '👋', meaning: '再见', en: 'Waving hand', tone: true },
  { e: '❤️', meaning: '爱心', en: 'Red heart' },
  { e: '💔', meaning: '心碎', en: 'Broken heart' },
  { e: '🎉', meaning: '庆祝', en: 'Party popper' },
  { e: '🎁', meaning: '礼物', en: 'Wrapped gift' },
  { e: '🌹', meaning: '送花', en: 'Rose' },
  { e: '🌙', meaning: '晚安', en: 'Crescent moon' },
  { e: '☀️', meaning: '早安', en: 'Sun' },
  { e: '🐶', meaning: '狗头', en: 'Dog face' },
  { e: '🐱', meaning: '猫猫', en: 'Cat face' },
  { e: '🍉', meaning: '吃瓜', en: 'Watermelon' },
  { e: '🐟', meaning: '摸鱼', en: 'Fish' },
  { e: '🍻', meaning: '干杯', en: 'Clinking beer mugs' },
  { e: '☕', meaning: '喝咖啡', en: 'Hot beverage' },
];

export const PACKS: Pack[] = [
  { id: 'faces', name: '常用表情', desc: `${FACES.length} 个：开心、委屈、无语、翻白眼、抱抱……`, items: FACES },
  { id: 'things', name: '手势和小物', desc: `${THINGS.length} 个：点赞、拜托、比心、狗头、吃瓜……`, items: THINGS },
];

export type StickerStyle = 'fluent' | 'openmoji';

export const STYLE_INFO: Record<StickerStyle, { name: string; credit: string; license: string }> = {
  fluent: { name: '立体（Fluent Emoji 3D）', credit: 'Fluent Emoji · Microsoft', license: 'MIT 许可' },
  openmoji: { name: '扁平（OpenMoji）', credit: 'OpenMoji – the open-source emoji and icon project', license: 'CC BY-SA 4.0' },
};

const cps = (e: string, keepFe0f: boolean) => [...e].map(c => c.codePointAt(0)!.toString(16)).filter(x => keepFe0f || x !== 'fe0f');

/** 每个表情可以试的地址（按顺序） */
export function itemUrls(it: Item, style: StickerStyle): string[] {
  if (style === 'fluent') {
    const file = it.en.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const folder = encodeURIComponent(it.en);
    const gh = it.tone ? `assets/${folder}/Default/3D/${file}_3d_default.png` : `assets/${folder}/3D/${file}_3d.png`;
    const hex = cps(it.e, false).join('-');
    const hexFull = cps(it.e, true).join('-');
    return [
      `https://registry.npmmirror.com/@lobehub/fluent-emoji-3d/latest/files/assets/${hex}.webp`,
      ...(hexFull !== hex ? [`https://registry.npmmirror.com/@lobehub/fluent-emoji-3d/latest/files/assets/${hexFull}.webp`] : []),
      `https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/${gh}`,
      `https://cdn.jsdelivr.net/gh/microsoft/fluentui-emoji@main/${gh}`,
      `https://fastly.jsdelivr.net/npm/@lobehub/fluent-emoji-3d/assets/${hex}.webp`,
    ];
  }
  const a = cps(it.e, false).join('-').toUpperCase();
  const b = cps(it.e, true).join('-').toUpperCase();
  const names = [...new Set([a, b])];
  return names.flatMap(n => [
    `https://registry.npmmirror.com/openmoji/latest/files/color/svg/${n}.svg`,
    `https://cdn.jsdelivr.net/npm/openmoji@15.1.0/color/svg/${n}.svg`,
    `https://fastly.jsdelivr.net/npm/openmoji@15.1.0/color/svg/${n}.svg`,
    `https://raw.githubusercontent.com/hfg-gmuend/openmoji/master/color/svg/${n}.svg`,
  ]);
}


/** 文件名当含义：去掉扩展名、文件夹、前面的编号和下划线 */
export function meaningFromName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  return base
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/^[\d\s_\-.、]+/, '')
    .replace(/[_]+/g, ' ')
    .trim()
    .slice(0, 20);
}

/** 粘贴链接：一行一个，可以写“含义 链接” */
export function parseStickerLinks(text: string): { url: string; meaning: string }[] {
  return text
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => {
      const m = l.match(/(https?:\/\/\S+)/);
      if (!m) return null;
      const url = m[1]!;
      const before = l.slice(0, m.index).replace(/[：:，,\s]+$/, '').trim();
      return { url, meaning: (before || meaningFromName(decodeURIComponent(url.split('?')[0]!))).slice(0, 20) };
    })
    .filter((x): x is { url: string; meaning: string } => !!x);
}

