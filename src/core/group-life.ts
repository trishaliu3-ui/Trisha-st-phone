/**
 * 群像真的群（任务 4.2）：每个人在群里的样子（话多 / 潜水 / 只发表情 / 发长段 / 隔很久冒一句 / 管事的）、
 * 群这会儿热不热，以及按这些给一批群消息把关（潜水的人一批里最多冒一句）。
 * - 纯逻辑，不调用模型；写给模型看的是一行“群里的样子”。
 * - 设置里“群像真的群”开着才用（默认关，等用户回来用真模型比较）。
 */
import type { Archive, Person } from './types.ts';
import { isEventEffective, type ChatView } from './archive.ts';
import { groupStates } from './social.ts';
import { timeline } from './clock.ts';

export type Voice = 'chatty' | 'lurker' | 'sticker' | 'long' | 'rare' | 'organizer';

export const VOICE_LABEL: Record<Voice, string> = {
  chatty: '话多',
  lurker: '潜水',
  sticker: '爱发表情',
  long: '发长段',
  rare: '隔很久冒一句',
  organizer: '管事的',
};

/** 写给模型看的说明（每种一句，写成希望怎么做） */
export const VOICE_HINT: Record<Voice, string> = {
  chatty: '接话最多，常常连发几条',
  lurker: '大多时候只看，被@到或说到 TA 关心的事才冒一句',
  sticker: '多用表情回应（content.sticker），偶尔一两个字',
  long: '想说的时候一次说完整一段',
  rare: '隔很久才出现一次，常常回的是早就聊过去的话题',
  organizer: '发通知、@所有人、组织接龙和投票',
};

export const VOICES = Object.keys(VOICE_LABEL) as Voice[];

type PersonLike = Pick<Person, 'id' | 'summary'> & Partial<Pick<Person, 'speechStyle' | 'online'>>;

const ORGANIZER = /班长|班委|团支书|课代表|学习委员|群主|组长|队长|社长|部长|主席|会长|干事|负责人|经理|主管|班主任|辅导员|宿舍长|寝室长|舍长|召集人|captain|prefect|president|head\s?(girl|boy)|manager|organi[sz]er/i;
const CHATTY = /话痨|话多|活泼|开朗|社牛|自来熟|爱热闹|外向|大大咧咧|段子|搞笑|八卦|吵闹|咋咋呼呼|碎嘴|健谈|chatty|talkative|outgoing|extrovert/i;
const QUIET = /内向|寡言|沉默|高冷|社恐|冷淡|话少|安静|不爱说话|惜字如金|闷|木讷|quiet|reserved|introvert|shy/i;
const STICKER = /表情包|斗图|发表情|emoji|meme/i;
const LONG = /较真|啰嗦|长篇|小作文|文艺|认真|学霸|严谨|一板一眼|理性|讲道理/i;
const RARE = /很忙|忙碌|神出鬼没|不常看手机|很少看手机|消失|失联|佛系|老干部/i;

/** 只看这个人自己的资料判断（没线索时返回 null） */
export function voiceFromProfile(p: PersonLike): Voice | null {
  const head = `${p.summary ?? ''}`.slice(0, 120);
  const style = `${p.speechStyle ?? ''} ${p.online?.typing ?? ''}`;
  if (ORGANIZER.test(head)) return 'organizer';
  if (STICKER.test(style)) return 'sticker';
  const talk = p.online?.talk;
  if (talk === 'chatty') return 'chatty';
  if (talk === 'terse') return 'lurker';
  if (CHATTY.test(head) || CHATTY.test(style)) return 'chatty';
  if (QUIET.test(head) || QUIET.test(style) || talk === 'quiet') return 'lurker';
  if (RARE.test(head) || RARE.test(style) || p.online?.speed === 'ghost') return 'rare';
  if (LONG.test(head) || LONG.test(style)) return 'long';
  return null;
}

/** 稳定的小哈希：同一个群同一个人每次算出来都一样 */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface VoiceInput {
  groupId: string;
  members: PersonLike[];
  /** 最近群消息的发送人（旧 → 新，不含 {{user}}） */
  recentSpeakers?: string[];
  /** 你手动定的（群聊信息里点成员改） */
  manual?: Record<string, Voice>;
}

/**
 * 每个人在这个群里的样子。
 * 顺序：你手动定的 > 最近确实说得最多的（占四成以上且至少 4 条，算话多）> 资料里看得出的 > 按比例分（大约四分之一话多，其余多半潜水）。
 * 群越大，潜水的比例越高。
 */
