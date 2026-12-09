/**
 * 从世界书条目里切出“属于某个人”的那一段。
 * 很多世界书把几个人写在一个条目里（“主要角色线上聊天风格：甲……乙……丙……”），
 * 整段交给模型太长，只取开头又拿不到这个人。这里按名字找到 TA 的小标题，取到下一个人的小标题为止。
 * 不依赖固定格式：YAML、列表、【】标题、## 标题、“名字：”开头的段落都能认。
 */

const indentOf = (l: string) => (/^\s*/.exec(l)?.[0] ?? '').replace(/\t/g, '    ').length;
const isItem = (l: string) => /^\s*([-*•·]|\d+[.、)]|[（(]?\d+[）)])\s/.test(l) || /^\s*[-*•]\S/.test(l);
const strip = (l: string) => l.replace(/^[\s#>*【\[（(-]+|[\]】）):：\s]+$/g, '');

/** 这一行像不像某个人的小标题：短、以名字开头 */
function headingFor(line: string, names: string[]): boolean {
  const t = strip(line);
  if (!t || t.length > 30) return false;
  return names.some(n => t.startsWith(n) || t === n);
}

/** 像不像任何小标题（短，不是列表项，不带句号） */
function looksHeading(line: string): boolean {
  const t = line.trim();
  return !!t && t.length <= 30 && !isItem(line) && !/[。！？.!?]$/.test(t);
}

/**
 * @param names 这个人的名字和别名
 * @param others 其他人的名字（遇到他们的小标题就停）
 */
export function sliceFor(content: string, names: string[], others: string[] = []): string {
  const lines = content.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!headingFor(lines[i]!, names)) continue;
    const base = indentOf(lines[i]!);
    const sec = [lines[i]!.trim()];
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j]!;
      if (!l.trim()) continue;
      const ind = indentOf(l);
      // 下一个人的小标题、或者同级 / 更外层的新标题：这一段结束
      if (headingFor(l, others)) break;
      if (ind < base && looksHeading(l)) break;
      if (ind === base && !isItem(l) && looksHeading(l)) break;
      sec.push(l.trim());
      i = j;
    }
    if (sec.length > 1) out.push(sec.join('\n'));
  }
  if (out.length) return out.join('\n');
  // 没有小标题：取提到 TA 的句子
  const sentences = content.split(/(?<=[。！？!?\n])/).filter(s => names.some(n => s.includes(n)));
  return sentences.slice(0, 6).join('').trim();
}

/** 一个人的名字和常见的简写（“托比·莫兰” → 也认“托比”） */
export function nameForms(name: string, aliases: string[] = []): string[] {
  const out = new Set<string>();
  for (const n of [name, ...aliases]) {
    if (!n || n.length < 2) continue;
    out.add(n);
    const first = n.split(/[·・•\s]/)[0];
    if (first && first.length >= 2 && first !== n) out.add(first);
  }
  return [...out];
}

/** 世界书里写的头像图片链接：和名字在同一行（“陈津：（自拍）https://…jpg”） */
export function findAvatarLink(text: string, names: string[]): string | undefined {
  for (const line of text.split('\n')) {
    if (!names.some(n => line.includes(n))) continue;
    if (!/头像|avatar|自拍|照片|pic|photo/i.test(line) && !/^\s*[-*]?\s*[\p{L}·・]{1,12}[（(：:]/u.test(line)) continue;
    const m = /https?:\/\/[^\s)）"'<>]+\.(?:jpe?g|png|webp|gif)(?:\?[^\s)）"'<>]*)?/i.exec(line);
    if (m) return m[0];
  }
  return undefined;
}
