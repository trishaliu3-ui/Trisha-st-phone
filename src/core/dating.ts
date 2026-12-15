/**
 * 约会 App（像 Tinder，匿名，18 岁以上）：看照片刷卡片、喜欢 / 跳过、配对后聊天、约出来。
 * 大家来这里的目的都很直接（约会、约炮、短期、暧昧、偶尔有人认真找对象）；约好见面以后的事交给正文，由 {{user}} 决定。
 * - {{user}} 用匿名资料（网名、简介、标签），对方不知道是谁；对方也是匿名的陌生人。
 * - 打开“熟人也可能在用”后，人物列表里的人可能用匿名资料出现：TA 不知道对面是 {{user}}，{{user}} 也看不出来。
 * - 存在存档的 dating 里（不跟剧情回退）。只有 {{user}} 知道自己在用：不会告诉其他人物，只把概况告诉正文。
 */
import type { ChatView } from './archive.ts';
import { describeNow } from './context.ts';
import { chatTimeLabel, dayIndex, parts, parseStoryTime, storyNow, timeStr, toMinutes, WEEKDAYS } from './clock.ts';
import { layered } from './layers.ts';
import { GUARD_BUDGET, personGuard } from './style.ts';
import type { Archive } from './types.ts';
import { matchMeet, matchRevealed } from './dating-story.ts';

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
  /** 来这里想找什么 */
  wants?: string;
  /** 资料里的照片（每张一句描述） */
  photos?: string[];
  /** 身高、星座这类资料项 */
  height?: number;
  sign?: string;
  swiped?: 'pass' | 'like' | 'super';
  at: number;
}

export interface DatingMsg {
  who: 'me' | 'them';
  text: string;
  at: number;
  /** 发的时候的剧情时间（分钟）；旧数据没有 */
  st?: number;
}

export interface DatingMatch {
  id: string;
  msgs: DatingMsg[];
  /** 约好的见面：when / where 是原话，t 是换算出来的剧情时间（“明天晚上七点”在约的那一刻换成具体哪天几点） */
  meet?: { when: string; where: string; at: number; t?: number };
  /** 交换了微信（成了消息里的联系人）：对应的人物 ID */
  contact?: string;
  /** {{user}} 已经知道这个匿名的人是谁（交换微信时发现是熟人，或者正文里见过面） */
  revealed?: boolean;
  /** 已读到第几条 */
  read: number;
  ended?: 'me' | 'them';
  at: number;
}

export interface DatingState {
  me?: DatingMe;
  profiles: DatingProfile[];
  matches: DatingMatch[];
  /** 剧情里的人也可能在用（认识的人匿名出现，不认识的人就是普通网友） */
  known: boolean;
  /** 程序上次考虑让谁出现、模型怎么判断的（给设置页和生成记录看） */
  lastCandidate?: { pid: string; fits: boolean; why: string; at: number };
}

export const LOOKING = ['约会', '约炮', '短期关系', '暧昧聊天', '认真谈', '还不确定'];
const PROMPT_QS = ['第一次见面去哪', '我的绿灯', '我的红灯', '看对眼的标准', '周末晚上一般在', '最近一次心动', '介意的事', '一个冷知识', '你会因为什么右滑我'];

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

/** {{user}} 认不认识这个人：是联系人、或者导入时判断认识 */
export function acquainted(a: Archive, pid: string): boolean {
  return !!a.contacts[pid] || a.people[pid]?.knows === 'yes';
}

/** 剧情里可能出现在心动上的人（没出现过、没设“不会出现”、能用手机的） */
export function datingPool(a: Archive): string[] {
  const d = datingOf(a);
  const seen = new Set(d.profiles.map(p => p.person).filter(Boolean));
  return Object.values(a.people)
    .filter(p => !p.status && p.online?.dating !== 'no' && !seen.has(p.id))
    .map(p => p.id);
}

/**
 * 这次刷新要不要考虑让剧情里的人出现、考虑谁。由程序决定（不交给模型随便塞）：
 * 大部分刷新都不考虑；只有一个候选（单人卡）时更少；设了“会用”的人优先。
 * 挑中了也只是“考虑”：模型按人设、关系、剧情判断 TA 这时候会不会在这里，不会就不出现。
 */
export function pickCandidate(a: Archive, rnd: () => number = Math.random): string | null {
  if (!datingOf(a).known) return null;
  const pool = datingPool(a);
  if (!pool.length) return null;
  const chance = pool.length === 1 ? 0.12 : 0.2;
  if (rnd() > chance) return null;
  const weighted = pool.flatMap(id => (a.people[id]!.online?.dating === 'yes' ? [id, id, id] : [id]));
  return weighted[Math.floor(rnd() * weighted.length)] ?? null;
}