export function groupVoices(x: VoiceInput): Map<string, Voice> {
  const out = new Map<string, Voice>();
  const n = x.members.length;
  const counts = new Map<string, number>();
  for (const s of x.recentSpeakers ?? []) counts.set(s, (counts.get(s) ?? 0) + 1);
  const total = (x.recentSpeakers ?? []).length;
  const rest: PersonLike[] = [];
  for (const p of x.members) {
    const m = x.manual?.[p.id];
    if (m && VOICES.includes(m)) {
      out.set(p.id, m);
      continue;
    }
    const c = counts.get(p.id) ?? 0;
    const prof = voiceFromProfile(p);
    if (c >= 4 && c / Math.max(1, total) >= 0.4 && prof !== 'organizer') {
      out.set(p.id, 'chatty');
      continue;
    }
    if (prof) {
      out.set(p.id, prof);
      continue;
    }
    rest.push(p);
  }
  // 没线索的人：先凑够大约四分之一话多的；剩下的小群（四个人以内）大家多半都说话，大群多半潜水
  const chattyNow = [...out.values()].filter(v => v === 'chatty').length;
  const wantChatty = Math.max(1, Math.round(n / 4));
  const sorted = [...rest].sort((a, b) => hash(`${x.groupId}|${a.id}`) - hash(`${x.groupId}|${b.id}`));
  let chatty = chattyNow;
  for (const p of sorted) {
    if (chatty < wantChatty) {
      out.set(p.id, 'chatty');
      chatty++;
      continue;
    }
    const r = hash(`${p.id}|${x.groupId}|v`) % 10;
    if (n <= 4) out.set(p.id, r < 4 ? 'chatty' : r < 6 ? 'sticker' : r < 8 ? 'long' : 'lurker');
    else out.set(p.id, r < 6 ? 'lurker' : r < 8 ? 'sticker' : r < 9 ? 'rare' : 'long');
  }
  return out;
}

export type Heat = 'hot' | 'normal' | 'cold';

/**
 * 群这会儿热不热：剧情时间最近一小时里有 6 条以上算热闹；最后一条是一天以前算冷了。
 * times 是这个群每条消息的剧情时间（分钟），now 是现在。
 */
export function groupHeat(times: readonly number[], now: number): Heat {
  if (!times.length) return 'cold';
  const last = Math.max(...times);
  if (now - last >= 1440) return 'cold';
  const hour = times.filter(t => now - t <= 60 && now - t >= -1).length;
  return hour >= 6 ? 'hot' : 'normal';
}

export const HEAT_TEXT: Record<Heat, string> = {
  hot: '这会儿正热闹，话题可以接着往下聊，也可能岔到别的事上',
  normal: '这会儿平常，有人说话就有人接',
  cold: '冷了一阵，要有人起个新话题才会热起来',
};

/** 给模型看的一行：群里的样子（按样子分组列名字） */
export function groupLifeLine(voices: Map<string, Voice>, nameOf: (id: string) => string, heat: Heat): string {
  const by = new Map<Voice, string[]>();
  for (const [id, v] of voices) {
    const list = by.get(v) ?? [];
    list.push(nameOf(id));
    by.set(v, list);
  }
  const parts = VOICES.filter(v => by.has(v)).map(v => `${VOICE_LABEL[v]}（${VOICE_HINT[v]}）：${by.get(v)!.join('、')}`);
  return `  群里的样子：${parts.join('；')}。${HEAT_TEXT[heat]}。`;
}

/** 写进规则的一段（need 'group-life'，正面写法） */
export const GROUP_LIFE_RULE = `群像真的群：按【群聊】里每个群“群里的样子”安排谁说话。话多的人接话最多；潜水的人这一批大多只看，最多冒一句；爱发表情的人多用 content.sticker；发长段的人一次说完整一段；隔很久冒一句的人常常接的是前面聊过的话题。管事的人可以发通知、@所有人（text 以“@所有人 ”开头），也可以发起接龙（第一条写“接龙：事情\\n1. 自己的名字 内容”，后面的人复制整条、在末尾加上自己那一行）或投票（“投票：问题\\nA. …\\nB. …”，大家回“A”“B”或说理由）。话题会热、会冷、会岔到别的事上；两个人聊到私事会说一句“私聊说”，再改用私聊（dm.send 只能发给{{user}}，人物之间的私聊不用记）。群里的话只有群成员知道，群外的人只能听群成员转述。`;

/** 一批里这个样子的人在一个群最多几条：潜水、隔很久冒一句的一条，爱发表情的两条，其他的不限 */
export function groupCap(v: Voice): number {
  return v === 'lurker' || v === 'rare' ? 1 : v === 'sticker' ? 2 : Infinity;
}

/** 这句话 @ 到了这个人（@名字、@别名、@所有人） */
export function mentions(text: string, names: readonly string[]): boolean {
  if (/[@＠](所有人|全体成员|all|everyone)/i.test(text)) return true;
  return names.some(n => n && (text.includes(`@${n}`) || text.includes(`＠${n}`)));
}

export interface TrimItem {
  /** 群 ID */
  group: string;
  actor: string;
}

/**
 * 一批群消息里，按 groupCap 限条数；被 @ 到的人（mentioned）放宽一条。
 * 返回要丢掉的下标和原因。
 */
