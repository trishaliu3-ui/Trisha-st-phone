/**
 * 6.6 表情回应里不依赖其他模块的部分：表情表、认表情、气泡角胶囊、给模型的标注和规则。
 * 单独放一个文件，context.ts 在模块加载时就要用到规则文字，避免循环引用时还没初始化。
 */
export interface ReactionDef {
  key: string;
  emoji: string;
  /** 给模型看的叫法 */
  label: string;
}

export const REACTIONS: readonly ReactionDef[] = [
  { key: 'heart', emoji: '❤️', label: '爱心' },
  { key: 'haha', emoji: '😂', label: '哈哈' },
  { key: 'like', emoji: '👍', label: '赞' },
  { key: 'what', emoji: '❓', label: '问号' },
  { key: 'sad', emoji: '😢', label: '难过' },
  { key: 'wow', emoji: '😮', label: '惊讶' },
];

/** 一批里人物最多点几个 */
export const REACTS_PER_BATCH = 3;

const ALIASES: Record<string, string> = {
  爱心: 'heart', 心: 'heart', 喜欢: 'heart', love: 'heart', '❤': 'heart', '♥': 'heart', '💗': 'heart', '💕': 'heart',
  哈哈: 'haha', 哈哈哈: 'haha', 笑: 'haha', 笑哭: 'haha', lol: 'haha', '🤣': 'haha',
  赞: 'like', 点赞: 'like', 好: 'like', ok: 'like', '👌': 'like',
  问号: 'what', '?': 'what', '？': 'what', 疑问: 'what', '❔': 'what', '🤔': 'what',
  难过: 'sad', 哭: 'sad', 伤心: 'sad', '😭': 'sad', '🥺': 'sad',
  惊讶: 'wow', 哇: 'wow', 震惊: 'wow', '😲': 'wow', '😯': 'wow', '!': 'wow', '！': 'wow',
};

/** 模型或界面给的表情（键、叫法、表情本身）→ 键；认不出是 null */
export function reactionKey(input: unknown): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  const t = raw.replace(/\uFE0F/g, '').toLowerCase();
  for (const r of REACTIONS) if (t === r.key || t === r.label || t === r.emoji.replace(/\uFE0F/g, '')) return r.key;
  return ALIASES[t] ?? ALIASES[raw] ?? null;
}

export function reactionDef(key: string): ReactionDef | undefined {
  return REACTIONS.find(r => r.key === key);
}

export interface ReactionChip {
  key: string;
  emoji: string;
  count: number;
  /** 你点的是不是这个 */
  mine: boolean;
  /** 点了这个的人（user 或人物 ID），按点的先后 */
  who: string[];
}

/** 气泡角上的小胶囊：按表情归拢，顺序照表情表 */
export function reactionChips(m: Map<string, string> | undefined): ReactionChip[] {
  if (!m?.size) return [];
  const out: ReactionChip[] = [];
  for (const r of REACTIONS) {
    const who = [...m].filter(([, k]) => k === r.key).map(([w]) => w);
    if (who.length) out.push({ key: r.key, emoji: r.emoji, count: who.length, mine: who.includes('user'), who });
  }
  return out;
}

/** 给模型看的标注：（回应：{{user}} ❤️；林澈 😂）。没有回应是空串 */
export function reactionNote(m: Map<string, string> | undefined, nameOf: (id: string) => string): string {
  if (!m?.size) return '';
  const parts = [...m].map(([w, k]) => `${w === 'user' ? '{{user}}' : nameOf(w)} ${reactionDef(k)?.emoji ?? ''}`.trim());
  return `（回应：${parts.join('；')}）`;
}

/** 规则里的一行（设置开着时才带） */
export const REACT_RULE = `表情回应：看到{{user}}（群里也可以是别人）的一句话，有时点一个表情就够了，像真人回个“哈哈”、点个爱心，不必每句都回一段。用 msg.react，refers 填消息 ID，emoji 从 ${REACTIONS.map(r => r.label).join('、')} 里选一个。留给真有感觉的那句，一批一两个就好；{{user}}点过的回应会标在消息后面，人物看到了可以接着聊。`;
export const REACT_EXAMPLE = `{"ref":"re1","type":"msg.react","origin":"npc_initiative","actor":"<人物ID>","refers":"<消息ID>","emoji":"哈哈"}`;
