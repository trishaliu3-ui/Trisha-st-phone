/**
 * 约会 App（像 Tinder，匿名）：刷卡片、喜欢 / 跳过、配对后在 App 里聊天。
 * - {{user}} 用匿名资料（网名、简介、标签），对方不知道是谁；对方也是匿名的陌生人。
 * - 打开“熟人也可能在用”后，人物列表里的人可能用匿名资料出现：TA 不知道对面是 {{user}}，{{user}} 也看不出来。
 * - 存在存档的 dating 里（不跟剧情回退）。只有 {{user}} 知道自己在用：不会告诉其他人物，只把概况告诉正文。
 */
import type { ChatView } from './archive.ts';
import { describeNow } from './context.ts';
import { storyNow } from './clock.ts';
import { personNotes, SHARED_RULES } from './style.ts';
import type { Archive } from './types.ts';

export type Gender = 'male' | 'female' | 'other';
export type Want = 'all' | 'male' | 'female';

export interface DatingMe {
  nick: string;
  age: number;
  gender: Gender;
  want: Want;
  bio: string;
  tags: string[];
  looking: string;
  photo?: string;
}

export interface DatingProfile {
  id: string;
  nick: string;
  gender: Gender;
  age: number;
  dist: number;
  bio: string;
  tags: string[];
  prompts: { q: string; a: string }[];
  /** 照片上看得到的样子（文字） */
  look: string;
  /** 0~1：对 {{user}} 资料的兴趣（不显示） */
  interest: number;
  /** 已经喜欢了 {{user}}（{{user}} 右滑就直接配对） */
  likedMe?: boolean;
  /** 人物列表里的人用匿名资料出现（不显示） */
  person?: string;
  /** 平时说话的样子（给聊天用） */
  voice: string;
  swiped?: 'pass' | 'like' | 'super';
  at: number;
}

export interface DatingMsg {
  who: 'me' | 'them';
  text: string;
  at: number;
}

export interface DatingMatch {
  id: string;
  msgs: DatingMsg[];
  /** 已读到第几条 */
  read: number;
  ended?: 'me' | 'them';
  at: number;
}

export interface DatingState {
  me?: DatingMe;
  profiles: DatingProfile[];
  matches: DatingMatch[];
  /** 熟人也可能在用（人物列表里的人匿名出现） */
  known: boolean;
}

export const LOOKING = ['随便聊聊', '交朋友', '找搭子', '认真恋爱', '还没想好'];
const PROMPT_QS = ['周末通常在做什么', '最近单曲循环的歌', '一个没什么用的技能', '理想的第一次见面', '最受不了的事', '我会因为什么心动', '最近在追的东西', '如果有一天空闲'];

export function datingOf(a: Archive): DatingState {
  return (a.dating ??= { profiles: [], matches: [], known: false });
}

/** 喜欢 / 跳过：配对由资料生成时的兴趣决定（程序掷骰子），不再调用模型 */
export function swipe(d: DatingState, id: string, kind: 'pass' | 'like' | 'super', rnd = Math.random()): boolean {
  const p = d.profiles.find(x => x.id === id);
  if (!p || p.swiped) return false;
  p.swiped = kind;
  if (kind === 'pass') return false;
  const match = p.likedMe || rnd < Math.min(0.95, p.interest + (kind === 'super' ? 0.25 : 0));
  if (match && !d.matches.some(m => m.id === id)) d.matches.unshift({ id, msgs: [], read: 0, at: Date.now() });
  return match;
}

