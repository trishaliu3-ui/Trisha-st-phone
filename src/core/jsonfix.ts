/**
 * 格式容错：模型给的 JSON 常见的小毛病，能修就修，修不了才算失败。
 * - 代码围栏 ```json … ```、前后的说明文字
 * - 结尾多余的逗号  {"a":1,}
 * - 当结构用的中文引号  {“a”: “b”}
 * - 字符串里直接换行（没写成 \n）
 * - 被截断（输出到一半没了）：allowTruncated 时，去掉最后一个不完整的项，把括号补齐
 */

/** 扫一遍：给字符串里的裸换行转义，记下最后还没关上的括号 */
function scan(s: string): { text: string; stack: string[]; inString: boolean } {
  let out = '';
  const stack: string[] = [];
  let inString = false;
  let esc = false;
  for (const ch of s) {
    if (inString) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inString = false;
      else if (ch === '\n') {
        out += '\\n';
        continue;
      } else if (ch === '\r') continue;
      else if (ch === '\t') {
        out += '\\t';
        continue;
      }
      out += ch;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' || ch === ']') stack.pop();
    out += ch;
  }
  return { text: out, stack, inString };
}

function tidy(s: string): string {
  return s
    .replace(/([{[,:]\s*)[“”]/g, '$1"')
    .replace(/[“”](\s*[:,}\]])/g, '"$1')
    .replace(/,\s*([}\]])/g, '$1');
}

function tryParse(s: string): { ok: true; v: unknown } | { ok: false } {
  try {
    return { ok: true, v: JSON.parse(s) };
  } catch {
    return { ok: false };
  }
}

/** 截断的 JSON：一点点往回退到上一个逗号，补齐括号再试 */
function closeTruncated(s: string): unknown {
  let cut = s;
  for (let i = 0; i < 40 && cut.length; i++) {
    const sc = scan(cut);
    if (sc.inString) {
      // 断在字符串中间：这一项不完整，整项不要
      const k = cut.lastIndexOf(',');
      if (k <= 0) break;
      cut = cut.slice(0, k);
      continue;
    }
    let t = sc.text;
    t = t.replace(/[,:]\s*$/, '').replace(/,\s*"[^"]*"\s*$/, '');
    if (/[{,]\s*"[^"]*"\s*$/.test(t) && sc.stack.at(-1) === '{') t = t.replace(/,?\s*"[^"]*"\s*$/, '');
    const closers = [...sc.stack].reverse().map(c => (c === '{' ? '}' : ']')).join('');
    const r = tryParse(tidy(t + closers));
    if (r.ok) return r.v;
    const k = cut.lastIndexOf(',');
    if (k <= 0) break;
    cut = cut.slice(0, k);
  }
  return undefined;
}

/**
 * 从一段文字里取出 JSON。取不出返回 undefined。
 * @param prefer 只要对象 '{' 或数组 '['；不给就取最先出现的那种
 */
export function looseJson(raw: string, opts: { prefer?: '{' | '['; allowTruncated?: boolean } = {}): unknown {
  const t = raw.replace(/```(?:json|JSON)?/g, '');
  const ia = t.indexOf('[');
  const io = t.indexOf('{');
  const start = opts.prefer === '{' ? io : opts.prefer === '[' ? ia : ia >= 0 && (io < 0 || ia < io) ? ia : io;
  if (start < 0) return undefined;
  const open = t[start];
  const close = open === '[' ? ']' : '}';
  const end = t.lastIndexOf(close);
  if (end > start) {
    const body = t.slice(start, end + 1);
    const r1 = tryParse(body);
    if (r1.ok) return r1.v;
    const sc = scan(body);
    const r2 = tryParse(tidy(sc.text));
    if (r2.ok) return r2.v;
  }
  if (!opts.allowTruncated) return undefined;
  return closeTruncated(t.slice(start).trimEnd());
}
