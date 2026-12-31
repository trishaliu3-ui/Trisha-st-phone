/**
 * 6.2b 情侣空间的纯逻辑（设计见 docs/情侣空间设计.md）。
 * - 什么时候出现：设置打开 + （你手动开启，或者关系阶段是恋人一类）。
 * - 每日问答：题目由程序出，同一天同一个人永远同一道，最近出过的不重复；两个人都答了才互相看得到。
 * - 在一起第几天：取日历里和 TA 有关、标题像“在一起 / 交往”的纪念日。
 * - 换世界观的叫法。
 * 这里只有判断，不碰存档；界面和提示词在 6.2c / 6.2d 接。
 */
import { dayIndex, toMinutes } from './clock.ts';
import type { CalItem } from './calendar.ts';
import type { WorldKind } from './world-style.ts';

// ---------- 数据 ----------

export interface CoupleQa {
  /** 剧情日期 YYYY-MM-DD */
  day: string;
  qid: string;
  mine?: string;
  theirs?: string;
}

export interface CoupleWish {
  id: string;
  text: string;
  /** 'user' 或人物 ID */
  by: string;
  done?: { at: number; eventId?: string; quote?: string };
}

export interface CoupleSpace {
  /** 你在资料页手动开启的 */
  manual?: boolean;
  qa: CoupleQa[];
  wishes: CoupleWish[];
  /** 手札里某天你写的心情：YYYY-MM-DD → 一句话 */
  notes?: Record<string, string>;
  /** 你在界面上删掉 / 取消打勾的剧情事件（TA 提的愿望、剧情里做到了），合并时跳过（6.2d） */
  dismissed?: string[];
  /** 你手动给 TA 提的愿望打的勾：愿望 ID（事件 ID）→ 剧情时间（6.2d） */
  marks?: Record<string, number>;
}

// ---------- 关系阶段 ----------

export type Bond = 'lover' | 'ended' | 'other';

const ENDED = /前任|前男友|前女友|前夫|前妻|分手|分开了|离婚|和离|休妻|断绝|绝交|已故|去世/;
const LOVER = /恋人|恋爱|男朋友|女朋友|男友|女友|交往|在一起|情侣|伴侣|爱人|夫妻|夫妇|老公|老婆|丈夫|妻子|未婚夫|未婚妻|订婚|已婚|结婚|夫君|娘子|相公|夫人|道侣|boyfriend|girlfriend|partner|husband|wife|fianc[ée]e?|dating|married|lovers?/i;
/** 这些词里也有“恋人”“男友”，但意思是还没在一起 */
const NOT_YET = /暗恋|单恋|想做.{0,4}(男|女)?朋友|追求|暧昧|准(男|女)友|假(扮|装)?(情侣|男友|女友|恋人)|契约(情侣|恋人)/;

/** 正文状态栏 / 记忆插件里写的关系阶段像不像已经在一起了 */
export function bondOf(stage: string | undefined): Bond {
  const t = (stage ?? '').trim();
  if (!t) return 'other';
  if (ENDED.test(t)) return 'ended';
  if (NOT_YET.test(t)) return 'other';
  return LOVER.test(t) ? 'lover' : 'other';
}

export interface SpaceInput {
  /** 设置里的总开关（默认关） */
  on: boolean;
  space?: CoupleSpace;
  /** archive.stages[personId] 和 stages[`${personId}@mem`] 的文字 */
  stages: (string | undefined)[];
  /** 人物已故 / 失踪 */
  gone?: boolean;
}

export type SpaceState = 'hidden' | 'open' | 'ended';

/**
 * 空间现在怎么显示：
 * - hidden：不出现（总开关关着、人不在了、关系没到又没手动开）；
 * - open：能看能加；
 * - ended：以前有过空间、现在关系阶段写着分手之类，只能看。
 */
export function spaceState(x: SpaceInput): SpaceState {
  if (!x.on || x.gone) return 'hidden';
  const bonds = x.stages.map(bondOf);
  if (bonds.includes('ended')) return x.space && hasContent(x.space) ? 'ended' : 'hidden';
  if (x.space?.manual || bonds.includes('lover')) return 'open';
  return 'hidden';
}

function hasContent(s: CoupleSpace): boolean {
  return s.qa.length > 0 || s.wishes.length > 0 || Object.keys(s.notes ?? {}).length > 0 || !!s.manual;
}

// ---------- 每日问答 ----------

export type QKind = 'daily' | 'memory' | 'future' | 'small' | 'hard';

export interface Question { id: string; kind: QKind; text: string }

