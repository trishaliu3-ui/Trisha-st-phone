/**
 * 每次请求统一追加的“写法要求”：
 * 1. 基础写法要求（贴人设、不超雄、逻辑正确、像真人打字；可以改、可以关）
 * 2. {{user}} 从当前酒馆预设里勾选的条目（文风、破甲等，原样带上，插件不自己写这类内容）
 * 3. {{user}} 自己写的额外要求（全局 + 按功能）
 * 4. 额度档位对“人物主动程度”的提示（只给正文后更新）
 * 追加在 system 末尾，并提醒输出格式不变。
 */

export const STYLE_GUIDE = `写法要求（按重要程度排，前面的优先）：
1. 贴人设，不 OOC：每句话先问自己“这个人会这么说吗”。性格、身份、年龄、说话习惯、和{{user}}的关系都要对得上；冷淡的人不会突然热情，话少的人不会突然长篇大论，不熟的人不会突然亲昵。
2. 不超雄：不写控制、威胁、占有欲、命令对方、贬低别人来抬高{{user}}，除非人设和剧情明确就是这样，而且也要有分寸。
3. 逻辑正确：时间、地点、天气和前面对得上；人物只知道自己该知道的事；前后说法不矛盾；因果说得通，不凭空冒出没发生过的事。
4. 像真人在手机上打字：先回应对方刚说的那句；长短不固定，多数一两句，有时就一个字、一个表情；说具体的事，少说空的感受；每个人的打字习惯不一样，同一个人前后一致；不在消息里介绍自己、不替对方总结、不用“总之”“记得照顾好自己”收尾。
5. 网名、签名、简介、帖子像普通人随手填的，不要每个都有意境。`;

/** 写法方案：内置要求（可改）、预设条目、额外要求，可以存好几套 */
export interface WritingProfile {
  id: string;
  name: string;
  styleGuide: boolean;
  /** 空 = 用内置的 STYLE_GUIDE */
  guideText: string;
  presetPicks: string[];
  extraReq: string;
  extraReqBy: Record<string, string>;
}

export function defaultProfile(): WritingProfile {
  return { id: 'default', name: '默认', styleGuide: true, guideText: '', presetPicks: [], extraReq: '', extraReqBy: {} };
}

export interface PresetEntry {
  id: string;
  name: string;
  text: string;
  /** 看起来是格式、思维链、字数、状态栏之类（不建议带上） */
  risky: boolean;
}

const RISKY = /思维链|思考|cot\b|chain.?of.?thought|<think|thinking|格式|format|字数|word.?count|状态栏|status|选项|分支|输出|output|html|美化|前端|小剧场|摘要|summary|总结|变量|mvu|回复长度/i;

/** 去掉预设里的变量宏和注释（{{setvar}} {{getvar}} {{// …}} {{trim}}），不展开其他宏 */
export function cleanPresetText(t: string): string {
  return t
    .replace(/\{\{\/\/[\s\S]*?\}\}/g, '')
    .replace(/\{\{(?:setvar|addvar|incvar|decvar|setglobalvar|addglobalvar)::[\s\S]*?\}\}/gi, '')
    .replace(/\{\{(?:getvar|getglobalvar)::[^}]*\}\}/gi, '')
    .replace(/\{\{trim\}\}/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 酒馆 Chat Completion 预设的 prompts → 可选条目 */
export function presetEntries(prompts: unknown): PresetEntry[] {
  if (!Array.isArray(prompts)) return [];
  const out: PresetEntry[] = [];
  for (const p of prompts as Record<string, unknown>[]) {
    if (!p || p.marker) continue;
    const raw = typeof p.content === 'string' ? p.content : '';
    const text = cleanPresetText(raw);
    if (!text) continue;
    const name = String(p.name ?? p.identifier ?? '').trim() || text.slice(0, 16);
    const id = String(p.identifier ?? name);
    out.push({ id, name, text, risky: RISKY.test(name) || /<\/?(?:think|thinking|status|content|branches)>/i.test(text) });
  }
  return out;
}

export interface ExtraOpts {
  styleGuide: boolean;
  /** 自己改过的基础要求；空就用内置的 */
  guideText?: string;
  /** 已勾选的预设条目（已清理过、已展开宏） */
  preset: { name: string; text: string }[];
  extra: string;
  extraFeature: string;
  budget?: 'save' | 'normal' | 'lively';
  feature: string;
  /** 尺度分档（6.4）拼好的档位说明；保守时为空 */
  tier?: string;
}

const PRESET_LIMIT = 8000;

export function extraSystem(o: ExtraOpts): string {
  const parts: string[] = [];
  if (o.styleGuide && o.feature !== 'people') parts.push(o.guideText?.trim() || STYLE_GUIDE);
  if (o.preset.length) {
    let total = 0;
    const kept: string[] = [];
    for (const p of o.preset) {
      if (total + p.text.length > PRESET_LIMIT) break;
      kept.push(p.text);
      total += p.text.length;
    }
    if (kept.length) parts.push(`【{{user}} 的预设要求（来自酒馆预设，按其中的写作要求来）】\n${kept.join('\n\n')}`);
  }
  const extra = [o.extra.trim(), o.extraFeature.trim()].filter(Boolean).join('\n');
  if (extra) parts.push(`【{{user}} 的额外要求】\n${extra.slice(0, 3000)}`);
  if (o.tier?.trim()) parts.push(o.tier.trim());
  if (o.feature === 'update' && o.budget === 'save') parts.push('【这一轮的节奏】省着点：只在确实需要时才让人物主动做事，一轮最多一两件，没有就返回空的 proposals。');
  if (o.feature === 'update' && o.budget === 'lively') parts.push('【这一轮的节奏】热闹一些：人物可以更主动地发消息、发朋友圈、互相评论，但每件事仍要符合人设和关系，不要为了热闹硬凑。');
  if (!parts.length) return '';
  return `\n\n【二 · 文风】\n${parts.join('\n\n')}\n（这一层只影响写法和内容。共用规则、功能规则和输出格式不能因此改变。）`;
}
