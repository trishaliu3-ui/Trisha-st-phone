/**
 * 电话：语音 / 视频通话、通话记录、未接来电和语音留言。
 * - {{user}} 打给人物：程序先看能不能打通（已故 / 失踪、拉黑），再请模型按人物此刻的状态决定接不接；
 *   接通后一来一回地聊，人物的话由模型生成，挂断后记一条 call.log（提供给正文）。
 * - 人物打给 {{user}}：更新器提议 call.ring（带接通后的第一句和没接时的留言），手机上响铃；
 *   接了就通话，没接 / 拒接就记未接来电（有留言的显示在语音信箱）。
 * 通话记录跟着剧情分支走；进行中的通话只在界面里，不进存档。
 */
import { isAnchorActive, isEventEffective, type ChatView, idSet } from './archive.ts';
import { pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import { busyLine } from './calendar.ts';
import { describeNow } from './context.ts';
import { storyNow, timeline } from './clock.ts';
import type { Proposal } from './protocol.ts';
import { PROTOCOL_VERSION, type Archive, type PhoneEvent } from './types.ts';
import { layered } from './layers.ts';
import { GUARD_BUDGET, personGuard, recentTexts, styleProblem } from './style.ts';
import { displayName } from './views.ts';

export type CallKind = 'voice' | 'video';
/** done 通话了；missed 没接到；declined 被拒接；cancelled 打出去还没接就挂了；unreachable 打不通 */
export type CallResult = 'done' | 'missed' | 'declined' | 'cancelled' | 'unreachable';

export interface CallLine {
  who: 'user' | 'them';
  text: string;
}

export interface CallRecord {
  id: string;
  /** 'user' 或人物 ID */
  caller: string;
  with: string;
  kind: CallKind;
  result: CallResult;
  secs: number;
  lines: CallLine[];
  /** 留言：谁留的、说了什么 */
  voicemail?: { who: 'user' | 'them'; text: string };
  /** 剧情时间 */
  at: number;
  seq: number;
  /** 这条记录来自哪次来电（call.ring 事件 ID） */
  ring?: string;
  /** 正文里写到的通话：一句话概括 */
  summary?: string;
  /** 正文里写到的（不是在手机上打的） */
  fromStory?: boolean;
}

export interface IncomingCall {
  ringId: string;
  from: string;
  kind: CallKind;
  open: string;
  voicemail: string;
  createdAt: number;
}

/** 来电响多久（毫秒）：超过就算未接 */
export const RING_MS = 40_000;
const MAX_LINES = 60;

function lineList(v: unknown): CallLine[] {
  if (!Array.isArray(v)) return [];
  return v
    .map(x => ({ who: (x as CallLine)?.who === 'user' ? ('user' as const) : ('them' as const), text: String((x as CallLine)?.text ?? '').slice(0, 300) }))
    .filter(x => x.text)
    .slice(-MAX_LINES);
}

/** 一条 call.log 事件 → 通话记录 */
export function callFromEvent(e: PhoneEvent, at = 0): CallRecord {
  const p = e.payload;
  const vm = p.voicemail as { who?: string; text?: string } | undefined;
  return {
    id: e.id,
    caller: String(p.caller ?? 'user'),
    with: String(p.with ?? ''),
    kind: p.kind === 'video' ? 'video' : 'voice',
    result: (['done', 'missed', 'declined', 'cancelled', 'unreachable'].includes(String(p.result)) ? p.result : 'done') as CallResult,
    secs: Math.max(0, Number(p.secs) || 0),
    lines: lineList(p.lines),
    ...(vm?.text ? { voicemail: { who: vm.who === 'user' ? 'user' : 'them', text: String(vm.text) } } : {}),
    at,
    seq: e.seq,
    ...(p.ring ? { ring: String(p.ring) } : {}),
    ...(p.summary ? { summary: String(p.summary) } : {}),
    ...(e.origin === 'extracted' ? { fromStory: true } : {}),
  };
}

/** 正文里同一通电话的判断窗口（剧情时间，分钟） */
const SAME_CALL_MIN = 3 * 60;

/**
 * 正文里写到的这通电话是不是已经记过了：同一个打电话的人、同一个对象、都接通了（或都没接通），
 * 三小时（剧情时间）之内、还在这条剧情线上的通话记录——不管是正文里收的，还是在手机上真打的。
 * 正文常常下一楼再提“刚才他打来电话……”，或者把你刚在手机上打的那通写进剧情，这些都不该再记一条。
 */
export function sameStoryCall(a: Archive, chat: ChatView, k: { caller: string; with: string; result: CallResult }, nowMs: number): boolean {
  const done = k.result === 'done';
  const cands = a.events.filter(
    e =>
      e.type === 'call.log' &&
      e.status !== 'rejected' &&
      String(e.payload.caller ?? 'user') === k.caller &&
      String(e.payload.with ?? '') === k.with &&
      (String(e.payload.result ?? 'done') === 'done') === done &&
      (e.origin === 'extracted' ? isAnchorActive(e.source.anchor, chat) : isEventEffective(a, e, chat)),
  );
  if (!cands.length) return false;
  const tl = timeline(a, chat);
  if (tl.now.source === 'real') return cands.some(e => Math.abs(nowMs - e.createdAt) < SAME_CALL_MIN * 60000);
  const now = tl.now.minutes;
  return cands.some(e => {
    const at = tl.at.get(e.id);
    return at === undefined || Math.abs(now - at) < SAME_CALL_MIN;
  });
}

/** 通话记录（新的在前）、正在响的来电、响过但没处理的来电（算未接） */
export function callState(a: Archive, chat: ChatView, nowMs = Date.now()): { calls: CallRecord[]; ringing: IncomingCall | null; expired: IncomingCall[]; now: number } {
  const tl = timeline(a, chat);
  const calls: CallRecord[] = [];
  const handled = new Set<string>();
  const rings: { e: IncomingCall; seq: number }[] = [];
  for (const e of a.events) {
    if ((e.type !== 'call.log' && e.type !== 'call.ring') || !isEventEffective(a, e, chat) || idSet(a.deletedEvents).has(e.id)) continue;
    const p = e.payload;
    if (e.type === 'call.ring') {
      rings.push({ e: { ringId: e.id, from: e.actor, kind: p.kind === 'video' ? 'video' : 'voice', open: String(p.open ?? ''), voicemail: String(p.voicemail ?? ''), createdAt: e.createdAt }, seq: e.seq });
      continue;
    }
    if (p.ring) handled.add(String(p.ring));
    calls.push(callFromEvent(e, tl.at.get(e.id) ?? tl.now.minutes));
  }
  calls.sort((x, y) => y.seq - x.seq);
  const open = rings.filter(r => !handled.has(r.e.ringId));
  const ringing = open.filter(r => nowMs - r.e.createdAt < RING_MS).at(-1)?.e ?? null;
  const expired = open.filter(r => nowMs - r.e.createdAt >= RING_MS).map(r => r.e);
  return { calls, ringing, expired, now: tl.now.minutes };
}

/** 能不能给这个人打电话：不能时返回原因 */
export function callBlocker(a: Archive, pid: string): string | null {
  const p = a.people[pid];
  if (!p) return '人物不存在';
  if (p.status) return '您拨打的号码暂时无法接通';
  const c = a.contacts[pid];
  if (!c) return '还没有 TA 的联系方式';
  if (c.blocked) return '你把 TA 拉黑了，先解除拉黑再打';
  return null;
}

/** 清理人物在电话里说的一句话：去掉 *动作* 和（动作）描写 */
export function cleanSpoken(t: string): string {
  return t
    .replace(/\*[^*\n]{0,60}\*/g, '')
    .replace(/[（(][^）)\n]{0,30}[）)]/g, '')
    .replace(/<[^<>\n]{0,30}>/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 200);
}

