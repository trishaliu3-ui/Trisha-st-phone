/**
 * 6.3 翻 TA 的手机（设计见 docs/翻TA的手机设计.md）。
 * - 程序直接拿的：TA 发的朋友圈（含仅自己可见）、TA 的广场账号和帖子、和你的私聊条数；
 * - 模型写的：相册、备忘录、搜索记录、浏览记录、购物车、屏幕使用时间，存成 their.phone 事件（跟剧情回退）；
 * - 只给模型 TA 在场的资料，写出来的再用“串台检查”过一遍；
 * - 翻过以后，TA 的人物资料行多一句（snoopLine）。
 */
import { isEventEffective, idSet, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type Outcome } from './apply.ts';
import { dateStr, parts, storyNow } from './clock.ts';
import { groupStates, momentStates, type Moment } from './social.ts';
import { squareState, type SqAccount, type SqPost } from './square.ts';
import type { Proposal } from './protocol.ts';
import { PROTOCOL_VERSION, type Archive, type Person, type PhoneEvent } from './types.ts';
import type { WorldKind } from './world-style.ts';

export type SnoopMode = 'secret' | 'shown';

export interface TheirPhone {
  photos: string[];
  notes: { title: string; text: string }[];
  searches: string[];
  browse: string[];
  cart: string[];
  screen: { app: string; minutes: number }[];
}

/** 每块最多几条、每条最多几个字 */
export const THEIR_PHONE_MAX = { photos: 6, notes: 4, searches: 8, browse: 5, cart: 4, screen: 6 } as const;
const LEN = { photo: 60, title: 20, note: 160, search: 30, browse: 40, cart: 30, app: 12 };
/** 串台检查：连续几个字对上就算 */
export const LEAK_RUN = 8;

const norm = (s: string) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');