/** 把模型给的资料整理一下：成年、字段长度、不重复 */
export function cleanProfiles(a: Archive, list: unknown, now = Date.now(), candidate?: string): DatingProfile[] {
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
    // 只有程序这次挑中的那个人可以出现，而且只出现一次
    const person = typeof x.person === 'string' && x.person === candidate && a.people[x.person] && !a.people[x.person]!.status && !d.profiles.some(p => p.person === x.person) && !out.some(p => p.person === x.person) ? x.person : undefined;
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
      ...(x.wants ? { wants: String(x.wants).slice(0, 12) } : {}),
      ...(Array.isArray(x.photos) && x.photos.length ? { photos: x.photos.slice(0, 4).map(v => String(v).slice(0, 80)).filter(Boolean) } : {}),
      ...(Number(x.height) >= 140 && Number(x.height) <= 210 ? { height: Math.round(Number(x.height)) } : {}),
      ...(x.sign ? { sign: String(x.sign).slice(0, 6) } : {}),
      at: now,
    });
  }
  return out;
}

const RULES = layered(
  '心动',
  `你在“小手机”的约会 App（就是大家印象里的 Tinder，匿名，只有成年人）里工作。只输出一个 JSON 对象，不要其他文字。`,
  `- 大家来这里目的都很直接：多数人想约会、约炮、找短期关系或暧昧聊天，少数人说自己想认真谈。资料和聊天可以直说目的，不用装作来交朋友。
- 这是匿名平台：用网名，不写真名、学校、公司、住址。{{user}} 也是匿名的，没人知道 TA 是谁。
- 所有人都是成年人。可以调情、开带颜色的玩笑、直接问对方想要什么、约时间地点见面；见面以后发生什么不在 App 里写，交给正文。App 聊天里不写露骨的性描写。
- 不写强迫、威胁、骚扰别人不放；被拒绝了就算了，或者阴阳一句走人。对方也可以冷淡、已读不回、放鸽子、取消配对，这些都很正常。
- 资料像真人随手填的：照片是重点，简介往往一句话甚至空着，常见“180”“不回消息别配”“只看一眼”“夜猫子”这类写法；有人很会写，有人很无聊，有人写得很直白。不同的人语气完全不同，不要都是“温柔 / 有趣 / 爱旅行”。
- 资料符合剧情的世界观、时代、城市和{{user}}的筛选。`,
)