/** 自己写的题库。用“你”指对方，模型按 TA 的性格答；{{user}} 答的时候“你”就是 TA。 */
export const QUESTIONS: Question[] = [
  { id: 'd1', kind: 'daily', text: '今天有没有哪一刻想到我？当时在干什么？' },
  { id: 'd2', kind: 'daily', text: '今天最累的一件事是什么？' },
  { id: 'd3', kind: 'daily', text: '要是现在能见一面，你想做什么？' },
  { id: 'd4', kind: 'daily', text: '今天吃的哪一顿最好吃？' },
  { id: 'd5', kind: 'daily', text: '最近睡得好吗？睡前一般在想什么？' },
  { id: 'd6', kind: 'daily', text: '这周有什么让你期待的事？' },
  { id: 'd7', kind: 'daily', text: '今天有谁惹你不高兴了吗？' },
  { id: 'd8', kind: 'daily', text: '现在身边最近的一样东西是什么？' },
  { id: 'm1', kind: 'memory', text: '你还记得我们第一次说话的时候吗？你当时怎么想的？' },
  { id: 'm2', kind: 'memory', text: '到现在为止，和我在一起最开心的一次是哪次？' },
  { id: 'm3', kind: 'memory', text: '什么时候发现自己喜欢上我的？' },
  { id: 'm4', kind: 'memory', text: '我做过的哪件小事你一直记着？' },
  { id: 'm5', kind: 'memory', text: '我们吵得最凶的那次，你后来是怎么想的？' },
  { id: 'm6', kind: 'memory', text: '对我的第一印象是什么？现在变了吗？' },
  { id: 'm7', kind: 'memory', text: '有没有哪次你其实很想说什么，最后没说出口？' },
  { id: 'm8', kind: 'memory', text: '我说过的哪句话你到现在还记得？' },
  { id: 'f1', kind: 'future', text: '如果明天放一天假，想和我怎么过？' },
  { id: 'f2', kind: 'future', text: '以后想和我一起去哪里？' },
  { id: 'f3', kind: 'future', text: '五年以后你觉得自己在做什么？' },
  { id: 'f4', kind: 'future', text: '想和我一起养点什么吗？猫、狗、花，还是别的？' },
  { id: 'f5', kind: 'future', text: '下一个节日想怎么过？' },
  { id: 'f6', kind: 'future', text: '有什么事是你一直想做、还没找到人陪的？' },
  { id: 'f7', kind: 'future', text: '要是我们住在一起，你最想定的一条规矩是什么？' },
  { id: 'f8', kind: 'future', text: '想让我学会做你喜欢的哪道菜？' },
  { id: 's1', kind: 'small', text: '我身上你最喜欢的一个小习惯是什么？' },
  { id: 's2', kind: 'small', text: '你觉得我最像哪种小动物？' },
  { id: 's3', kind: 'small', text: '要给我起一个只有你叫的外号，叫什么？' },
  { id: 's4', kind: 'small', text: '最近在听什么歌？想不想分享给我？' },
  { id: 's5', kind: 'small', text: '如果用一种天气形容我，是哪种？' },
  { id: 's6', kind: 'small', text: '你手机里存的我的照片，最喜欢哪一张？' },
  { id: 's7', kind: 'small', text: '我们俩谁更容易先认输？' },
  { id: 's8', kind: 'small', text: '要是能偷偷改掉我一个小毛病，你改哪个？' },
  { id: 'h1', kind: 'hard', text: '有没有什么事你觉得我还不够了解你？' },
  { id: 'h2', kind: 'hard', text: '我做什么事会让你没安全感？' },
  { id: 'h3', kind: 'hard', text: '你觉得我们之间最需要改进的是什么？' },
  { id: 'h4', kind: 'hard', text: '你最害怕我们之间发生什么？' },
  { id: 'h5', kind: 'hard', text: '难过的时候，你希望我怎么陪你？' },
  { id: 'h6', kind: 'hard', text: '有没有一件事，你希望我能多问问你？' },
  { id: 'h7', kind: 'hard', text: '你觉得爱一个人最重要的是什么？' },
  { id: 'h8', kind: 'hard', text: '有什么话你一直想对我说？' },
];

/** 古代 / 架空世界里换掉的现代词（找不到合适说法的题直接不出） */
const ANCIENT_SKIP = new Set(['s4', 's6', 'f3']);

/** 简单的字符串哈希（FNV-1a），同样的输入永远同样的结果 */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export const QA_NO_REPEAT = 20;

/**
 * 这一天给这个人出哪道题。
 * - 这一天已经出过（qa 里有这天），就还是那道；
 * - 否则从题库里挑：去掉最近 QA_NO_REPEAT 次出过的，按“日期 + 人物”的哈希挑一道；
 * - 题库都出过一遍了，就只避开最近的几道。
 */