/** 记一条通话记录；人物拒接时可以顺手发一条消息（经风格检查） */
export function userCallLog(
  a: Archive,
  ctx: ApplyContext,
  opId: string,
  input: { caller: string; with: string; kind: CallKind; result: CallResult; secs: number; lines: CallLine[]; voicemail?: { who: 'user' | 'them'; text: string }; ring?: string; after?: string },
): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  if (!a.people[input.with]) return { ok: false, reason: '人物不存在' };
  if (input.ring && a.events.some(e => e.type === 'call.log' && e.payload.ring === input.ring)) return { ok: true, eventId: input.ring, duplicate: true };
  const e = pushEvent(a, ctx, {
    type: 'call.log',
    origin: 'user',
    actor: 'user',
    payload: {
      caller: input.caller,
      with: input.with,
      kind: input.kind,
      result: input.result,
      secs: Math.round(Math.max(0, input.secs)),
      lines: input.lines.slice(-MAX_LINES).map(l => ({ who: l.who, text: l.text.slice(0, 300) })),
      ...(input.voicemail?.text.trim() ? { voicemail: { who: input.voicemail.who, text: input.voicemail.text.trim().slice(0, 300) } } : {}),
      ...(input.ring ? { ring: input.ring } : {}),
    },
    opId,
  });
  const after = cleanSpoken(input.after ?? '');
  const c = a.contacts[input.with];
  if (after && c && !c.blocked && !styleProblem(after, recentTexts(a, ctx.chat, input.with), 'chat')) {
    pushEvent(a, ctx, { type: 'dm.send', origin: 'npc_initiative', actor: input.with, payload: { to: 'user', text: after } });
  }
  return { ok: true, eventId: e.id, duplicate: false };
}

