/**
 * 任务 4.7：表白墙（以及二手墙、失物招领）。不做新 App。
 * 真人的手机里，表白墙是通讯录里一个“××表白墙”账号：私聊它投稿（匿名或署名），墙主每天定时统一发朋友圈，
 * 认识的人在下面起哄、猜是谁写的。二手、失物招领一样是这种账号。
 *
 * 这里是纯逻辑（不引用别的模块）：认学校 / 公司的名字给建议的墙名、定时发的时间、发出去的文字、自动回复、给模型的一段规则。
 * 谁投的稿：只有投稿人自己（和墙主）知道；署名的大家都知道。
 */

export type WallKind = 'confess' | 'market' | 'lost';

/** 存在人物上（Person.wall）：这是哪种墙，你投稿时默认匿名还是署名 */
export interface WallInfo {
  kind: WallKind;
  /** 投稿默认匿名（没写 = 匿名） */
  signed?: boolean;
}

export const WALL_LABEL: Record<WallKind, string> = { confess: '表白墙', market: '二手墙', lost: '失物招领' };

/** 一天里统一发墙的时间（分钟）：中午 12 点、晚上 9 点 */
export const WALL_SLOTS = [12 * 60, 21 * 60];
/** 投稿到发出至少隔多久（分钟）：墙主要看一眼 */
const MIN_GAP = 20;

type Setting = 'school-west' | 'school-cn' | 'college-cn' | 'school-jp' | 'office' | 'ancient' | 'plain';

