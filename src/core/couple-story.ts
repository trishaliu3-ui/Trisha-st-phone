/**
 * 6.2d 情侣空间和剧情接上：TA 的回答、TA 提的愿望、剧情里做到了的事。
 * - 这三样都是事件（couple.answer / couple.wish / couple.done），挂在那一楼上，重新生成、回退剧情时自动作废；
 * - 你自己的回答、你加的愿望、你手动打的勾存在 archive.couple 里（你的操作，不回退）；
 * - 显示和提示词都用 coupleSpaceOf 合起来的那一份。
 * 设计见 docs/情侣空间设计.md 第四、六节。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import { pushEvent, type ApplyContext, type Outcome } from './apply.ts';
import { dateStr, parts, storyNow } from './clock.ts';
import { openWishes, questionFor, sameWish, spaceState, type CoupleSpace, type CoupleWish, type SpaceState } from './couple.ts';
import type { Proposal } from './protocol.ts';
import type { Archive, PhoneEvent } from './types.ts';
import type { WorldKind } from './world-style.ts';

export const COUPLE_TYPES = new Set(['couple.answer', 'couple.wish', 'couple.done']);
const MAX_ANSWER = 200;
const MAX_WISH = 40;
/** 提示词里最多带几个人的空间（正文后更新时可能不止一个人） */
export const COUPLE_PROMPT_PEOPLE = 2;

function coupleEvents(a: Archive, chat: ChatView, personId: string): PhoneEvent[] {
  return a.events.filter(e => COUPLE_TYPES.has(e.type) && e.payload.person === personId && isEventEffective(a, e, chat));
}

/** 剧情里的今天（YYYY-MM-DD）和分钟数 */
export function coupleToday(a: Archive, chat: ChatView): { key: string; minutes: number } {
  const now = storyNow(a, chat).minutes;
  return { key: dateStr(parts(now)), minutes: now };
}

/**
 * 合起来的空间：你存的那份 + 这条剧情线上生效的 TA 的事件。
 * - TA 的回答填进对应那天的 theirs（那天你还没答也会建一条，界面按“两人都答了才揭晓”显示）；
 * - TA 提的愿望接在清单后面，ID 就是事件 ID，by 是 TA；
 * - 剧情里做到了：给那一条打勾，带上依据原句；
 * - 你在界面上删掉、取消打勾的事件记在 dismissed 里，合的时候跳过。
 */
export function coupleSpaceOf(a: Archive, chat: ChatView, personId: string): CoupleSpace {
  const base = a.couple?.spaces[personId];
  const sp: CoupleSpace = { ...(base ?? {}), qa: (base?.qa ?? []).map(x => ({ ...x })), wishes: (base?.wishes ?? []).map(w => ({ ...w })) };
  const gone = new Set(base?.dismissed ?? []);
  for (const e of coupleEvents(a, chat, personId)) {
    if (gone.has(e.id)) continue;
    if (e.type === 'couple.answer') {
      const day = String(e.payload.day ?? '');
      let q = sp.qa.find(x => x.day === day);
      if (!q) sp.qa.push((q = { day, qid: String(e.payload.qid ?? '') }));
      if (!q.theirs) q.theirs = String(e.payload.text ?? '');
    } else if (e.type === 'couple.wish') {
      sp.wishes.push({ id: e.id, text: String(e.payload.text ?? ''), by: personId });
    } else if (e.type === 'couple.done') {
      const w = sp.wishes.find(x => x.id === e.payload.wish);
      if (w && !w.done) w.done = { at: Number(e.payload.at ?? 0), eventId: e.id, quote: String(e.payload.quote ?? '') };
    }
  }
  for (const [id, at] of Object.entries(base?.marks ?? {})) {
    const w = sp.wishes.find(x => x.id === id);
    if (w && !w.done) w.done = { at };
  }
  sp.qa.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
  return sp;
}

