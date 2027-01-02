import { PROTOCOL_VERSION } from './types.ts';
import { looseJson } from './jsonfix.ts';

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
  /** 群里的专属红包给谁（'user' 或人物 ID / 名字，4.4） */
  for?: string;
  /** 被回应的红包 ID */
  packet?: string;
  /** 表情回应（6.6）：爱心、哈哈、赞、问号、难过、惊讶 */
  emoji?: string;
  /** 拍一拍的对象 */
  target?: string;
  /** 群聊 ID，或新建群时的 "$ref" */
  group?: string;
  name?: string;
  members?: string[];
  /** 广场：新账号、热搜、语言、标签、引用的帖子、发帖时间（几分钟前）、初始热度 */
  account?: { handle?: string; name?: string; bio?: string; lang?: string; region?: string; followers?: number; following?: number; verified?: boolean; person?: string; open?: boolean; voice?: string; stance?: string };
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
  city?: string;
  weather?: string;
  title?: string;
  basis?: string;
  /** 私聊：发的是短信（"sms"）还是聊天软件；陌生人发来时正文里写的号码 */
  via?: string;
  number?: string;
  /** 人物手滑（4.6）：typo 打错字 / wrong 发错地方 / regret 深夜冲动；fix 是改好的那句或补的一句 */
  slip?: string | { kind?: string; fix?: string };
  fix?: string;
  /** 瞄到：看到的是谁发的（人物 ID / 名字 / "user"）、怎么看到的 */
  from?: string;
  how?: string;
  /** 情侣空间：做到了清单上的哪一条（6.2d） */
  wish?: string;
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
 * 格式小毛病（围栏、多余逗号、中文引号、裸换行、忘了结束标签）会修好；没有标签、JSON 被截断、修不好都视为失败，不提交任何内容。
 */
export function parseUpdate(text: string): ParseResult {
  const re = new RegExp(`<${TAG}>([\\s\\S]*?)</${TAG}>`, 'g');
  let last: string | undefined;
  for (const m of text.matchAll(re)) last = m[1];
  // 忘了写结束标签：开始标签后面是一个完整的 JSON 也算（被截断的不算，免得只提交一半）
  if (last === undefined) {
    const k = text.lastIndexOf(`<${TAG}>`);
    if (k >= 0) last = text.slice(k + TAG.length + 2);
  }
  // 弱模型常忘了写标签：没有标签、但回复里是一个带 "proposals" 的 JSON（裸的或代码块里的）也算
  if (last === undefined && /"proposals"\s*:/.test(text)) {
    const k = text.search(/\{\s*(?:"v"\s*:\s*"?\d+"?\s*,\s*)?"proposals"\s*:/);
    if (k >= 0) last = text.slice(k);
  }
  if (last === undefined) return { ok: false, error: '没有找到 <stphone_update> 块' };
  let body = last.trim();
  const fence = body.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fence?.[1] !== undefined) body = fence[1];
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (e) {
    // 格式容错：多余逗号、中文引号、字符串里的裸换行、前后夹了说明文字
    json = looseJson(body, { prefer: '{' });
    if (json === undefined) return { ok: false, error: `JSON 解析失败：${(e as Error).message}` };
  }
  // 块里直接是提议数组（漏了外面那层）：当成 proposals
  if (Array.isArray(json)) json = { v: PROTOCOL_VERSION, proposals: json };
  if (!json || typeof json !== 'object') return { ok: false, error: '顶层不是对象' };
  const obj = json as Record<string, unknown>;
  // 版本号：写成字符串 "1"、或者漏写都按当前版本收；写了别的版本号才不收（以后格式变了用得上）
  const v = obj.v === undefined ? PROTOCOL_VERSION : Number(obj.v);
  if (v !== PROTOCOL_VERSION) return { ok: false, error: `协议版本应为 ${PROTOCOL_VERSION}` };
  if (!Array.isArray(obj.proposals)) return { ok: false, error: 'proposals 不是数组' };
  if (obj.proposals.length > MAX_PROPOSALS) return { ok: false, error: `提议数量超过上限 ${MAX_PROPOSALS}` };
  const proposals = obj.proposals.filter((p): p is Proposal => !!p && typeof p === 'object');
  return { ok: true, data: { v: PROTOCOL_VERSION, proposals } };
}

/** 给格式修复请求用的说明。 */
export function repairInstruction(error: string): string {
  return `上一次输出无法解析（${error}）。请只输出一个 <${TAG}> 块，内容为合法 JSON，格式与要求一致；没有内容时输出 {"v":${PROTOCOL_VERSION},"proposals":[]}。`;
}

/**
 * 模型是不是拒绝了（内容原因）：去掉输出块以后剩下的话像拒绝。
 * 拒绝了就别当成“格式错了”再请求一次修复——再问也是拒绝，白花一次调用。
 */
const REFUSAL = /我(?:无法|不能|不会|没办法)(?:协助|帮助|提供|生成|满足|完成|继续|参与|创作|撰写)|(?:抱歉|对不起)[，,]?\s*我(?:无法|不能)|拒绝(?:的原因|这个请求|生成)|违反.{0,8}(?:政策|准则|规定)|安全(?:限制|准则|政策)|I\s+(?:cannot|can't|can not|won't|am unable to|'m unable to)\s+(?:fulfill|help|assist|comply|create|generate|provide|continue|write|produce)|I(?:'m| am) sorry,? but|against (?:my|the) (?:guidelines|policies|policy)|content polic(?:y|ies)|safety (?:constraints|guidelines|policies)/i;

export function isRefusal(raw: string): boolean {
  const rest = String(raw ?? '')
    .replace(/<stphone_update>[\s\S]*?<\/stphone_update>/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .trim();
  return rest.length > 8 && REFUSAL.test(rest.slice(0, 1500));
}

export const REFUSAL_TEXT = '模型拒绝了这次请求（多半是因为交给它的正文或资料里有它不肯写的内容），手机上这次没有更新';