function tally(text: string, re: RegExp, pick: (m: RegExpMatchArray) => string): string | null {
  const n = new Map<string, number>();
  for (const m of text.matchAll(re)) {
    const v = pick(m).trim();
    if (v) n.set(v, (n.get(v) ?? 0) + 1);
  }
  return [...n.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
}

const GENERIC = /^(这所|那所|一所|我们|他们|你们|本|该|某|哪所|什么|所在|这个|那个|整个|全|各|重点|普通|私立|公立|贵族|寄宿)/;

/** 设定里的学校 / 公司名字（出现最多的那个）；认不出返回 null */
export function placeName(text: string, setting: Setting): string | null {
  const t = text.slice(0, 60_000);
  if (setting === 'school-west') {
    return tally(t, /\b((?:[A-Z][a-z]+ ){0,2}[A-Z][a-z]+) (Academy|High School|Prep|School|College|University)\b/g, m => `${m[1]} ${m[2]}`.replace(/^(The|A|An|Our|My) /, ''));
  }
  if (setting === 'office') {
    const c = tally(t, /([\u4e00-\u9fa5A-Za-z]{2,8}?)(科技|集团|公司|传媒|资本|事务所|工作室)/g, m => `${m[1]}${m[2]}`);
    return c && !GENERIC.test(c) ? c : null;
  }
  const s = tally(t, /([\u4e00-\u9fa5]{2,6}?)(第[一二三四五六七八九十]{1,2}中学|实验中学|外国语学校|[一二三四五六七八九十]中|中学|高中|大学|学院)/g, m => `${m[1]!.replace(/^.*[在去到的是读上和跟从于]/, '')}${m[2]}`);
  if (!s || GENERIC.test(s) || s.length < 3) return null;
  // “××中学的”里认出的名字太长（带着城市名）也照用：真的墙常叫“××市一中表白墙”
  return s;
}

export interface WallIdea {
  kind: WallKind;
  name: string;
  /** 给模型的一句话（这是什么账号） */
  summary: string;
  /** 显示在建议下面 */
  note: string;
}

/** 墙的一句话设定：这是什么账号、什么时候发、墙主是谁没人知道 */
export function wallSummary(kind: WallKind, place: string): string {
  const where = place || '附近';
  if (kind === 'market') return `${where}大家都加的二手账号：收出闲置、求购的投稿，每天中午 12 点、晚上 9 点统一发朋友圈。墙主是谁没人知道。`;
  if (kind === 'lost') return `${where}的失物招领账号：收丢了东西、捡到东西的投稿，每天中午 12 点、晚上 9 点统一发朋友圈。墙主是谁没人知道。`;
  return `${where}大家都加的表白墙账号：收匿名或署名的投稿（表白、吐槽、寻人），每天中午 12 点、晚上 9 点统一发朋友圈。墙主是谁没人知道。`;
}

/** 按地方给建议的墙（古代架空没有这种东西，返回空） */
export function wallIdeas(setting: Setting, text: string): WallIdea[] {
  if (setting === 'ancient') return [];
  const place = placeName(text, setting);
  if (setting === 'school-west') {
    const p = place ?? 'School';
    return [
      { kind: 'confess', name: `${p} Confessions`, summary: wallSummary('confess', p), note: '匿名表白、吐槽，大家都在下面猜是谁' },
      { kind: 'market', name: `${p} Buy & Sell`, summary: wallSummary('market', p), note: '出闲置、求购' },
      { kind: 'lost', name: `${p} Lost & Found`, summary: wallSummary('lost', p), note: '丢了东西、捡到东西' },
    ];
  }
  const p = place ?? (setting === 'office' ? '园区' : setting === 'plain' ? '同城' : '校园');
  return [
    { kind: 'confess', name: `${p}表白墙`, summary: wallSummary('confess', p), note: '匿名表白、吐槽，大家都在下面猜是谁' },
    { kind: 'market', name: `${p}二手墙`, summary: wallSummary('market', p), note: '出闲置、求购' },
    { kind: 'lost', name: `${p}失物招领`, summary: wallSummary('lost', p), note: '丢了东西、捡到东西' },
  ];
}

/** 投稿后下一次发墙的时间（剧情分钟）：至少隔 20 分钟的下一个 12:00 或 21:00 */
export function nextSlot(t: number): number {
  const day = Math.floor(t / 1440) * 1440;
  for (let d = 0; d < 3; d++) for (const s of WALL_SLOTS) if (day + d * 1440 + s >= t + MIN_GAP) return day + d * 1440 + s;
  return t + 1440;
}

/** 发到朋友圈的那条文字 */
export function wallPostText(kind: WallKind, text: string, anon: boolean, sign: string): string {
  const head = kind === 'market' ? '【闲置】' : kind === 'lost' ? '【失物招领】' : anon ? '【匿名投稿】' : '【投稿】';
  const tail = anon || !sign.trim() ? '' : `\n——${sign.trim()}`;
  return `${head}${text.trim()}${tail}`;
}

function hhmm(m: number): string {
  const d = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(d / 60)).padStart(2, '0')}:${String(d % 60).padStart(2, '0')}`;
}

/** 墙的自动回复：收到了、什么时候发 */
export function ackText(kind: WallKind, slot: number, now: number, anon: boolean): string {
  const days = Math.floor(slot / 1440) - Math.floor(now / 1440);
  const when = `${days <= 0 ? '今天' : days === 1 ? '明天' : '后天'} ${hhmm(slot)}`;
  if (kind !== 'confess') return `收到～会在${when} 那一批统一发出`;
  return anon ? `收到～匿名投稿已排进${when} 那一批，不会透露投稿人` : `收到～署名投稿已排进${when} 那一批`;
}

/** 给模型看的：这条墙上的动态是谁投的、谁知道 */
export function wallPostNote(payload: Record<string, unknown>): string {
  const w = payload.wall as { anon?: boolean } | undefined;
  if (!w) return '（墙上的投稿，投稿人是谁没人知道，大家只能猜）';
  return w.anon
    ? '（{{user}}的匿名投稿：只有{{user}}自己知道是 TA 投的，别人只能猜，猜的可能不对）'
    : '（{{user}}的署名投稿，大家都知道是 TA）';
}

/** 给模型的规则（有墙的时候才带） */
export const WALL_RULE = `表白墙、二手墙、失物招领：人物列表里标着“公共账号”的是学校或附近大家都加的墙，不是人物，只用 moment.post 发墙上的投稿（actor 写墙的 ID，一批最多一条，像真的投稿：表白、吐槽、寻人、出闲置、找东西，开头写【匿名投稿】【投稿】【闲置】【失物招领】这类标记）。{{user}}的投稿由程序定时发，墙的私聊回复也由程序发。墙上的动态发出来以后，加了这个墙的认识的人可以按性格在下面评论：起哄、@ 被表白的人、猜是谁写的、被猜中的人否认或者装没看见，大多数人只是看看。投稿人是谁，只有投稿人自己知道：署名的才算公开，匿名的别人只能猜。`;
