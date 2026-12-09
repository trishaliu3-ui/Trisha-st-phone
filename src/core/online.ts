/**
 * 每个人“手机上的样子”：话多话少、回复速度、打字习惯、线上和线下的差别、作息。
 * - 导入时从角色卡和世界书读出来，资料里没写、靠推测填的项会标出来（guessed），提醒你确认。
 * - 写给模型看（personGuard 里带上），程序也按它决定一次能发几条、每条多长、什么时候回。
 */
import type { Person } from './types.ts';

export type Talk = 'chatty' | 'normal' | 'quiet' | 'terse';
export type Speed = 'instant' | 'normal' | 'slow' | 'ghost';
/** 会不会主动找你 */
export type Initiative = 'often' | 'sometimes' | 'rarely' | 'never';
/** 发朋友圈 / 动态的频率 */
export type PostFreq = 'daily' | 'often' | 'rarely' | 'never';
/** 公开互动（别人动态下点赞、评论）的习惯 */
export type Social = 'active' | 'likes' | 'lurk' | 'none';

export interface OnlineStyle {
  talk?: Talk;
  speed?: Speed;
  /** 打字习惯：标点、表情、语气词、错字、爱不爱发语音 */
  typing?: string;
  /** 线上和线下的差别 */
  diff?: string;
  /** 睡觉时间，例如 23:30-07:30 */
  sleep?: string;
  /** 平时什么时候忙（没有课表时的补充说明） */
  busy?: string;
  /** 平时在哪个城市（和 {{user}} 不在一个城市时填，比如异地） */
  city?: string;
  /** 会不会用约会软件（心动里可能遇到 TA）：不填 = 按人设和剧情判断 */
  dating?: 'yes' | 'no';
  /** 会不会主动找你 */
  initiative?: Initiative;
  /** 发动态的频率 */
  posts?: PostFreq;
  /** 动态里一般发什么 */
  postStyle?: string;
  /** 公开互动习惯 */
  social?: Social;
  /** 爱打电话（语音、视频）胜过打字 */
  calls?: boolean;
  /** 头像大概是什么 */
  avatar?: string;
  /** 哪几项是推测的（资料里没写） */
  guessed?: (keyof OnlineStyle)[];
}

export const TALK_LABEL: Record<Talk, string> = { chatty: '话唠', normal: '普通', quiet: '话少', terse: '惜字如金' };
export const SPEED_LABEL: Record<Speed, string> = { instant: '秒回', normal: '正常', slow: '回得慢', ghost: '经常已读不回' };
export const INITIATIVE_LABEL: Record<Initiative, string> = { often: '常主动找你', sometimes: '偶尔主动', rarely: '很少主动', never: '几乎不主动' };
export const POSTS_LABEL: Record<PostFreq, string> = { daily: '天天发', often: '常发', rarely: '很少发', never: '从不发' };
export const SOCIAL_LABEL: Record<Social, string> = { active: '爱点赞评论', likes: '只点赞不评论', lurk: '只看不互动', none: '不碰别人的动态' };
export const ONLINE_FIELDS: { key: keyof OnlineStyle; label: string }[] = [
  { key: 'talk', label: '话多话少' },
  { key: 'speed', label: '回复速度' },
  { key: 'typing', label: '打字习惯' },
  { key: 'diff', label: '线上和线下的差别' },
  { key: 'sleep', label: '睡觉时间' },
  { key: 'busy', label: '平时什么时候忙' },
  { key: 'city', label: '在哪个城市' },
  { key: 'initiative', label: '会不会主动找你' },
  { key: 'posts', label: '发动态' },
  { key: 'postStyle', label: '动态里发什么' },
  { key: 'social', label: '在别人动态下' },
  { key: 'calls', label: '爱打电话' },
  { key: 'avatar', label: '头像' },
];

const TALKS = Object.keys(TALK_LABEL) as Talk[];
const SPEEDS = Object.keys(SPEED_LABEL) as Speed[];
const SLEEP_RE = /^(\d{1,2}):(\d{2})\s*[-~～到至]\s*(\d{1,2}):(\d{2})$/;