export function trimGroupBatch(items: readonly (TrimItem | null)[], voicesOf: (group: string) => Map<string, Voice> | undefined, mentioned?: (group: string, actor: string) => boolean): Map<number, string> {
  const drop = new Map<number, string>();
  const used = new Map<string, number>();
  items.forEach((it, i) => {
    if (!it) return;
    const v = voicesOf(it.group)?.get(it.actor);
    if (!v) return;
    const cap = groupCap(v);
    if (cap === Infinity) return;
    const k = `${it.group}|${it.actor}`;
    const n = (used.get(k) ?? 0) + 1;
    used.set(k, n);
    const extra = mentioned?.(it.group, it.actor) ? 1 : 0;
    if (n > cap + extra) drop.set(i, overCapReason(v));
  });
  return drop;
}

export function overCapReason(v: Voice): string {
  return `在这个群里${VOICE_LABEL[v]}，这一批已经说过了`;
}

/** 存档里一个群的样子和热度（提示词和把关共用） */
export function archiveGroupLife(a: Archive, chat: ChatView, gid: string): { voices: Map<string, Voice>; heat: Heat } | null {
  const g = groupStates(a, chat).get(gid);
  if (!g) return null;
  const msgs = a.events.filter(e => e.type === 'group.send' && e.payload.group === gid && isEventEffective(a, e, chat));
  const voices = groupVoices({
    groupId: gid,
    members: g.members.map(id => a.people[id]).filter((p): p is Person => !!p),
    recentSpeakers: msgs.slice(-30).map(e => e.actor).filter(x => x !== 'user'),
    ...(a.groupVoices?.[gid] ? { manual: a.groupVoices[gid] } : {}),
  });
  const tl = timeline(a, chat);
  const times = msgs.map(e => tl.at.get(e.id)).filter((t): t is number => t !== undefined);
  const heat: Heat = tl.now.source === 'real' || !times.length ? (msgs.length ? 'normal' : 'cold') : groupHeat(times, tl.now.minutes);
  return { voices, heat };
}

// ---------- 接龙、投票（群里的一条普通文字消息，按格式认出来画成卡片） ----------

export interface Chain {
  title: string;
  lines: { n: number; text: string }[];
}

const CHAIN_HEAD = /^\s*#?\s*接龙\s*[:：]?\s*(.*)$/;
const CHAIN_LINE = /^\s*(\d{1,3})\s*[.、．)）]\s*(.+?)\s*$/;

/** “接龙：事情\n1. 名字 内容\n2. …” → 接龙；不是这个格式返回 null */
export function parseChain(text: string): Chain | null {
  const rows = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const head = rows[0]?.match(CHAIN_HEAD);
  if (!head) return null;
  const lines: Chain['lines'] = [];
  let title = head[1]!.trim();
  for (const r of rows.slice(1)) {
    const m = r.match(CHAIN_LINE);
    if (m) lines.push({ n: Number(m[1]), text: m[2]! });
    else if (!lines.length) title = title ? `${title} ${r}` : r;
  }
  if (!title && !lines.length) return null;
  return { title: title || '接龙', lines };
}

/** 在接龙末尾加上自己的一行（编号接着往下） */
export function chainAppend(c: Chain, line: string): string {
  const n = (c.lines.at(-1)?.n ?? 0) + 1;
  return [`接龙：${c.title}`, ...c.lines.map(l => `${l.n}. ${l.text}`), `${n}. ${line.trim()}`].join('\n');
}

export interface Poll {
  question: string;
  options: { key: string; text: string }[];
}

const POLL_HEAD = /^\s*#?\s*投票\s*[:：]?\s*(.*)$/;
const POLL_OPT = /^\s*([A-Ha-h])\s*[.、．:：)）]\s*(.+?)\s*$/;

/** “投票：问题\nA. …\nB. …” → 投票（至少两个选项）；不是这个格式返回 null */
export function parsePoll(text: string): Poll | null {
  const rows = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const head = rows[0]?.match(POLL_HEAD);
  if (!head) return null;
  const options: Poll['options'] = [];
  for (const r of rows.slice(1)) {
    const m = r.match(POLL_OPT);
    if (m && !options.some(o => o.key === m[1]!.toUpperCase())) options.push({ key: m[1]!.toUpperCase(), text: m[2]! });
  }
  if (options.length < 2) return null;
  return { question: head[1]!.trim() || '投票', options };
}

/** 一句回复投的是哪一项（“A”“选B”“b 吧”“投A，因为……”）；看不出来返回 null */
export function voteOf(p: Poll, reply: string): string | null {
  const t = reply.trim();
  const m = t.match(/^(?:我?(?:选|投|支持)\s*)?([A-Ha-h])(?![A-Za-z])/);
  if (m) {
    const k = m[1]!.toUpperCase();
    return p.options.some(o => o.key === k) ? k : null;
  }
  // 直接回了选项的原文
  const hit = p.options.find(o => t === o.text || t === `选${o.text}`);
  return hit?.key ?? null;
}

/** 投票结果：每个人以最后一次为准 */
export function pollTally(p: Poll, replies: readonly { actor: string; text: string }[]): Map<string, string[]> {
  const last = new Map<string, string>();
  for (const r of replies) {
    const k = voteOf(p, r.text);
    if (k) last.set(r.actor, k);
  }
  const out = new Map<string, string[]>(p.options.map(o => [o.key, []]));
  for (const [actor, k] of last) out.get(k)!.push(actor);
  return out;
}