/** 这个人的空间现在怎么显示（界面和提示词共用；on 是设置里的总开关） */
export function coupleStateIn(a: Archive, personId: string, on: boolean): SpaceState {
  return spaceState({
    on,
    space: a.couple?.spaces[personId],
    stages: [a.stages?.[personId]?.text, a.stages?.[`${personId}@mem`]?.text],
    gone: !!a.people[personId]?.status,
  });
}

// ---------- 提示词 ----------

/** 只在【情侣空间】这一段出现时带的规则（正面写法；界限只在最后一句，附原因） */
export const COUPLE_RULE =
  '情侣空间（只对【情侣空间】里列出的人）：这是{{user}}和 TA 两个人的小空间，用来记你们俩之间真的发生的事。' +
  '今天的问题 TA 还没答时，TA 可以在合适的时候按自己的性格答一次（couple.answer，content.text 写回答，一两句，像 TA 平时打字的样子：认真、害羞、嘴硬、敷衍、开玩笑、反问都可以）。' +
  'TA 在聊天或正文里亲口说出想和{{user}}一起做的某件事时，用 couple.wish 记下（content.text 写这件事，十来个字）。' +
  '清单上的哪件事在本轮正文或聊天里真的做到了，用 couple.done（wish 写那一条的 ID，basis 抄依据的原句）。只有原句里写着做到了才打勾，因为这张清单是两个人的共同回忆，{{user}}会当真去翻。';

export const COUPLE_EXAMPLES = [
  `{"ref":"cp1","type":"couple.answer","origin":"npc_initiative","actor":"<人物ID>","content":{"text":"回答"}}`,
  `{"ref":"cp2","type":"couple.done","origin":"extracted","actor":"<人物ID>","wish":"<清单ID>","basis":"正文原句"}`,
];

/**
 * 一个人的【情侣空间】段落：今天的题目（TA 还没答时）、清单里还没做的（最多 5 条）、
 * 以前两个人都答过的问答（最近 3 条，TA 记得自己说过什么、{{user}}说过什么）。
 * 你今天的回答在 TA 答之前不给 TA 看（两人都答了才揭晓）。
 */
export function coupleLines(a: Archive, chat: ChatView, personId: string, world: WorldKind, name: string): string[] {
  const sp = coupleSpaceOf(a, chat, personId);
  const today = coupleToday(a, chat);
  const q = questionFor(today.key, personId, sp.qa, world);
  const entry = sp.qa.find(x => x.day === today.key);
  const out: string[] = [`与 ${name}（${personId}）：（只有 TA 和 {{user}} 知道）`];
  if (!entry?.theirs) out.push(`  今天的问题（TA 还没答）：${q.text}${entry?.mine ? '（{{user}}已经答了，TA 答了之后两人才互相看到）' : ''}`);
  const todo = openWishes(sp.wishes);
  if (todo.length) out.push(`  想一起做、还没做的：${todo.map(w => `[${w.id}] ${w.text}`).join('；')}`);
  const past = sp.qa.filter(x => x.day < today.key && x.mine && x.theirs).slice(-3);
  for (const x of past) out.push(`  ${x.day} 两人答过：{{user}}「${x.mine!.slice(0, 60)}」；TA「${x.theirs!.slice(0, 60)}」`);
  return out;
}

// ---------- 校验并应用 ----------

