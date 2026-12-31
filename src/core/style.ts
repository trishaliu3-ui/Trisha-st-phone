/**
 * 所有 App 共用的“像真人、不 OOC、不剧透、不套路”规则，以及生成结果的程序检查。
 * 规则写进每个 App 的提示词；检查在提议生效前做，不额外调用模型。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import type { Archive, Person } from './types.ts';
import { onlineText, type OnlineStyle } from './online.ts';
import { memoFor } from './memo.ts';
import { storyNow, timeline } from './clock.ts';
import { weatherLine } from './weather.ts';
import { deletedSeenBy, peekKnownBy } from './knowing.ts';
import { snoopLine } from './their-phone.ts';

/** 写进每个 App 提示词的共用规则 */
export { FEATURE_RULES, layered, SHARED_RULES, STYLE_SLOT } from './layers.ts';
import { SHARED_RULES } from './layers.ts';


/** 人物资料行末尾附加：{{user}} 记下的注意事项 */
export function personNotes(p: Person): string {
  return p.donts?.length ? `｜{{user}} 记下的注意事项：${p.donts.join('；')}` : '';
}

/**
 * 出现就丢掉的说法（可以在设置里加自己的）：
 * - 旁白词：手机上的人不会给自己写神态，出现这些说明模型在写小说
 * - 控制、威胁：除非人设如此，否则不该出现在手机消息里
 */
export const CLICHES = [
  // 旁白词
  '眼底闪过', '眸色暗了', '嘴角勾起', '勾起唇角', '唇角微扬', '低笑一声', '轻笑一声', '喉结上下', '指节泛白', '激起涟漪',
  // 控制、威胁
  '只能是我的', '我的女人', '我的男人', '女人，你', '不许离开', '不准离开', '敢走试试', '打断你的腿', '把你关起来', '把你锁起来',
];
let extraBans: string[] = [];
/** 设置里自己加的禁用词 */
export function setExtraBans(list: string[]): void {
  extraBans = list.map(x => x.trim()).filter(x => x.length >= 2).slice(0, 200);
}

const ACTION = /(^|[\s。，！？!?])\*[^*\n]{1,40}\*|[（(](?:笑|叹气|摸|揉|轻声|低声|看着|抱|撇嘴|挑眉|歪头|点头|摇头|脸红|沉默)[^）)\n]{0,20}[）)]/;
const EMOJI = /\p{Extended_Pictographic}/gu;

