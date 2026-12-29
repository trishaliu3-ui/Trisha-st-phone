/**
 * 短上下文：提示太长、超过模型能读的长度时，删掉最不要紧的资料再试一次。
 * - isContextOverflow：认出“超过上下文长度”这类报错（OpenAI、Claude、Gemini、各种中转的说法）
 * - shrinkPrompt：按【小标题】分段，先删长期记忆、设定摘录、最近剧情这些长资料，再删各种记录的老的那头；
 *   人物列表（带 ID）、剧情时间、隐私、本轮正文和玩家输入、输出格式这些不动。
 * 只在真的超了（报错）时才删，平常的提示词一个字不变。
 */

const OVERFLOW = /context.{0,3}length|context_length_exceeded|maximum context|context window|too many tokens|prompt is too long|input is too long|request too large|exceeds? (?:the )?(?:model'?s? )?(?:maximum|max|limit)|(?:maximum|max) (?:number of )?(?:input )?tokens|token limit|reduce the length|上下文.{0,6}(?:超|过长|长度|太长|上限)|超(?:出|过).{0,8}(?:上下文|token|长度限制)|输入.{0,4}(?:过长|太长)|模型能读的长度/i;

/** 报错是不是“提示太长、超过上下文” */
export function isContextOverflow(text: string | undefined): boolean {
  const t = String(text ?? '');
  if (!t) return false;
  // 额度、频率的报错里也会出现 tokens（“tokens per minute”），不算
  if (/per minute|per day|rate.?limit|quota|tpm|rpm/i.test(t)) return false;
  return OVERFLOW.test(t);
}

/** 粗算 token：中日韩文字一个算一个，其余大约 3.5 个字符一个 */
export function estimateTokens(s: string): number {
  let cjk = 0;
  for (const ch of s) if (/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch)) cjk++;
  return Math.ceil(cjk + (s.length - cjk) / 3.5);
}

type Keep = 'head' | 'tail';

/** 先删谁（越靠前越先删），删的时候留哪头：设定留开头，记录留最近的 */
const TRIM_ORDER: [RegExp, Keep][] = [
  [/^长期记忆/, 'head'],
  [/^(?:角色与世界设定摘录|世界观和角色设定|世界书)/, 'head'],
  [/^最近剧情/, 'tail'],
  [/^朋友圈/, 'tail'],
  [/^群聊/, 'tail'],
  [/^信件/, 'tail'],
  [/^通话记录/, 'tail'],
  [/^(?:私聊记录|私信记录|你们在 App 里的聊天)/, 'tail'],
];

const MIN_KEEP = 240;

interface Section {
  head: string;
  body: string;
}

function split(text: string): { pre: string; sections: Section[] } {
  const parts = text.split(/\n\n(?=【)/);
  const pre = parts[0]!.startsWith('【') ? '' : parts.shift()!;
  const sections = parts.map(p => {
    const k = p.indexOf('\n');
    return k < 0 ? { head: p, body: '' } : { head: p.slice(0, k), body: p.slice(k + 1) };
  });
  return { pre, sections };
}

function join(pre: string, sections: Section[]): string {
  return [...(pre ? [pre] : []), ...sections.map(s => (s.body ? `${s.head}\n${s.body}` : s.head))].join('\n\n');
}

/** 留下 keep 个字左右，尽量断在整行 */
function cut(body: string, keep: number, mode: Keep): string {
  if (body.length <= keep) return body;
  if (mode === 'head') {
    let t = body.slice(0, keep);
    const k = t.lastIndexOf('\n');
    if (k > keep * 0.5) t = t.slice(0, k);
    return `${t}\n（太长，后面删掉了一些）`;
  }
  let t = body.slice(body.length - keep);
  const k = t.indexOf('\n');
  if (k >= 0 && k < keep * 0.5) t = t.slice(k + 1);
  return `（太长，前面删掉了一些）\n${t}`;
}

/**
 * 把提示删到 target 个字以内（尽量）。删不到也返回删过的（不动的那几段不碰）。
 * 返回 trimmed：删了哪几段（给生成记录看）。
 */
export function shrinkPrompt(text: string, target: number): { text: string; trimmed: string[] } {
  if (text.length <= target) return { text, trimmed: [] };
  const { pre, sections } = split(text);
  let need = text.length - target;
  const trimmed: string[] = [];
  for (const [re, mode] of TRIM_ORDER) {
    if (need <= 0) break;
    for (const s of sections) {
      if (need <= 0) break;
      const name = s.head.replace(/^【|】.*$/g, '');
      if (!re.test(name)) continue;
      const room = s.body.length - MIN_KEEP;
      if (room <= 0) continue;
      const before = s.body.length;
      s.body = cut(s.body, before - Math.min(room, need), mode);
      const saved = before - s.body.length;
      if (saved > 0) {
        need -= saved;
        trimmed.push(name.replace(/（.*$/, ''));
      }
    }
  }
  return { text: join(pre, sections), trimmed };
}

/** 超了以后重试时删到原来的几成 */
export const SHRINK_RATIO = 0.6;