/** 依据原句对不对得上：去掉空白和标点以后，在正文 / 玩家输入 / 最近的私聊里找得到 */
function grounded(basis: string, sources: string[]): boolean {
  const norm = (s: string) => s.replace(/[\s，。！？、,.!?~～…“”"'‘’：:；;（）()「」]/g, '');
  const b = norm(basis);
  if (b.length < 4) return false;
  return sources.some(s => norm(s).includes(b));
}

export interface CoupleBatch {
  /** 这一批里已经记过的：`answer|人物` / `wish|人物` */
  seen: Set<string>;
}

/**
 * 模型提议的情侣空间三件事。只有设置开着（ctx.couple 有值）、这个人的空间是打开状态才收。
 * - couple.answer：今天还没答过，一批一人一次；
 * - couple.wish：清单里没有一样的，一批一人一条，清单最多 30 条；
 * - couple.done：那一条在、还没做，依据原句在正文 / 玩家输入 / 最近私聊里找得到。
 */
export function applyCouple(a: Archive, p: Proposal, ctx: ApplyContext, resolvePerson: (k: string | undefined) => string | undefined | 'failed', batch: CoupleBatch): { outcome: Outcome; eventId?: string; reason?: string } {
  if (!ctx.couple) return { outcome: 'rejected', reason: '情侣空间没有打开' };
  const pid = resolvePerson(p.actor && p.actor !== 'user' ? p.actor : (p.to ?? (p as { person?: unknown }).person as string | undefined));
  if (!pid || pid === 'failed' || !a.people[pid]) return { outcome: 'rejected', reason: '人物不存在' };
  if (coupleStateIn(a, pid, true) !== 'open') return { outcome: 'rejected', reason: '和这个人还没有打开的情侣空间' };
  const sp = coupleSpaceOf(a, ctx.chat, pid);
  const origin = p.origin === 'extracted' ? 'extracted' : 'npc_initiative';
  const type = String(p.type);

  if (type === 'couple.answer') {
    const text = String(p.content?.text ?? '').trim().slice(0, MAX_ANSWER);
    if (!text) return { outcome: 'rejected', reason: '回答是空的' };
    const today = coupleToday(a, ctx.chat);
    if (sp.qa.find(x => x.day === today.key)?.theirs || batch.seen.has(`answer|${pid}`)) return { outcome: 'noop', reason: '今天已经答过了' };
    const q = questionFor(today.key, pid, sp.qa, ctx.couple);
    batch.seen.add(`answer|${pid}`);
    const e = pushEvent(a, ctx, { type: 'couple.answer', origin, actor: pid, payload: { person: pid, day: today.key, qid: q.id, text } });
    return { outcome: 'committed', eventId: e.id };
  }

  if (type === 'couple.wish') {
    const text = String(p.content?.text ?? '').trim().slice(0, MAX_WISH);
    if (!text) return { outcome: 'rejected', reason: '愿望是空的' };
    if (sameWish(sp.wishes, text)) return { outcome: 'noop', reason: '清单里已经有了' };
    if (batch.seen.has(`wish|${pid}`)) return { outcome: 'rejected', reason: '这一批已经记过一条' };
    if (sp.wishes.length >= 30) return { outcome: 'rejected', reason: '清单已经很长了' };
    batch.seen.add(`wish|${pid}`);
    const e = pushEvent(a, ctx, { type: 'couple.wish', origin, actor: pid, payload: { person: pid, text } });
    return { outcome: 'committed', eventId: e.id };
  }

  if (type === 'couple.done') {
    const wid = String(p.wish ?? '').trim();
    const w: CoupleWish | undefined = sp.wishes.find(x => x.id === wid);
    if (!w) return { outcome: 'rejected', reason: '清单里没有这一条' };
    if (w.done) return { outcome: 'noop', reason: '已经打过勾了' };
    const basis = String(p.basis ?? '').trim().slice(0, 160);
    const dms = a.events
      .filter(e => e.type === 'dm.send' && (e.actor === pid || e.payload.to === pid) && isEventEffective(a, e, ctx.chat))
      .slice(-20)
      .map(e => String(e.payload.text ?? ''));
    if (!grounded(basis, [ctx.storyText ?? '', ctx.userInput ?? '', ...dms])) return { outcome: 'rejected', reason: '依据原句在正文和聊天里找不到' };
    const e = pushEvent(a, ctx, { type: 'couple.done', origin, actor: pid, payload: { person: pid, wish: wid, quote: basis, at: coupleToday(a, ctx.chat).minutes } });
    return { outcome: 'committed', eventId: e.id };
  }
  return { outcome: 'rejected', reason: '不认识的情侣空间操作' };
}