function str(v: unknown, max: number): string {
  const t = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function list(v: unknown, max: number, len: number): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of v) {
    const t = str(typeof x === 'object' && x ? ((x as any).text ?? (x as any).desc ?? (x as any).name ?? (x as any).title ?? '') : x, len);
    const k = norm(t);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** 清洗模型给的内容：条数、字数、去重；分钟数限制在 1~1440 */
export function cleanTheirPhone(raw: unknown): TheirPhone {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const notes: TheirPhone['notes'] = [];
  const seenNote = new Set<string>();
  for (const n of Array.isArray(r.notes) ? r.notes : []) {
    const title = str(typeof n === 'object' && n ? (n as any).title : '', LEN.title);
    const text = str(typeof n === 'object' && n ? (n as any).text : n, LEN.note);
    const k = norm(title + text);
    if (!k || seenNote.has(k)) continue;
    seenNote.add(k);
    notes.push({ title: title || text.slice(0, 10), text });
    if (notes.length >= THEIR_PHONE_MAX.notes) break;
  }
  const screen: TheirPhone['screen'] = [];
  const seenApp = new Set<string>();
  for (const s of Array.isArray(r.screen) ? r.screen : []) {
    if (!s || typeof s !== 'object') continue;
    const app = str((s as any).app ?? (s as any).name, LEN.app);
    const minutes = Math.round(Number(String((s as any).minutes ?? '').replace(/[^\d.]/g, '')));
    if (!app || seenApp.has(norm(app)) || !(minutes > 0)) continue;
    seenApp.add(norm(app));
    screen.push({ app, minutes: Math.min(1440, minutes) });
    if (screen.length >= THEIR_PHONE_MAX.screen) break;
  }
  screen.sort((x, y) => y.minutes - x.minutes);
  return {
    photos: list(r.photos, THEIR_PHONE_MAX.photos, LEN.photo),
    notes,
    searches: list(r.searches, THEIR_PHONE_MAX.searches, LEN.search),
    browse: list(r.browse, THEIR_PHONE_MAX.browse, LEN.browse),
    cart: list(r.cart, THEIR_PHONE_MAX.cart, LEN.cart),
    screen,
  };
}

export function phoneEmpty(p: TheirPhone): boolean {
  return !p.photos.length && !p.notes.length && !p.searches.length && !p.browse.length && !p.cart.length && !p.screen.length;
}

function effectiveEvents(a: Archive, chat: ChatView): PhoneEvent[] {
  const gone = idSet(a.deletedEvents);
  return a.events.filter(e => isEventEffective(a, e, chat) && !gone.has(e.id) && e.status !== 'needs_info');
}

/**
 * TA 不在场的聊天原文：你和别人的私聊、TA 不在的群聊（最近 300 条）。
 * 这些内容不会出现在 TA 的手机上。
 */
export function absentTexts(a: Archive, chat: ChatView, pid: string): string[] {
  const groups = groupStates(a, chat);
  const out: string[] = [];
  for (const e of effectiveEvents(a, chat)) {
    const text = String(e.payload.text ?? '');
    if (!text) continue;
    if (e.type === 'dm.send' && !e.payload.group) {
      if (e.actor !== pid && e.payload.to !== pid) out.push(text);
    } else if (e.type === 'group.send') {
      const g = groups.get(String(e.payload.group));
      if (!g || !g.members.includes(pid)) out.push(text);
    }
  }
  return out.slice(-300);
}

/** 把不在场的原文切成长度 n 的片段，方便查 */
export function leakIndex(texts: string[], n = LEAK_RUN): Set<string> {
  const set = new Set<string>();
  for (const t of texts) {
    const s = norm(t);
    for (let i = 0; i + n <= s.length; i++) set.add(s.slice(i, i + n));
  }
  return set;
}

export function leaks(text: string, index: Set<string>, n = LEAK_RUN): boolean {
  if (!index.size) return false;
  const s = norm(text);
  for (let i = 0; i + n <= s.length; i++) if (index.has(s.slice(i, i + n))) return true;
  return false;
}

/** 去掉串台的条目（和 TA 不在场的聊天连续 8 个字对得上） */
export function dropLeaks(p: TheirPhone, index: Set<string>): { phone: TheirPhone; dropped: number } {
  let dropped = 0;
  const keep = (t: string) => {
    if (leaks(t, index)) {
      dropped++;
      return false;
    }
    return true;
  };
  const phone: TheirPhone = {
    photos: p.photos.filter(keep),
    notes: p.notes.filter(n => keep(`${n.title}${n.text}`)),
    searches: p.searches.filter(keep),
    browse: p.browse.filter(keep),
    cart: p.cart.filter(keep),
    screen: p.screen,
  };
  return { phone, dropped };
}

/** 能不能翻这个人的手机：设置开着、是联系人、人还在、现代 / 欧美世界 */
export function theirPhoneAllowed(a: Archive, pid: string, on: boolean, world: WorldKind): boolean {
  return on && world !== 'ancient' && !!a.people[pid] && !a.people[pid]!.status && !!a.contacts[pid];
}

/** 剧情里的今天 */
export function phoneDay(a: Archive, chat: ChatView): string {
  return dateStr(parts(storyNow(a, chat).minutes));
}

/** 这个人最近一份生效的“翻出来的手机” */
export function latestSnoop(a: Archive, chat: ChatView, pid: string): PhoneEvent | undefined {
  const list = a.events.filter(e => e.type === 'their.phone' && e.payload.person === pid && isEventEffective(a, e, chat));
  return list[list.length - 1];
}

export function phoneOf(e: PhoneEvent): TheirPhone {
  return cleanTheirPhone(e.payload);
}

/** 程序直接拿的：TA 发的朋友圈（含仅自己可见）、TA 的广场账号和帖子、和你的私聊条数 */
export function ownStuff(a: Archive, chat: ChatView, pid: string): { moments: Moment[]; square: { account: SqAccount; posts: SqPost[] }[]; dmCount: number } {
  const moments = momentStates(a, chat, { story: true })
    .filter(m => m.actor === pid)
    .sort((x, y) => y.seq - x.seq)
    .slice(0, 8);
  const st = squareState(a, chat, { story: true });
  const square: { account: SqAccount; posts: SqPost[] }[] = [];
  for (const acc of st.accounts.values()) {
    if (acc.person !== pid) continue;
    const posts = [...st.posts.values()].filter(p => p.author === acc.id).slice(-5).reverse();
    square.push({ account: acc, posts });
  }
  const dmCount = effectiveEvents(a, chat).filter(e => e.type === 'dm.send' && !e.payload.group && (e.actor === pid || e.payload.to === pid)).length;
  return { moments, square, dmCount };
}

// ---------- 提示词 ----------

const INTRO = `你在帮“小手机”插件写一个人物手机里的内容：{{user}} 拿到了 TA 的手机，正在翻看。你不写剧情，只按格式输出 TA 手机里的东西，程序校验后显示。`;
const RULES = `1. 手机里的一切都是 TA 自己做过、看过、存下的：拍的照片、记的备忘录、搜过的词、看过的网页、加进购物车的东西、各个 App 用了多久。写得像真人的手机：琐碎、具体、有生活痕迹，和 TA 的身份、作息、爱好、口吻、最近经历的事对得上。
2. TA 的心事可以从细节里透出来：深夜的一条搜索、删了又写的备忘录、一张反复拍的照片。和 TA 对 {{user}} 现在的关系、态度相符，起伏按人设来，可以有让人意外、让人心里一动、甚至有点不好解释的东西。
3. TA 只知道下方资料里 TA 在场的事。设定里写了、但剧情里还没揭开的秘密，只留蛛丝马迹（一条上锁的备忘录、一条看不懂的搜索、一张没头没尾的照片），让 {{user}} 起疑，答案留给正文。
4. 照片只写画面描述（像相册缩略图下的一句话）；屏幕使用时间写今天用得最多的几个 App 和分钟数，App 名字按这个世界常见的叫法。
5. 条数：相册 3~6、备忘录 2~4、搜索 4~8、浏览 2~5、购物车 1~4、屏幕使用时间 3~6。`;
const FORMAT = (id: string) => `只输出
<stphone_update>{"v":${PROTOCOL_VERSION},"proposals":[{"type":"their.phone","origin":"npc_initiative","actor":"${id}","phone":{"photos":["…"],"notes":[{"title":"…","text":"…"}],"searches":["…"],"browse":["…"],"cart":["…"],"screen":[{"app":"…","minutes":"<分钟数>"}]}}]}</stphone_update>`;

export interface TheirPhoneInput {
  userName: string;
  charName: string;
  lore: string;
  recentStory: { speaker: string; text: string }[];
  mode: SnoopMode;
  /** 人物资料行（personGuard，宿主拼好传进来，避免循环引用） */
  guard?: string;
}

function line(t: string, n = 60): string {
  return str(t, n);
}

export function buildTheirPhonePrompt(a: Archive, chat: ChatView, pid: string, input: TheirPhoneInput): { system: string; user: string } {
  const p = a.people[pid] as Person;
  const evs = effectiveEvents(a, chat);
  const who = (id: string) => (id === 'user' ? '{{user}}' : id === pid ? 'TA' : (a.people[id]?.name ?? '某人'));
  const dm = evs.filter(e => e.type === 'dm.send' && !e.payload.group && (e.actor === pid || e.payload.to === pid)).slice(-20);
  const groups = groupStates(a, chat);
  const inGroups = new Set([...groups.values()].filter(g => g.members.includes(pid)).map(g => g.id));
  const grp = evs.filter(e => e.type === 'group.send' && inGroups.has(String(e.payload.group))).slice(-12);
  const own = ownStuff(a, chat, pid);
  const prev = latestSnoop(a, chat, pid);
  const prevPhone = prev ? phoneOf(prev) : undefined;
  const now = storyNow(a, chat);
  const sections = [
    `【当前剧情时间】\n${now.source === 'real' ? '（没有剧情时间，按现在）' : `${phoneDay(a, chat)} ${String(parts(now.minutes).hh).padStart(2, '0')}:${String(parts(now.minutes).mm).padStart(2, '0')}`}`,
    `【是谁的手机】\n${p.id}｜${p.name}｜${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ''}${input.guard ?? ''}`,
    `【世界观（只用来决定 App 和物品像不像这个世界）】\n${input.lore ? input.lore.slice(0, 800) : '（无）'}`,
    `【TA 和 {{user}} 的私聊（最近）】\n${dm.map(e => `${who(e.actor)}：${line(String(e.payload.text ?? ''))}`).join('\n') || '（没有）'}`,
    `【TA 在的群里（最近）】\n${grp.map(e => `${groups.get(String(e.payload.group))?.name ?? '群'}｜${who(e.actor)}：${line(String(e.payload.text ?? ''))}`).join('\n') || '（没有）'}`,
    `【TA 发过的朋友圈】\n${own.moments.map(m => `${m.visibility === 'private' ? '（仅自己可见）' : ''}${line(m.text)}${m.image ? ` [图片：${line(m.image, 40)}]` : ''}`).join('\n') || '（没有）'}`,
    `【最近剧情】\n${input.recentStory.slice(-6).map(m => `${m.speaker}：${line(m.text, 200)}`).join('\n') || '（无）'}`,
    ...(prevPhone ? [`【上次翻到的（这次可以有变化，旧的东西可以还在）】\n搜索：${prevPhone.searches.join('、') || '无'}；备忘录：${prevPhone.notes.map(n => n.title).join('、') || '无'}`] : []),
    `任务：${input.mode === 'shown' ? 'TA 把手机递给 {{user}} 看（TA 知道 {{user}} 在看，真正不想给人看的东西可能早就删了或藏起来了）' : '{{user}} 趁 TA 不注意拿起了 TA 的手机（TA 不知道）'}。写出 TA 手机里现在的样子。`,
  ];
  const sub = (s: string) => s.replaceAll('{{user}}', input.userName).replaceAll('{{char}}', input.charName);
  return { system: sub([INTRO, RULES, FORMAT(p.id)].join('\n\n')), user: sub(sections.join('\n\n')) };
}

// ---------- 收下模型给的内容 ----------

/** their.phone 提议：只在这次请求就是翻这个人的手机时收（ctx.theirPhone） */
export function applyTheirPhone(a: Archive, p: Proposal, ctx: ApplyContext, resolvePerson: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  const want = ctx.theirPhone;
  if (!want) return { outcome: 'rejected', reason: '这次没有在翻谁的手机' };
  const pid = resolvePerson(p.actor);
  if (!pid || pid === 'failed' || pid !== want.person) return { outcome: 'rejected', reason: '不是这次翻的那个人' };
  if (a.events.some(e => e.type === 'their.phone' && e.source.requestId === ctx.source.requestId && isEventEffective(a, e, ctx.chat))) return { outcome: 'noop', reason: '这一次已经收过了' };
  const cleaned = cleanTheirPhone((p as { phone?: unknown }).phone);
  const { phone, dropped } = dropLeaks(cleaned, leakIndex(absentTexts(a, ctx.chat, pid)));
  if (phoneEmpty(phone)) return { outcome: 'rejected', reason: dropped ? '写出来的都是 TA 不该知道的' : '没写手机里的内容' };
  const e = pushEvent(a, ctx, { type: 'their.phone', origin: 'npc_initiative', actor: pid, payload: { person: pid, mode: want.mode, day: phoneDay(a, ctx.chat), ...phone, ...(dropped ? { dropped } : {}) } });
  return { outcome: 'committed', eventId: e.id };
}

// ---------- 翻过以后 ----------

/** 摘几条短的给提示词（搜索、备忘录标题、购物车） */
export function snoopGist(p: TheirPhone, n = 3): string[] {
  return [...p.searches.map(s => `搜过“${s}”`), ...p.notes.map(x => `备忘录“${x.title}”`), ...p.cart.map(c => `购物车里的“${c}”`)].slice(0, n);
}

/** 人物资料行：{{user}} 翻过 TA 的手机（只看最近一次） */
export function snoopLine(a: Archive, chat: ChatView, pid: string): string {
  const e = latestSnoop(a, chat, pid);
  if (!e) return '';
  const gist = snoopGist(phoneOf(e)).join('、');
  return e.payload.mode === 'shown'
    ? `｜TA 给{{user}}看过自己的手机（${String(e.payload.day ?? '')}），{{user}}看到了${gist || '一些日常的东西'}`
    : `｜{{user}}偷偷翻过 TA 的手机（${String(e.payload.day ?? '')}），看到了${gist || '一些日常的东西'}——TA 不知道；只有正文里写了被发现，TA 才会知道`;
}
