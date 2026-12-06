import { PROTOCOL_VERSION } from './types.ts';

/** 模型输出的单条候选提议（未经校验，字段都不可信）。 */
export interface Proposal {
  ref?: string;
  type?: string;
  kind?: 'new' | 'refers' | 'unsure';
  origin?: 'extracted' | 'npc_initiative';
  actor?: string;
  to?: string;
  refers?: string;
  content?: { text?: string; quote?: boolean; image?: string; voice?: string; location?: string; sticker?: string; share?: { title?: string; desc?: string }; trans?: string };
  /** 红包：个数、玩法 normal | lucky */
  count?: number;
  mode?: 'normal' | 'lucky';
  /** 被回应的红包 ID */
  packet?: string;
  /** 拍一拍的对象 */
  target?: string;
  /** 群聊 ID，或新建群时的 "$ref" */
  group?: string;
  name?: string;
  members?: string[];
  /** 广场：新账号、热搜、语言、标签、引用的帖子、发帖时间（几分钟前）、初始热度 */
  account?: { handle?: string; name?: string; bio?: string; lang?: string; region?: string; followers?: number; following?: number; verified?: boolean; person?: string; open?: boolean };
  topics?: { tag?: string; heat?: number; desc?: string; story?: boolean }[];
  lang?: string;
  tags?: string[];
  quote?: string;
  ago?: number;
  likes?: number;
  reposts?: number;
  /** 回复的消息 / 评论事件 ID */
  replyTo?: string;
  /** 朋友圈动态 ID（即 moment.post 事件 ID） */
  post?: string;
  visibility?: 'all' | 'private';
  /** 转账金额（元，最多两位小数） */
  amount?: number;
  note?: string;
  /** 被回应的转账 ID */
  transfer?: string;
  action?: 'accept' | 'return';
  person?: { name?: string; summary?: string; aliases?: string[]; speechStyle?: string };
  missing?: string;
  /** clock.set / calendar.add：日期 YYYY-MM-DD、时间 HH:mm、架空日期写法、地点、天气、标题 */
  date?: string;
  time?: string;
  label?: string;
  place?: string;
  weather?: string;
  title?: string;
  basis?: string;
}

export interface ParsedUpdate {
  v: number;
  proposals: Proposal[];
}

export type ParseResult = { ok: true; data: ParsedUpdate } | { ok: false; error: string };

const TAG = 'stphone_update';
export const MAX_PROPOSALS = 60;

/**
 * 从模型回复中取出最后一个完整的 <stphone_update> 块并解析。
 * 没有标签、标签未闭合（流式中断）、JSON 损坏都视为失败，不提交任何内容。
 */
export function parseUpdate(text: string): ParseResult {
  const re = new RegExp(`<${TAG}>([\\s\\S]*?)</${TAG}>`, 'g');
  let last: string | undefined;
  for (const m of text.matchAll(re)) last = m[1];
  if (last === undefined) return { ok: false, error: '没有找到完整的 <stphone_update> 块' };
  let body = last.trim();
  const fence = body.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fence?.[1] !== undefined) body = fence[1];
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (e) {
    return { ok: false, error: `JSON 解析失败：${(e as Error).message}` };
  }
  if (!json || typeof json !== 'object') return { ok: false, error: '顶层不是对象' };
  const obj = json as Record<string, unknown>;
  if (obj.v !== PROTOCOL_VERSION) return { ok: false, error: `协议版本应为 ${PROTOCOL_VERSION}` };
  if (!Array.isArray(obj.proposals)) return { ok: false, error: 'proposals 不是数组' };
  if (obj.proposals.length > MAX_PROPOSALS) return { ok: false, error: `提议数量超过上限 ${MAX_PROPOSALS}` };
  const proposals = obj.proposals.filter((p): p is Proposal => !!p && typeof p === 'object');
  return { ok: true, data: { v: PROTOCOL_VERSION, proposals } };
}

/** 给格式修复请求用的说明。 */
export function repairInstruction(error: string): string {
  return `上一次输出无法解析（${error}）。请只输出一个 <${TAG}> 块，内容为合法 JSON，格式与要求一致；没有内容时输出 {"v":${PROTOCOL_VERSION},"proposals":[]}。`;
}