function grams(s: string): Set<string> {
  const t = s.replace(/[\s\p{P}\p{S}]/gu, '');
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

/** 两句话的相似度（字符二元组的 Jaccard） */
export function similarity(a: string, b: string): number {
  const x = grams(a);
  const y = grams(b);
  if (x.size < 3 || y.size < 3) return a.trim() === b.trim() && a.trim().length > 4 ? 1 : 0;
  let n = 0;
  for (const g of x) if (y.has(g)) n++;
  return n / (x.size + y.size - n);
}

/** 这个人最近在手机上说过的话 */
export function recentTexts(a: Archive, chat: ChatView, actor: string, limit = 30): string[] {
  const out: string[] = [];
  for (let i = a.events.length - 1; i >= 0 && out.length < limit; i--) {
    const e = a.events[i]!;
    if (e.actor !== actor || !isEventEffective(a, e, chat)) continue;
    const t = e.payload.text;
    if (typeof t === 'string' && t.trim()) out.push(t);
  }
  return out;
}

/**
 * 检查人物要发的一段文字：动作描写、太长、表情太多、和自己最近说过的话几乎一样。
 * 返回拒绝原因；没问题返回 null。kind 决定长度上限（聊天短、帖子和信件长）。
 */
/** 人设里写了爱用表情 / 夹外语：风格检查跟着放宽，不把人设当成毛病拦下 */
export function styleAllowance(o: OnlineStyle | undefined): { emoji: boolean; foreign: boolean } {
  const t = `${o?.typing ?? ''} ${o?.diff ?? ''}`;
  const noEmoji = /(不用|不发|从不|没有|不爱用|不使用)[^，。；]{0,4}(表情|emoji|颜文字)/i.test(t);
  return {
    emoji: !noEmoji && /(大量|很多|爱用|常用|满屏|一堆)[^，。；]{0,6}(表情|emoji|颜文字|爱心|闪光)|emoji/i.test(t),
    foreign: /英语|英文|俄语|俄文|粤语|日语|韩语|法语|德语|西语|夹杂|外语|English/i.test(t),
  };
}

export function styleProblem(text: string, recent: string[], kind: 'chat' | 'post' | 'letter' = 'chat', chatMax = 160, persona?: OnlineStyle): string | null {
  const t = text.trim();
  if (!t) return null;
  if (ACTION.test(t)) return '有动作描写（手机消息不写 *动作*）';
  const allow = styleAllowance(persona);
  // 外文一个词好几个字母，同样的意思字数多不少
  const latin = (t.match(/[A-Za-z\u0400-\u04FF]/g)?.length ?? 0) / Math.max(1, t.length) > 0.5;
  const max = (kind === 'chat' ? chatMax : kind === 'post' ? 500 : 3000) * (allow.foreign || latin ? 1.8 : 1);
  if (t.length > max) return `太长了（${t.length} 字）`;
  const emoji = t.match(EMOJI)?.length ?? 0;
  if (kind !== 'letter' && emoji > 3 && emoji / Math.max(1, t.length) > (allow.emoji ? 0.5 : 0.12)) return '表情太多';
  if (t.length >= 6 && recent.some(r => similarity(r, t) >= 0.8)) return '和这个人最近说过的话几乎一样（重复）';
  const ban = [...CLICHES, ...extraBans].find(w => t.includes(w));
  if (ban) return `用了套路说法「${ban}」`;
  // 同一种开场：最近 5 句里已经有 2 句是同样的开头
  const head = t.replace(/[\s\p{P}]/gu, '').slice(0, 3);
  if (kind === 'chat' && head.length === 3 && recent.slice(0, 5).filter(r => r.replace(/[\s\p{P}]/gu, '').startsWith(head)).length >= 2) return `开头又是「${head}」（重复的开场）`;
  return null;
}

/** 这个人最近用得太多的说法（3~4 个字，在最近 12 句里出现 3 次以上），提示模型别再用 */
export function overused(recent: string[]): string[] {
  const count = new Map<string, number>();
  for (const r of recent.slice(0, 12)) {
    const t = r.replace(/[\s\p{P}\p{S}]/gu, '');
    const seen = new Set<string>();
    for (const n of [4, 3]) for (let i = 0; i + n <= t.length; i++) seen.add(t.slice(i, i + n));
    for (const g of seen) count.set(g, (count.get(g) ?? 0) + 1);
  }
  const hot = [...count].filter(([, n]) => n >= 3).sort((a, b) => b[0].length - a[0].length || b[1] - a[1]).map(([g]) => g);
  // 去掉被更长的说法包含的
  return hot.filter((g, i) => !hot.slice(0, i).some(x => x.includes(g))).slice(0, 5);
}

/** 人物资料行末尾的“分寸”：记下的注意事项 + 现在的关系阶段 + 最近用得太多的说法 */
let loreOf: (p: Person) => string = () => '';
/** 世界书里这个人的原文（宿主层按名字和别名找，有字数上限） */
export function setPersonLoreSource(fn: (p: Person) => string): void {
  loreOf = fn;
}

export interface GuardOpts {
  /** 最多多少字（默认 400）：放不下时先丢不重要的，世界书原文和记忆摘要截短 */
  budget?: number;
  /** 公开场合（广场）：不带只有 TA 和 {{user}} 知道的东西（记得的事、多久没联系） */
  publicOnly?: boolean;
}

/** 人物资料行的“预算”：这次在跟谁说话给多一些，其他人给少一些 */
export const GUARD_BUDGET = { focus: 1400, normal: 450, crowd: 220 };

export function personGuard(a: Archive, chat: ChatView, p: Person, opts: GuardOpts = {}): string {
  const budget = opts.budget ?? GUARD_BUDGET.normal;
  const here = storyNow(a, chat);
  // 每一块：显示顺序固定；放不下时按 pri 从小到大保留（越小越重要）；cut 的可以截短
  const parts: { order: number; pri: number; text: string; cut?: boolean }[] = [];
  const add = (order: number, pri: number, text: string, cut = false) => text && parts.push({ order, pri, text, cut });
  add(0, 1, onlineText(p));
  add(6, 0, personNotes(p));
  const st = [a.stages?.[p.id], a.stages?.[`${p.id}@mem`]].filter((x): x is { text: string; src: string; at: number } => !!x);
  if (st.length) add(7, 1, `｜现在和{{user}}的关系：${st.map(x => `${x.text}（${x.src}）`).join('；')}——态度要和这个阶段相符`);
  const over = overused(recentTexts(a, chat, p.id, 12));
  if (over.length) add(8, 2, `｜TA 最近用得太多的说法（别再用）：${over.join('、')}`);
  // 瞄到过 {{user}} 手机上的几个字（只知道这些）
  if (!opts.publicOnly) add(3, 1, peekKnownBy(a, chat, p.id), true);
  // 看过、后来被 {{user}} 删掉的帖子（删了，但 TA 记得）
  add(3, 2, deletedSeenBy(a, chat, p.id), true);
  // {{user}} 翻过 TA 的手机（6.3）
  if (!opts.publicOnly) add(3, 2, snoopLine(a, chat, p.id), true);
  if (!opts.publicOnly) {
    const memo = memoFor(a, chat, p.id)?.text;
    if (memo) add(4, 2, `｜TA 记得的事：${memo}`, true);
    // 多久没联系了（手机上）：太久没说话会生疏，也可能想念——按人设和关系来
    if (here.source !== 'real') {
      const last = lastContact(a, chat, p.id);
      const days = last !== null ? Math.floor((here.minutes - last) / 1440) : -1;
      if (days >= 3) add(1, 3, `｜你们在手机上已经 ${days} 天没联系了（按人设和关系：可能生疏一点、可能想念、也可能无所谓）`);
    }
  }
  // 异地：TA 那边的天气（“你那边下雪了吗”接得住）
  if (p.online?.city && p.online.city !== here.city && here.source !== 'real') {
    const away = weatherLine(a, chat, here, p.online.city);
    if (away) add(2, 3, `｜TA 在${p.online.city}（和{{user}}不在一个城市），那边：${away.replace(/^[^，]+，/, '')}`);
  }
  const lore = loreOf(p);
  if (lore) add(5, 4, `｜资料原文（世界书）：${lore}`, true);
  // 按重要程度装进预算
  let left = budget;
  const kept: typeof parts = [];
  for (const x of [...parts].sort((m, n) => m.pri - n.pri)) {
    if (x.text.length <= left) {
      kept.push(x);
      left -= x.text.length;
    } else if (x.cut && left > 60) {
      kept.push({ ...x, text: `${x.text.slice(0, left - 1)}…` });
      left = 0;
    }
  }
  return kept.sort((m, n) => m.order - n.order).map(x => x.text).join('');
}

/** 和这个人最后一次在手机上联系（私聊、通话）的剧情时间；没有返回 null */
export function lastContact(a: Archive, chat: ChatView, pid: string): number | null {
  const tl = timeline(a, chat);
  let last: number | null = null;
  for (const e of a.events) if ((e.type === 'dm.send' || e.type === 'call.log') && ((e.actor === 'user' && (e.payload.to === pid || e.payload.with === pid)) || (e.actor === pid && !e.payload.group)) && isEventEffective(a, e, chat)) last = tl.at.get(e.id) ?? last;
  return last;
}

