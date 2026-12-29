/**
 * 模型回复出了问题时（空白、写到一半断了、没按格式、JSON 坏了、一次给太多条），
 * 分清是哪一种，给修复请求一句对症的说明，最后给用户一句看得懂的话（出了什么事 + 下一步怎么试）。
 * 拒绝（内容原因）在 protocol.ts 的 isRefusal，这里不管。
 */
import { PROTOCOL_VERSION } from './types.ts';

export type TroubleKind = 'empty' | 'truncated' | 'no_block' | 'bad_json' | 'bad_shape' | 'too_many';

const TAG = 'stphone_update';

/** parseUpdate 失败以后，看原文判断是哪一种问题 */
export function diagnoseReply(raw: string, parseError: string): TroubleKind {
  const text = String(raw ?? '');
  if (!text.trim()) return 'empty';
  if (/提议数量超过上限/.test(parseError)) return 'too_many';
  if (/协议版本|顶层不是对象|proposals 不是数组/.test(parseError)) return 'bad_shape';
  const open = text.lastIndexOf(`<${TAG}>`);
  if (open < 0) {
    // 没有标签，但看得出是写 JSON 写到一半断了（最后没关上的括号）
    return looksCut(text) && /"proposals"/.test(text) ? 'truncated' : 'no_block';
  }
  const after = text.slice(open);
  if (!after.includes(`</${TAG}>`) && looksCut(after)) return 'truncated';
  return 'bad_json';
}

/** 括号没关上（不算字符串里的），或停在字符串中间：多半是输出断了 */
function looksCut(s: string): boolean {
  let depth = 0;
  let inString = false;
  let esc = false;
  let seen = false;
  for (const ch of s) {
    if (inString) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') (depth++, (seen = true));
    else if (ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
  }
  return seen && (depth > 0 || inString);
}

/** 修复请求里对症的那句话 */
export function repairFor(kind: TroubleKind, parseError: string): string {
  const empty = `{"v":${PROTOCOL_VERSION},"proposals":[]}`;
  switch (kind) {
    case 'empty':
      return `上一次的回复是空的。请照要求输出一个 <${TAG}> 块，内容是合法 JSON；这次没有合适的内容时，输出 ${empty}。`;
    case 'truncated':
      return `上一次的输出写到一半断了（回复长度不够）。这次只写最要紧的几条（不超过 8 条），每条写短一点，最后一定写完 </${TAG}>。`;
    case 'too_many':
      return `上一次一次给了太多条。这次只挑最要紧的，不超过 20 条，同一件事只写一次，放在一个 <${TAG}> 块里。`;
    case 'no_block':
      return `上一次的回复里没有 <${TAG}> 块。这次只输出这一个块，块里是合法 JSON，正文、解释和思考都写在块外面或者干脆不写；没有内容时输出 ${empty}。`;
    default:
      return `上一次输出无法解析（${parseError}）。请只输出一个 <${TAG}> 块，内容为合法 JSON，格式与要求一致；没有内容时输出 ${empty}。`;
  }
}

/** 给用户看的一句话：出了什么事、手机上怎么样了、下一步怎么试 */
export function troubleText(kind: TroubleKind, opts: { retried?: boolean } = {}): string {
  const again = opts.retried ? '已经自动重试过一次也没成功。' : '';
  switch (kind) {
    case 'empty':
      return `模型回了一段空白（可能是接口的内容审核把回复拦了，或者连接中途断了），手机上这次没有更新。${again}可以再试一次，或者换个模型。`;
    case 'truncated':
      return `模型的回复写到一半断了（多半是“最大回复长度”设得太小），为了不只收下一半，手机上这次没有更新。${again}把酒馆或这套 API 的回复长度调到 2000 以上再试。`;
    case 'too_many':
      return `模型一次给了太多条（超过上限，多半在重复刷屏），手机上这次没有更新。${again}可以再试一次；常这样的话换个模型。`;
    case 'no_block':
      return `模型没有按小手机要的格式回复（回复里找不到手机内容那一段，常见于预设要求它一直写正文、或者模型比较弱），手机上这次没有更新。${again}可以在 设置 → 模型与用量 给小手机单独配一个模型，或者在 设置 → 写法 → 写法方案 里少带几条酒馆预设，再试一次。`;
    case 'bad_shape':
      return `模型给的手机内容结构不对，手机上这次没有更新。${again}可以再试一次；常这样的话换个模型。`;
    default:
      return `模型给的手机内容格式坏了，自动修也没修好，手机上这次没有更新。${again}可以再试一次；常这样的话换个模型。`;
  }
}

/** 生成记录、状态里显示的话：人话在前，原始报错放括号里给排查用 */
export function troubleMessage(kind: TroubleKind, parseError: string, opts: { retried?: boolean } = {}): string {
  const tech = kind === 'empty' ? '' : `（${parseError.slice(0, 80)}）`;
  return `${troubleText(kind, opts)}${tech}`;
}