/** 更新器的提议：人物打来电话（call.ring），或正文里写到的通话（call.log，origin extracted） */
export function applyCall(a: Archive, p: Proposal, ctx: ApplyContext, counts: Record<string, number>, resolvePerson: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  const q = p as Proposal & { call?: string; voicemail?: string; summary?: string; result?: string; with?: string; mins?: number };
  const kind: CallKind = q.call === 'video' ? 'video' : 'voice';
  if (p.type === 'call.log') {
    if (p.origin !== 'extracted') return { outcome: 'rejected', reason: '通话记录只能来自正文里明确发生的通话' };
    const caller = p.actor === 'user' ? 'user' : resolvePerson(p.actor);
    const other = p.actor === 'user' ? resolvePerson(String(q.with ?? p.to ?? '')) : caller;
    if (!caller || caller === 'failed' || !other || other === 'failed' || !a.people[other]) return { outcome: 'rejected', reason: '通话的人不存在' };
    const result: CallResult = q.result === 'missed' || q.result === 'declined' ? q.result : 'done';
    if (sameStoryCall(a, ctx.chat, { caller, with: other, result }, ctx.now)) return { outcome: 'noop', reason: '这通电话已经记过了' };
    counts['call.log'] = (counts['call.log'] ?? 0) + 1;
    if (counts['call.log']! > 3) return { outcome: 'rejected', reason: '一次最多记三通电话' };
    const vm = cleanSpoken(String(q.voicemail ?? ''));
    const mins = Number(q.mins);
    const e = pushEvent(a, ctx, {
      type: 'call.log',
      origin: 'extracted',
      actor: 'user',
      payload: {
        caller,
        with: other,
        kind,
        result,
        secs: result === 'done' && Number.isFinite(mins) && mins > 0 ? Math.round(Math.min(600, mins) * 60) : 0,
        lines: [],
        summary: String(q.summary ?? p.content?.text ?? '').slice(0, 200),
        ...(vm && result !== 'done' ? { voicemail: { who: caller === 'user' ? 'user' : 'them', text: vm } } : {}),
      },
    });
    return { outcome: 'committed', eventId: e.id };
  }
  if (p.origin === 'extracted') return { outcome: 'rejected', reason: '正文里已经打过的电话用 call.log 记录，不要再响铃' };
  counts['call.ring'] = (counts['call.ring'] ?? 0) + 1;
  if (counts['call.ring']! > 1) return { outcome: 'rejected', reason: '一次只能有一个来电' };
  const pid = resolvePerson(p.actor);
  if (!pid || pid === 'failed' || !a.people[pid]) return { outcome: 'rejected', reason: '打电话的人不存在' };
  const block = callBlocker(a, pid);
  if (block) return { outcome: 'rejected', reason: block };
  const now = ctx.now;
  // 不要连环打电话：十分钟内已经有过来电，或者正在响
  if (a.events.some(e => e.type === 'call.ring' && now - e.createdAt < 10 * 60_000 && isEventEffective(a, e, ctx.chat))) return { outcome: 'rejected', reason: '刚刚已经有过来电' };
  const open = cleanSpoken(String(p.content?.text ?? ''));
  if (!open) return { outcome: 'rejected', reason: '缺少接通后的第一句话' };
  const e = pushEvent(a, ctx, {
    type: 'call.ring',
    origin: 'npc_initiative',
    actor: pid,
    payload: { kind, open, voicemail: cleanSpoken(String(q.voicemail ?? '')).slice(0, 200) },
  });
  return { outcome: 'committed', eventId: e.id };
}

