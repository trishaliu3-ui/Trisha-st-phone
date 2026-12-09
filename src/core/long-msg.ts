/**
 * 长消息：真人认真说一大段时，多半是分好几条连着发。
 * 超过这个人一条消息的长度上限时，不再整条拦下（那样你什么都收不到），按句子拆成几条连发。
 * 模型标了 long（吵架、解释、道歉、表白、深夜长谈这种认真的时候）的，可以作为一整段发出来，但同一个人不能常用。
 */

/** 一条消息绝对不超过这么长（防止模型失控写成小说；再长就截断） */
export const HARD_MAX = 1000;

/** 按句子拆成几段，每段不超过 max；一句话本身太长时按逗号拆，再不行硬切 */
export function splitMessage(text: string, max: number): string[] {
  const t = text.trim().slice(0, HARD_MAX);
  if (t.length <= max) return [t];
  // 先按换行和句末标点切成句子（标点留在句子里）
  const sentences = t
    .split(/(?<=[。！？!?…~～\n])/)
    .flatMap(s => (s.length > max ? s.split(/(?<=[，,；;、])/) : [s]))
    .flatMap(s => {
      if (s.length <= max) return [s];
      const out: string[] = [];
      // 外文按单词断，不把一个词切成两半
      if (/\s/.test(s)) {
        let cur = '';
        for (const w of s.split(/(?<=\s)/)) {
          if (cur && (cur + w).length > max) {
            out.push(cur);
            cur = '';
          }
          cur += w;
        }
        if (cur) out.push(cur);
        return out.flatMap(x => (x.length > max ? x.match(new RegExp(`[\\s\\S]{1,${max}}`, 'g')) ?? [x] : [x]));
      }
      for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max));
      return out;
    });
  const pieces: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).trim().length > max) {
      pieces.push(cur.trim());
      cur = '';
    }
    cur += s;
  }
  if (cur.trim()) pieces.push(cur.trim());
  // 去掉只剩标点的碎片
  return pieces.map(p => p.replace(/^\n+|\n+$/g, '')).filter(p => p.replace(/[\s\p{P}]/gu, ''));
}