export function buildProfilesPrompt(a: Archive, chat: ChatView, names: { user: string; char: string }, lore: string, candidate?: string | null, story = ''): { system: string; user: string } {
  const d = datingOf(a);
  const me = d.me!;
  const seen = d.profiles.slice(-30).map(p => `${p.nick}（${p.age}）`).join('、') || '（无）';
  const cand = candidate ? a.people[candidate] : undefined;
  const known = cand
    ? `\n\n【这次可以考虑的一个剧情人物】\n- ${cand.id}｜${cand.name}：${cand.summary}${cand.speechStyle ? `｜说话风格：${cand.speechStyle}` : ''}${personGuard(a, chat, cand, { budget: GUARD_BUDGET.normal, publicOnly: true })}
${acquainted(a, cand.id) ? `TA 和{{user}}认识。如果 TA 出现：用匿名资料，网名、简介、照片都不能让{{user}}一眼认出是 TA；但说话方式、爱好要像 TA 本人在网上的样子（按上面“在手机上”的描述写 voice）。` : `TA 和{{user}}现在还不认识。如果 TA 出现，就是一个普通网友：资料像 TA 本人会写的，但设定里还没揭晓的秘密、身份、过去不能写出来。如果开场白、世界书或最近剧情已经安排了 TA 和{{user}}在别处相遇（比如转学、偶遇、工作上认识），就不要让 TA 在这里出现，免得抢掉剧情安排好的相遇。`}
先判断：按 TA 的性格、年龄、性别（{{user}}想认识：${me.want === 'all' ? '不限' : me.want === 'male' ? '男生' : '女生'}）、和{{user}}现在的关系、剧情处境，TA 这个时候会不会在约会软件上、会不会出现在{{user}}附近？性格上不会用（太传统、专一、不碰这些）、性别不符、已经和{{user}}在一起而性格不会这样做，都算不会。不会就不要让 TA 出现，不要硬塞；会的话写进 profiles，加 "person":"${cand.id}"。两种情况都要在 candidate 里写一句理由。`
    : '';
  const user = [
    `【当前剧情时间】\n${describeNow(storyNow(a, chat), a, chat)}`,
    `【世界观摘录（只用来决定平台和人像不像这个世界）】\n${lore.slice(0, 800) || '（无）'}`,
    `【{{user}} 的匿名资料】\n网名：${me.nick}｜${me.age} 岁｜想认识：${me.want === 'all' ? '不限' : me.want === 'male' ? '男生' : '女生'}｜想找：${me.looking}\n简介：${me.bio || '（没写）'}\n标签：${me.tags.join('、') || '（无）'}`,
    ...(cand && story ? [`【最近剧情（只用来判断上面那个人会不会出现）】\n${story}`] : []),
    `【已经刷到过的（不要重复）】\n${seen}${known}`,
    `任务：生成 6~8 个附近的人的资料卡。
- photos：2~3 张照片，每张一句客观描述（自拍、健身房镜子、旅行、和猫、看不清脸的氛围照……），第一张最重要；look 和第一张一样。
- wants：这个人来这里想找什么，从「${LOOKING.join('、')}」里选，和{{user}}想找的不必一样。
- bio：很短，可以空着；height、sign（星座）可选。
- prompts：可选的资料问题：${PROMPT_QS.join('、')}（每人挑 0~2 个回答，很多人懒得填）。
- interest 写 0.05~0.95：这个人看到{{user}}的资料后有多大可能也喜欢 TA（主要看照片和目的合不合，大多数人在 0.2~0.6）；likedMe 写 true 表示 TA 已经先喜欢了{{user}}（最多一两个）。
- voice 写这个人打字聊天的样子（一句话，比如“秒回，爱发语音”“打字慢，句号结尾”“很会撩”“三句不离约”）。
输出格式：{"profiles":[{"nick":"","gender":"male | female | other","age":0,"dist":0,"height":0,"sign":"","wants":"","bio":"","tags":[""],"photos":[""],"look":"","prompts":[{"q":"","a":""}],"voice":"","interest":0,"likedMe":false}]${cand ? ',"candidate":{"fits":false,"why":"一句理由"}' : ''}}`,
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
  const nowT = storyNow(a, chat);
  const now = nowT.minutes;
  const meet = matchMeet(a, chat, m);
  const revealed = matchRevealed(a, chat, m);
  const user = [
    `【你】网名「${p.nick}」｜${p.age} 岁${p.wants ? `｜来找：${p.wants}` : ''}｜${p.bio || '（简介空着）'}｜标签：${p.tags.join('、')}${p.prompts.length ? `\n资料问答：${p.prompts.map(x => `${x.q}：${x.a}`).join('；')}` : ''}\n打字的样子：${p.voice || '普通'}${
      person
        ? `\n你其实是 ${person.name}：${person.summary}${person.speechStyle ? `｜说话风格：${person.speechStyle}` : ''}${personGuard(a, chat, person, { budget: GUARD_BUDGET.focus, publicOnly: true })}\n${
            revealed
              ? '你们已经知道彼此是谁了（交换了联系方式或者见过面），按你们现在的真实关系说话。'
              : acquainted(a, person.id)
                ? '你在约会软件上用的是匿名身份，不会主动暴露自己是谁；你不知道对面这个匿名的人是谁，也不要猜成你认识的人，不要提只有你们俩才知道的事。'
                : '你和对面这个人在现实里不认识，就是在这里刚认识的网友；设定里还没揭晓的秘密、身份、过去不要说出来。'
          }`
        : ''
    }`,
    `【现在】\n${describeNow(nowT, a, chat)}`,
    `【对方的匿名资料（你只知道这些）】\n网名：${me.nick}｜${me.age} 岁｜想找：${me.looking}\n简介：${me.bio || '（没写）'}\n标签：${me.tags.join('、') || '（无）'}`,
    `【你们在 App 里的聊天】\n${m.msgs.slice(-24).map(x => `${msgStamp(x, now)}${x.who === 'me' ? '对方' : '你'}：${x.text}`).join('\n') || '（刚配对，还没说话）'}${m.msgs.some(x => x.st !== undefined) ? '\n（括号里是发消息的时间。隔了一段时间的话，先接上现在的情况，不要接着重复之前的话。）' : ''}`,
    `任务：对方刚发了消息（或者刚配对）。你来这里想找的是「${p.wants || '还不确定'}」，对对方的兴趣是 ${Math.round(p.interest * 100)}%。按你的性格、目的和此刻的时间决定怎么回：
- 可以回一两条，也可以晚点回（返回空数组）。节奏按约会软件的习惯来：看对眼的人很快就会调情、问对方想要什么、约时间地点；没兴趣的人回得敷衍、慢慢不回。
- 双方说定了见面（时间和地点都有了），写进 meet：{"when":"说定的时间（原话）","date":"YYYY-MM-DD","time":"HH:mm","where":"说定的地方"}，date 和 time 按【现在】换算成具体哪天几点。见面之后的事不在这里写。
- 兴趣很低、对方让你不舒服或者聊不下去，可以取消配对（unmatch 写 true，可以先说一句也可以直接走）。${meet ? `\n- 你们已经约了：${meet.t !== undefined ? `${meetRelation(meet.t, now)}，原话是“${meet.when}”` : meet.when}，在${meet.where}。按这个时间和现在的关系说话：还没到就确认、改时间、临时放鸽子或者聊见面的事；快到了就问到哪了、说自己在路上；已经过了就当见过面了（见面的经过在正文里，你不知道细节就别编），或者问对方怎么没来。` : ''}
输出格式：{"msgs":["<你发的消息>"],"meet":null,"unmatch":false}`,
  ].join('\n\n');
  const sub = (s: string) => s.replaceAll('{{user}}', names.user).replaceAll('{{char}}', names.char);
  return { system: sub(RULES), user: sub(user) };
}

/** 给正文的概况：只有 {{user}} 知道 */
export function datingSummary(a: Archive, who: (id: string) => string, now?: number, chat?: ChatView): string[] {
  const d = a.dating;
  if (!d?.me) return [];
  const live = d.matches.filter(m => !m.ended && m.msgs.length);
  if (!live.length) return [];
  const lines = [`{{user}} 在用一个匿名约会 App（类似 Tinder，只有 {{user}} 自己知道），网名「${d.me.nick}」，正在和 ${live.length} 个匿名的人聊天`];
  for (const m of live.slice(0, 4)) {
    const p = d.profiles.find(x => x.id === m.id);
    if (!p) continue;
    const last = m.msgs.at(-1)!;
    const meet = matchMeet(a, chat, m);
    lines.push(`  · 「${p.nick}」${p.age} 岁${p.wants ? `，来找「${p.wants}」` : ''}${meet ? `，约好了见面：${meet.t !== undefined ? meetRelation(meet.t, now ?? meet.t) : meet.when}，${meet.where}` : ''}，聊了 ${m.msgs.length} 条，最后一条是${last.who === 'me' ? '{{user}}' : '对方'}发的：${last.text.slice(0, 40)}${matchRevealed(a, chat, m) && p.person ? `（{{user}}已经知道 TA 就是 ${who(p.person)}）` : ''}`);
  }
  return lines;
}

const WD: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

/**
 * “明天晚上七点”“周六下午”“今晚8点” → 剧情时间（分钟）。按说这句话的那一刻（now）算。
 * 只有日子没有钟点时：说了晚上按 19:00，下午 15:00，上午 10:00，否则 14:00。看不懂返回 null。
 */
export function resolveWhen(text: string, now: number): number | null {
  const s = text.replace(/明晚/g, '明天晚上').replace(/今晚/g, '今天晚上').replace(/明早/g, '明天早上');
  const today = dayIndex(now);
  let day: number | null = null;
  let m: RegExpExecArray | null;
  if (/大后天/.test(s)) day = today + 3;
  else if (/后天/.test(s)) day = today + 2;
  else if (/明天|明儿|tomorrow/i.test(s)) day = today + 1;
  else if (/今天|今儿|tonight|today/i.test(s)) day = today;
  else if ((m = /(下+)?(?:个)?(?:周|星期|礼拜)([日天一二三四五六])/.exec(s))) {
    const wd = parts(now).wd;
    const target = WD[m[2]!]!;
    if (!m[1]) day = today + ((target - wd + 7) % 7);
    else {
      // 下周 X：下一个周一开始的那一周（周一是一周的第一天）
      const toMonday = (1 - wd + 7) % 7 || 7;
      day = today + toMonday + ((target + 6) % 7) + (m[1].length - 1) * 7;
    }
  } else if (/周末/.test(s)) day = today + (((6 - parts(now).wd + 7) % 7) || 0);
  const hasDate = /\d{4}[-/.年]\d{1,2}|[\d一二三四五六七八九十]{1,3}月[\d一二三四五六七八九十]{1,3}[日号]/.test(s);
  if (hasDate) return parseStoryTime(s, now);
  const t = parseStoryTime(s, now);
  let tod: number | null = t === null ? null : t % 1440;
  if (tod === null && day !== null) tod = /晚/.test(s) ? 19 * 60 : /下午/.test(s) ? 15 * 60 : /上午|早/.test(s) ? 10 * 60 : /中午/.test(s) ? 12 * 60 : 14 * 60;
  if (tod === null) return null;
  if (day === null) return t;
  return day * 1440 + tod;
}

/** 约定和现在的关系，给模型和界面看：“今天 19:00，还有 1 小时 40 分”“昨天 19:00，已经过了” */
export function meetRelation(t: number, now: number): string {
  const p = parts(t);
  const diffDay = dayIndex(t) - dayIndex(now);
  const dayWord = diffDay === 0 ? '今天' : diffDay === 1 ? '明天' : diffDay === 2 ? '后天' : diffDay === -1 ? '昨天' : `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}`;
  const left = t - now;
  const rel = left < -90 ? '已经过了' : left <= 0 ? '就是现在' : left < 60 ? `还有 ${left} 分钟` : left < 24 * 60 ? `还有 ${Math.floor(left / 60)} 小时${left % 60 ? ` ${left % 60} 分` : ''}` : `还有 ${Math.round(left / 1440)} 天`;
  return `${dayWord} ${timeStr(p)}（${rel}）`;
}

/** 模型给的 meet（可能带 date / time）→ 约定；按约的那一刻换算成剧情时间 */
export function toMeet(raw: { when?: unknown; where?: unknown; date?: unknown; time?: unknown }, now: number): { when: string; where: string; at: number; t?: number } | null {
  const when = String(raw.when ?? '').trim().slice(0, 40);
  const where = String(raw.where ?? '').trim().slice(0, 40);
  if (!when || !where) return null;
  const date = String(raw.date ?? '').trim();
  const time = String(raw.time ?? '').trim();
  const t = /^\d{1,4}-\d{1,2}-\d{1,2}$/.test(date) ? toMinutes(date, /^\d{1,2}:\d{2}$/.test(time) ? time : '19:00') : resolveWhen(when, now);
  return { when, where, at: Date.now(), ...(t !== null ? { t } : {}) };
}

/** 聊天记录里一条的时间标签 */
export function msgStamp(m: DatingMsg, now: number): string {
  return m.st === undefined ? '' : `(${chatTimeLabel(m.st, now)}) `;
}

/**
 * 快到约定时间时，单独提醒正文：今天有个约、对方长什么样、在 App 里说好了什么。
 * 去不去由 {{user}} 决定。匿名的人到底是谁，只在约定时间到了（{{user}} 可能已经在现场）才告诉正文，由正文写当面认出来的那一刻。
 */
export function datingMeetBlock(a: Archive, who: (id: string) => string, now: number, chat?: ChatView): string[] {
  const d = a.dating;
  if (!d?.me) return [];
  const out: string[] = [];
  for (const m of d.matches) {
    const meet = matchMeet(a, chat, m);
    const t = meet?.t;
    if (m.ended || !meet || t === undefined || now < t - 6 * 60 || now > t + 3 * 60) continue;
    const p = d.profiles.find(x => x.id === m.id);
    if (!p) continue;
    const said = m.msgs.slice(-6).map(x => `${x.who === 'me' ? '{{user}}' : p.nick}：${x.text}`).join(' / ');
    out.push(`- ${meetRelation(t, now)} 在「${meet.where}」见「${p.nick}」（${p.age} 岁${p.wants ? `，来找「${p.wants}」` : ''}）。照片上的样子：${(p.photos ?? [p.look]).filter(Boolean).join('；') || '（没有）'}。App 里最后聊的：${said}`);
    if (p.person && !matchRevealed(a, chat, m) && now >= t - 30) {
      out.push(`  如果{{user}}真的去了：到场的人其实是 ${who(p.person)}（${acquainted(a, p.person) ? '{{user}}认识 TA，但在 App 上没认出来；TA 也不知道对面是{{user}}' : '{{user}}之前不认识 TA'}）。当面认出来、或者第一次见面的那一刻交给正文写；{{user}}没去就不要提。`);
    }
  }
  if (!out.length) return [];
  return ['【今天的约会（约会软件上约的，只有{{user}}知道）】', ...out, '- 只是提醒有这个约：去不去、怎么去、见面以后怎样，都由{{user}}的输入决定，不要替{{user}}去或者不去。'];
}
