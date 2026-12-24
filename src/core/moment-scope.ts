/**
 * 朋友圈“谁可以看”和“提醒谁看”（4.8）。纯逻辑，不引用别的模块。
 *
 * - 谁可以看：公开 / 私密（仅自己）/ 部分可见（只给选中的人）/ 不给谁看（选中的人看不到）。
 * - 提醒谁看：发的时候点名几个人，TA 们会收到“提醒你看”，更可能来看、来评论。只能提醒看得到这条的人。
 * - 朋友查看范围（三天可见）：你设了“最近三天”，人物只看得到你最近三天（剧情时间）发的动态。
 *
 * 只管 {{user}} 发的动态；人物发的动态你都看得到（人物屏蔽你的，本来就不会出现在你手机里）。
 */

export type MomentVis = 'all' | 'private' | 'only' | 'except';

export interface MomentScope {
  vis: MomentVis;
  /** 部分可见：能看的人；不给谁看：看不到的人 */
  people: string[];
  /** 提醒谁看 */
  remind: string[];
}

/** 朋友查看范围 */
export type MomentRange = 'all' | '180d' | '30d' | '3d';

export const RANGE_DAYS: Record<MomentRange, number> = { all: 0, '180d': 180, '30d': 30, '3d': 3 };
export const RANGE_LABEL: Record<MomentRange, string> = { all: '全部', '180d': '最近半年', '30d': '最近一个月', '3d': '最近三天' };
export const VIS_LABEL: Record<MomentVis, string> = { all: '公开', private: '私密', only: '部分可见', except: '不给谁看' };

/** 一次最多点名几个人（部分可见、不给谁看、提醒谁看各自） */
export const MAX_SCOPE = 30;
export const MAX_REMIND = 10;

const ids = (v: unknown, max: number): string[] => (Array.isArray(v) ? [...new Set(v.map(x => String(x)).filter(Boolean))].slice(0, max) : []);

export function readRange(v: unknown): MomentRange {
  return v === '180d' || v === '30d' || v === '3d' ? v : 'all';
}

/** 从 moment.post 的 payload 读出范围（老存档只有 all / private） */
export function readScope(payload: Record<string, unknown>): MomentScope {
  const v = payload.visibility;
  const vis: MomentVis = v === 'private' || v === 'only' || v === 'except' ? v : 'all';
  const people = vis === 'only' || vis === 'except' ? ids(payload.scope, MAX_SCOPE) : [];
  const remind = vis === 'private' ? [] : ids(payload.remind, MAX_REMIND);
  return { vis, people, remind };
}

/** 选中的人在不在这条的范围里（不看剧情时间、不看是不是联系人） */
export function inScope(s: Pick<MomentScope, 'vis' | 'people'>, pid: string): boolean {
  if (s.vis === 'private') return false;
  if (s.vis === 'only') return s.people.includes(pid);
  if (s.vis === 'except') return !s.people.includes(pid);
  return true;
}

/** 发的时间在不在朋友查看范围里（剧情时间，分钟）；不知道时间时算在里面 */
export function inRange(postedAt: number | undefined, now: number | undefined, range: MomentRange): boolean {
  const days = RANGE_DAYS[range];
  if (!days || postedAt === undefined || now === undefined) return true;
  return now - postedAt <= days * 24 * 60;
}

/**
 * 你发朋友圈时整理范围：只留联系人；部分可见一个人都没选就当私密；不给谁看一个人都没选就当公开；
 * 提醒的人只留看得到的。
 */
export function cleanScope(vis: MomentVis, people: string[], remind: string[], isContact: (pid: string) => boolean): MomentScope {
  const ppl = [...new Set(people)].filter(isContact).slice(0, MAX_SCOPE);
  let v: MomentVis = vis;
  if (v === 'only' && !ppl.length) v = 'private';
  if (v === 'except' && !ppl.length) v = 'all';
  const kept = v === 'only' || v === 'except' ? ppl : [];
  const rem = v === 'private' ? [] : [...new Set(remind)].filter(p => isContact(p) && inScope({ vis: v, people: kept }, p)).slice(0, MAX_REMIND);
  return { vis: v, people: kept, remind: rem };
}

/** 写进 moment.post payload 的部分 */
export function scopePayload(s: MomentScope): Record<string, unknown> {
  return { visibility: s.vis, ...(s.people.length ? { scope: s.people } : {}), ...(s.remind.length ? { remind: s.remind } : {}) };
}

/** 动态下面那行小字（只有你自己看得到） */
export function scopeLabel(s: MomentScope, name: (pid: string) => string): string {
  const list = (xs: string[]) => (xs.length > 3 ? `${xs.slice(0, 3).map(name).join('、')}等 ${xs.length} 人` : xs.map(name).join('、'));
  const parts: string[] = [];
  if (s.vis === 'private') parts.push('仅自己可见');
  else if (s.vis === 'only') parts.push(`部分可见：${list(s.people)}`);
  else if (s.vis === 'except') parts.push(`不给谁看：${list(s.people)}`);
  if (s.remind.length) parts.push(`提醒了 ${list(s.remind)}`);
  return parts.join(' · ');
}

/** 给模型看的标注（跟在动态后面） */
export function scopeNote(s: MomentScope, name: (pid: string) => string, outOfRange = false): string {
  const parts: string[] = [];
  if (s.vis === 'private') parts.push('仅自己可见，别人看不到');
  else if (s.vis === 'only') parts.push(`只有 ${s.people.map(name).join('、')} 看得到`);
  else if (s.vis === 'except') parts.push(`${s.people.map(name).join('、')} 看不到这条`);
  if (outOfRange) parts.push('超过{{user}}设的朋友查看范围，现在别人都看不到了');
  else if (s.remind.length) parts.push(`{{user}}提醒了 ${s.remind.map(name).join('、')} 来看`);
  return parts.length ? `（${parts.join('；')}）` : '';
}

/** 给模型的规则（正面写法）：只在有分组可见或提醒的动态时带上 */
export const SCOPE_RULE = `朋友圈的“谁可以看”：动态后面写了只有谁看得到、谁看不到的，只让看得到的人点赞、评论、提起它；被{{user}}提醒来看的人，像收到提醒一样很快来看，按性格和关系决定点赞、评论还是私聊说一句。`;