/** 把模型给的资料整理一下：成年、字段长度、不重复 */
export function cleanProfiles(a: Archive, list: unknown, now = Date.now()): DatingProfile[] {
  const d = datingOf(a);
  const arr = Array.isArray(list) ? list : Array.isArray((list as { profiles?: unknown[] })?.profiles) ? (list as { profiles: unknown[] }).profiles : [];
  const out: DatingProfile[] = [];
  const names = new Set(d.profiles.map(p => p.nick));
  const realNames = new Set(Object.values(a.people).flatMap(p => [p.name, ...p.aliases]));
  for (const x of arr.slice(0, 10) as Record<string, unknown>[]) {
    const nick = String(x?.nick ?? '').trim().slice(0, 20);
    const age = Math.round(Number(x?.age));
    if (!nick || names.has(nick) || !(age >= 18 && age <= 80)) continue;
    // 匿名：网名不能是真名
    if (realNames.has(nick)) continue;
    const person = typeof x.person === 'string' && d.known && a.people[x.person] && !a.people[x.person]!.status ? x.person : undefined;
    names.add(nick);
    out.push({
      id: `dt_${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      nick,
      gender: x.gender === 'male' || x.gender === 'female' ? x.gender : 'other',
      age,
      dist: Math.max(0.3, Math.min(80, Number(x.dist) || 3)),
      bio: String(x.bio ?? '').slice(0, 200),
      tags: (Array.isArray(x.tags) ? x.tags : []).map(String).filter(Boolean).slice(0, 6).map(t => t.slice(0, 10)),
      prompts: (Array.isArray(x.prompts) ? x.prompts : []).slice(0, 3).map(p => ({ q: String((p as { q?: string })?.q ?? '').slice(0, 30), a: String((p as { a?: string })?.a ?? '').slice(0, 120) })).filter(p => p.q && p.a),
      look: String(x.look ?? '').slice(0, 120),
      interest: Math.max(0.05, Math.min(0.95, Number(x.interest) || 0.4)),
      ...(x.likedMe === true ? { likedMe: true } : {}),
      ...(person ? { person } : {}),
      voice: String(x.voice ?? '').slice(0, 80),
      at: now,
    });
  }
  return out;
}

const RULES = `你在“小手机”的约会 App（类似 Tinder，匿名）里工作。只输出一个 JSON 对象，不要其他文字。

${SHARED_RULES}

约会 App 的规则：
- 这是一个匿名平台：大家用网名，不写真名、学校、公司、住址。{{user}} 也是匿名的，没人知道 TA 是谁。
- 所有人都是成年人（18 岁以上）。不写露骨内容，不写骚扰、强迫、PUA；对方可以冷淡、慢热、不回、取消配对，这些都是正常的。
- 资料要像真人随手写的：有人写得认真，有人只写一句，有人用梗，有人很无聊；不同的人用不同的语气，不要都套“温柔 / 有趣 / 爱旅行”的模板，也不要每个人都完美。
- 资料符合剧情的世界观、时代、城市和{{user}}的筛选。`;

export function buildProfilesPrompt(a: Archive, chat: ChatView, names: { user: string; char: string }, lore: string): { system: string; user: string } {
  const d = datingOf(a);
  const me = d.me!;
  const seen = d.profiles.slice(-30).map(p => `${p.nick}（${p.age}）`).join('、') || '（无）';
  const known = d.known
    ? `\n【熟人也可能在用】下面这些人如果按人设、年龄和处境确实可能在用约会软件，可以让其中最多一个用匿名资料出现（写 "person":"人物ID"），网名、简介不能透露真实身份，但说话方式、爱好要符合 TA 的人设；不合适就一个都不要放（已故、失踪、明显不会用的人不要放）。\n${Object.values(a.people)
        .filter(p => !p.status)
        .map(p => `- ${p.id}｜${p.name}：${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ''}`)
        .join('\n')}`
    : '';
  const user = [
    `【当前剧情时间】\n${describeNow(storyNow(a, chat))}`,
    `【世界观摘录（只用来决定平台和人像不像这个世界）】\n${lore.slice(0, 800) || '（无）'}`,
    `【{{user}} 的匿名资料】\n网名：${me.nick}｜${me.age} 岁｜想认识：${me.want === 'all' ? '不限' : me.want === 'male' ? '男生' : '女生'}｜想找：${me.looking}\n简介：${me.bio || '（没写）'}\n标签：${me.tags.join('、') || '（无）'}`,
    `【已经刷到过的（不要重复）】\n${seen}${known}`,
    `任务：生成 6~8 个附近的人的资料卡。可选的资料问题：${PROMPT_QS.join('、')}（每人挑 1~3 个回答）。
interest 写 0.05~0.95：这个人看到{{user}}的资料后有多大可能也喜欢 TA（按两人资料合不合，大多数人在 0.2~0.6）；likedMe 写 true 表示 TA 已经先喜欢了{{user}}（最多一两个）。voice 写这个人打字聊天的样子（一句话）。look 写照片上看得到的样子（一句，客观）。
输出格式：{"profiles":[{"nick":"","gender":"male | female | other","age":0,"dist":0,"bio":"","tags":[""],"prompts":[{"q":"","a":""}],"look":"","voice":"","interest":0,"likedMe":false}]}`,
  ].join('\n\n');
  const sub = (s: string) => s.replaceAll('{{user}}', names.user).replaceAll('{{char}}', names.char);
  return { system: sub(RULES), user: sub(user) };
}

export function buildDatingChatPrompt(a: Archive, chat: ChatView, matchId: string, names: { user: string; char: string }): { system: string; user: string } | null {
  const d = datingOf(a);
  const p = d.profiles.find(x => x.id === matchId);
  const m = d.matches.find(x => x.id === matchId);
  if (!p || !m || !d.me) return null;
  const person = p.person ? a.people[p.person] : undefined;
  const me = d.me;
  const user = [
    `【你】网名「${p.nick}」｜${p.age} 岁｜${p.bio}｜标签：${p.tags.join('、')}${p.prompts.length ? `\n资料问答：${p.prompts.map(x => `${x.q}：${x.a}`).join('；')}` : ''}\n打字的样子：${p.voice || '普通'}${
      person ? `\n你其实是 ${person.name}：${person.summary}${person.speechStyle ? `｜说话风格：${person.speechStyle}` : ''}${personNotes(person)}\n你在约会软件上用的是匿名身份，不会主动暴露自己是谁；你不知道对面这个匿名的人是谁，也不要猜成你认识的人。` : ''
    }`,
    `【现在】\n${describeNow(storyNow(a, chat))}`,
    `【对方的匿名资料（你只知道这些）】\n网名：${me.nick}｜${me.age} 岁｜想找：${me.looking}\n简介：${me.bio || '（没写）'}\n标签：${me.tags.join('、') || '（无）'}`,
    `【你们在 App 里的聊天】\n${m.msgs.slice(-24).map(x => `${x.who === 'me' ? '对方' : '你'}：${x.text}`).join('\n') || '（刚配对，还没说话）'}`,
    `任务：对方刚发了消息（或者刚配对）。按你的性格、对对方的兴趣（${Math.round(p.interest * 100)}%）和此刻的时间决定怎么回：可以回一两条，可以晚点回（返回空数组），兴趣很低或者对方让你不舒服可以取消配对（unmatch 写 true，最好先说一句）。刚认识的陌生人不会马上很热情，也不会马上要联系方式或见面。
输出格式：{"msgs":["<你发的消息>"],"unmatch":false}`,
  ].join('\n\n');
  const sub = (s: string) => s.replaceAll('{{user}}', names.user).replaceAll('{{char}}', names.char);
  return { system: sub(RULES), user: sub(user) };
}

/** 给正文的概况：只有 {{user}} 知道 */
export function datingSummary(a: Archive, who: (id: string) => string): string[] {
  const d = a.dating;
  if (!d?.me) return [];
  const live = d.matches.filter(m => !m.ended && m.msgs.length);
  if (!live.length) return [];
  const lines = [`{{user}} 在用一个匿名约会 App（只有 {{user}} 自己知道），网名「${d.me.nick}」，正在和 ${live.length} 个匿名的人聊天`];
  for (const m of live.slice(0, 4)) {
    const p = d.profiles.find(x => x.id === m.id);
    if (!p) continue;
    const last = m.msgs.at(-1)!;
    lines.push(`  · 「${p.nick}」${p.age} 岁，聊了 ${m.msgs.length} 条，最后一条是${last.who === 'me' ? '{{user}}' : '对方'}发的：${last.text.slice(0, 40)}${p.person ? `（这个匿名的人其实是 ${who(p.person)}；TA 不知道对面是 {{user}}，{{user}} 也不知道是 TA）` : ''}`);
  }
  return lines;
}