export function questionFor(day: string, personId: string, qa: CoupleQa[], world: WorldKind = 'modern', bank: Question[] = QUESTIONS): Question {
  const had = qa.find(x => x.day === day);
  const byId = (id: string) => bank.find(q => q.id === id);
  if (had && byId(had.qid)) return byId(had.qid)!;
  const pool0 = world === 'ancient' ? bank.filter(q => !ANCIENT_SKIP.has(q.id)) : bank;
  const recent = new Set(qa.filter(x => x.day < day).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, QA_NO_REPEAT).map(x => x.qid));
  let pool = pool0.filter(q => !recent.has(q.id));
  if (!pool.length) pool = pool0;
  return pool[hash(`${day}|${personId}`) % pool.length]!;
}

export type QaView =
  | { state: 'none' }
  | { state: 'waitingMine'; theirsHidden: boolean }
  | { state: 'waitingTheirs'; mine: string }
  | { state: 'both'; mine: string; theirs: string };

/**
 * 两个人都答了才互相看得到：
 * - 你还没答：不管 TA 答没答都看不到（theirsHidden 告诉你 TA 已经答了，在等你）；
 * - 你答了、TA 没答：只看到你自己的；
 * - 都答了：都看得到。
 */
export function qaView(entry: CoupleQa | undefined): QaView {
  const mine = entry?.mine?.trim();
  const theirs = entry?.theirs?.trim();
  if (!mine && !theirs) return { state: 'none' };
  if (!mine) return { state: 'waitingMine', theirsHidden: !!theirs };
  if (!theirs) return { state: 'waitingTheirs', mine };
  return { state: 'both', mine, theirs };
}

// ---------- 在一起第几天 ----------

const TOGETHER = /在一起|交往|恋爱|确定关系|表白|纪念日|结婚|成亲|大婚|定情|相识/;

/**
 * 在一起从哪天开始：日历里和这个人有关（people 里有 TA）的纪念日，标题像“在一起 / 交往 / 恋爱纪念日”，
 * 有完整年份（start 或 YYYY-MM-DD 的 date）。有几个取最早的。没有给 null（界面让你去日历记一个）。
 */
export function togetherSince(items: CalItem[], personId: string): { date: string; itemId: string } | null {
  const found = items
    .filter(i => i.kind === 'anniversary' && (i.people ?? []).includes(personId) && TOGETHER.test(i.title))
    .map(i => ({ date: i.start ?? (/^\d{4}-\d{2}-\d{2}$/.test(i.date) ? i.date : ''), itemId: i.id }))
    .filter(x => x.date && toMinutes(x.date) !== null)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return found[0] ?? null;
}

/** 从那天到今天是第几天（那天算第 1 天）；那天还没到给 null */
export function dayCount(since: string, today: number): number | null {
  const start = toMinutes(since);
  if (start === null) return null;
  const n = dayIndex(today) - dayIndex(start);
  return n < 0 ? null : n + 1;
}

// ---------- 叫法 ----------

export interface CoupleWords { space: string; days: (n: number) => string; noDays: string; question: string; wishes: string; journal: string; ended: string }

export function coupleWords(world: WorldKind): CoupleWords {
  if (world === 'western') return { space: 'Us', days: n => `Day ${n} together`, noDays: 'No start date yet', question: 'Daily question', wishes: 'Our list', journal: 'Journal', ended: 'It ended' };
  if (world === 'ancient') return { space: '信物匣', days: n => `相识第 ${n} 日`, noDays: '还没记下相识的日子', question: '今日一问', wishes: '心愿笺', journal: '手札', ended: '缘分已尽' };
  return { space: '我们的空间', days: n => `在一起第 ${n} 天`, noDays: '还没记下在一起的日子', question: '每日一问', wishes: '想一起做的事', journal: '手札', ended: '已经结束了' };
}

// ---------- 一起做的事 ----------

/** 清单排序：没做的在前（按加的先后），做了的在后（最近做的在前） */
export function sortWishes(list: CoupleWish[]): CoupleWish[] {
  const todo = list.filter(w => !w.done);
  const done = list.filter(w => w.done).sort((a, b) => b.done!.at - a.done!.at);
  return [...todo, ...done];
}

/** 给提示词用：还没做的最多几条 */
export function openWishes(list: CoupleWish[], max = 5): CoupleWish[] {
  return list.filter(w => !w.done).slice(0, max);
}

/** 新加一条之前看看是不是已经有了（去掉空白和标点比） */
export function sameWish(list: CoupleWish[], text: string): CoupleWish | undefined {
  const norm = (s: string) => s.replace(/[\s，。！？、,.!?~～…]/g, '').toLowerCase();
  const t = norm(text);
  return t ? list.find(w => norm(w.text) === t) : undefined;
}