/** 模型给的 / 自己填的 → 干净的数据（认中文标签也认英文值） */
export function cleanOnline(raw: unknown): OnlineStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, list: T[], labels: Record<T, string>): T | undefined => {
    const s = String(v ?? '').trim();
    return list.find(k => k === s || labels[k] === s || (s && labels[k].includes(s)));
  };
  const out: OnlineStyle = {};
  const talk = pick(r.talk, TALKS, TALK_LABEL);
  const speed = pick(r.speed, SPEEDS, SPEED_LABEL);
  if (talk) out.talk = talk;
  if (speed) out.speed = speed;
  const ini = pick(r.initiative, Object.keys(INITIATIVE_LABEL) as Initiative[], INITIATIVE_LABEL);
  const posts = pick(r.posts, Object.keys(POSTS_LABEL) as PostFreq[], POSTS_LABEL);
  const social = pick(r.social, Object.keys(SOCIAL_LABEL) as Social[], SOCIAL_LABEL);
  if (ini) out.initiative = ini;
  if (posts) out.posts = posts;
  if (social) out.social = social;
  if (r.calls === true || r.calls === 'true' || r.calls === 'yes') out.calls = true;
  // 打字习惯、线上线下的差别可以写长一点：很多世界书把这些写得很细
  for (const k of ['typing', 'diff', 'busy', 'city', 'postStyle', 'avatar'] as const) {
    const v = String(r[k] ?? '').trim().slice(0, k === 'city' ? 20 : k === 'typing' || k === 'diff' ? 200 : 120);
    if (v) out[k] = v;
  }
  if (r.dating === 'yes' || r.dating === 'no') out.dating = r.dating;
  const sleep = String(r.sleep ?? '').trim().replace(/\s+/g, '');
  if (SLEEP_RE.test(sleep)) out.sleep = sleep;
  const g = Array.isArray(r.guessed) ? r.guessed.map(String) : [];
  const keys = ONLINE_FIELDS.map(f => f.key as string);
  const guessed = g.filter(k => keys.includes(k) && k in out) as (keyof OnlineStyle)[];
  if (guessed.length) out.guessed = guessed;
  return Object.keys(out).length ? out : undefined;
}

/** 写给模型看的一句 */
export function onlineText(p: Person): string {
  const o = p.online;
  if (!o) return '';
  const parts = [
    o.talk ? `话${o.talk === 'chatty' ? '很多（会连发好几条）' : o.talk === 'quiet' ? '少' : o.talk === 'terse' ? '极少（常常一两个字）' : '不多不少'}` : '',
    o.speed ? SPEED_LABEL[o.speed] : '',
    o.typing ?? '',
    o.initiative ? INITIATIVE_LABEL[o.initiative] : '',
    o.calls ? '爱直接打语音或视频，不爱打字' : '',
    o.posts ? `动态${POSTS_LABEL[o.posts]}${o.postStyle ? `（${o.postStyle}）` : ''}` : o.postStyle ? `动态里发：${o.postStyle}` : '',
    o.social ? `在别人动态下${SOCIAL_LABEL[o.social]}` : '',
    o.avatar ? `头像：${o.avatar}` : '',
    o.diff ? `线上和线下不一样：${o.diff}` : '',
  ].filter(Boolean);
  return parts.length ? `｜在手机上：${parts.join('；')}` : '';
}

/** 一次回复最多几条 */
export function maxPerReply(p: Person | undefined): number {
  switch (p?.online?.talk) {
    case 'chatty':
      return 6;
    case 'quiet':
      return 2;
    case 'terse':
      return 1;
    case 'normal':
      return 3;
    default:
      return 4;
  }
}

/** 一条消息最长多少字 */
export function maxLen(p: Person | undefined): number {
  switch (p?.online?.talk) {
    case 'chatty':
      return 200;
    case 'quiet':
      return 60;
    case 'terse':
      return 20;
    default:
      return 160;
  }
}

/** 睡觉时间段（一天里的分钟），没写返回 null */
export function sleepWindow(o: OnlineStyle | undefined): [number, number] | null {
  const m = SLEEP_RE.exec(o?.sleep ?? '');
  if (!m) return null;
  return [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])];
}

/** 这一刻（剧情时间，一天里的分钟）在不在睡觉；在的话返回醒来还要几分钟 */
export function asleepFor(o: OnlineStyle | undefined, minuteOfDay: number): number {
  const w = sleepWindow(o);
  if (!w) return 0;
  const [a, b] = w;
  const inside = a <= b ? minuteOfDay >= a && minuteOfDay < b : minuteOfDay >= a || minuteOfDay < b;
  if (!inside) return 0;
  return (b - minuteOfDay + 1440) % 1440 || 1440;
}