export function fmtSecs(n: number): string {
  const m = Math.floor(n / 60);
  const s = Math.round(n % 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 给正文和更新器看的一句话 */
export function describeCall(c: CallRecord, who: (id: string) => string): string {
  const other = who(c.with);
  const kind = c.kind === 'video' ? '视频' : '语音';
  const dir = c.caller === 'user' ? `{{user}} 给 ${other} 打${kind}电话` : `${other} 给 {{user}} 打${kind}电话`;
  if (c.summary) return `${dir}：${c.summary}`;
  const vm = c.voicemail ? `，${c.voicemail.who === 'user' ? '{{user}}' : other}留言：“${c.voicemail.text}”` : '';
  switch (c.result) {
    case 'missed':
      return `${dir}，${c.caller === 'user' ? `${other}没接` : '{{user}} 没接到'}${vm}`;
    case 'declined':
      return `${dir}，被${c.caller === 'user' ? other : '{{user}}'}挂断了${vm}`;
    case 'cancelled':
      return `${dir}，还没接通就挂了`;
    case 'unreachable':
      return `${dir}，没打通`;
    default: {
      const tail = c.lines.slice(-8).map(l => `${l.who === 'user' ? '{{user}}' : other}：${l.text}`).join(' / ');
      return `${dir}，通话${c.secs < 60 ? '不到一分钟' : ` ${Math.round(c.secs / 60)} 分钟`}${tail ? `。最后几句：${tail}` : ''}`;
    }
  }
}

// ---------- 通话中的提示词 ----------

const CALL_RULES = layered('电话', `你在“小手机”的电话里扮演一个人物，正在和{{user}}打电话。只输出一个 JSON 对象，不要其他文字。`, `- 你就是这个人物本人，说的是嘴里说出来的话：口语、简短，会有停顿、重复、没说完的半句，一次说一到三句。不同的人打电话的习惯不同（有人话多，有人只回“嗯”，有人急着挂），按人设来。
- 不写 *动作*、（动作）或旁白。对方听得到的环境声音写在 sound（客观的一句，只写听到的声音，和此刻 TA 所在的地方相符），大多数时候留空。
- 视频通话时，{{user}} 在屏幕上看到的你那边的画面写在 view（客观的一句，只写看得见的，不写内心），画面没变化就留空。不要描写{{user}}的长相和穿着，除非剧情里写过。
- 你只知道自己经历过的和{{user}}在电话里说的；不要借电话突然表白、摊牌或说出剧情里还没揭晓的事。
- 你有自己的生活：在忙、在外面、身边有人、很晚了，都会影响你能聊多久、说话方便不方便。要挂电话时 end 写 true（先自然地说再见或说明要挂了）。`);

function recentDm(a: Archive, chat: ChatView, pid: string): string {
  return (
    a.events
      .filter(e => e.type === 'dm.send' && !e.payload.group && (e.actor === pid || e.payload.to === pid) && isEventEffective(a, e, chat))
      .slice(-8)
      .map(e => `${e.actor === 'user' ? '{{user}}' : 'TA'}：${String(e.payload.text ?? e.payload.voice ?? '').slice(0, 60)}`)
      .join('\n') || '（最近没聊什么）'
  );
}

export interface CallPromptInput {
  with: string;
  kind: CallKind;
  /** pickup：{{user}} 打来，决定接不接；talk：通话中 */
  phase: 'pickup' | 'talk';
  caller: string;
  lines: CallLine[];
  userCamOff?: boolean;
  recentStory: { speaker: string; text: string }[];
  names: { user: string; char: string };
}

export function buildCallPrompt(a: Archive, chat: ChatView, input: CallPromptInput): { system: string; user: string } {
  const p = a.people[input.with];
  const now = storyNow(a, chat);
  const busy = now.source === 'real' ? '' : busyLine(a, chat, input.with, now.minutes);
  const prior = callState(a, chat).calls.filter(c => c.with === input.with).slice(0, 3);
  const kind = input.kind === 'video' ? '视频通话' : '语音电话';
  const task =
    input.phase === 'pickup'
      ? `任务：{{user}} 正在给你打${kind}，手机在响。按你此刻在做什么、在哪、身边有没有人、和{{user}}的关系、你的性格，决定接不接：
- answer "yes"：接起来，lines 写你接起来说的第一句（可以就是“喂？”，也可以按你的习惯）。
- answer "no"：没接到或者不方便接（没听见、在忙、睡着了、不想接）。
- answer "decline"：看到了，按掉了。可以在 after 里写按掉之后发给{{user}}的一条消息，不写也行。
不要每次都接，也不要无理由地不接。`
      : `任务：{{user}} 刚在电话里说了最后那句。接着说你的话。`;
  const format = input.phase === 'pickup' ? '{"answer":"yes | no | decline","lines":["<接起来说的第一句>"],"sound":"","view":"","after":""}' : '{"lines":["<你说的一到三句>"],"sound":"","view":"","end":false}';
  const user = [
    `【你扮演的人物】\n${p ? `${displayName(a, p.id)}：${p.summary}${p.speechStyle ? `｜说话风格：${p.speechStyle}` : ''}${personGuard(a, chat, p, { budget: GUARD_BUDGET.focus })}` : '（未知）'}`,
    `【现在】\n${describeNow(now, a, chat)}${busy ? `\n你的日程：${busy}` : ''}`,
    `【最近剧情（你只知道自己在场或听说过的部分）】\n${input.recentStory.slice(-4).map(m => `${m.speaker}：${m.text.slice(0, 300)}`).join('\n') || '（无）'}`,
    `【你们最近的聊天】\n${recentDm(a, chat, input.with)}`,
    ...(prior.length ? [`【之前的通话】\n${prior.map(c => describeCall(c, () => 'TA')).join('\n')}`] : []),
    `【这通${kind}】${input.caller === 'user' ? '{{user}} 打给你' : '你打给{{user}}'}${input.kind === 'video' && input.userCamOff ? '（{{user}} 关了摄像头，你看不到 TA）' : ''}\n${input.lines.slice(-24).map(l => `${l.who === 'user' ? '{{user}}' : '你'}：${l.text}`).join('\n') || '（刚接通）'}`,
    task,
    `输出格式：${format}`,
  ].join('\n\n');
  const sub = (s: string) => s.replaceAll('{{user}}', input.names.user).replaceAll('{{char}}', input.names.char);
  return { system: sub(CALL_RULES), user: sub(user) };
}

export const _v = PROTOCOL_VERSION;
