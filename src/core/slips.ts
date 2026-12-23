/**
 * 人物手滑（4.6，设置里“人物会手滑”开了才有）：纯逻辑，不引用别的模块。
 *
 * - typo 打错字：消息先发出去，几秒后撤回，再发一条改好的（fix）。
 * - wrong 发错地方：本来要发给别人的话发到了这里，几秒后撤回；可以再补一句（fix，比如“发错了”）。
 * - regret 深夜冲动：深夜发的消息一两分钟内撤回；深夜发的朋友圈第二天早上（TA 睡醒）删掉。
 * - 打了字没发：另一种提议 typing.abandon，你只看到“对方正在输入…”一会儿，然后什么都没有。
 *
 * 模型在 dm.send / group.send / moment.post 上写 "slip"，程序记在消息的 payload.slip 上，
 * 到点了由 slips-due.ts 记撤回 / 删帖 / 改好的那条（程序事件，跟着剧情回退）。
 */

export type SlipKind = 'typo' | 'wrong' | 'regret';

export interface Slip {
  kind: SlipKind;
  /** typo：改好的那句（必有）；wrong：补的一句（可没有） */
  fix?: string;
  /** 发出去以后过多少毫秒撤回（消息用；朋友圈的 regret 按剧情时间算，不用这个） */
  afterMs?: number;
}

export const SLIP_KINDS: readonly SlipKind[] = ['typo', 'wrong', 'regret'];

/** 一批更新最多几次手滑（频率克制） */
export const SLIPS_PER_BATCH = 1;
/** 同一个人最近这么多条事件里手滑过，就不再手滑 */
export const SLIP_COOLDOWN_EVENTS = 40;

const FIX_MAX = 120;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 深夜：22:00 到第二天 5:59 */
export function lateNight(minuteOfDay: number): boolean {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  return m >= 22 * 60 || m < 6 * 60;
}

/** 多久以后撤回（毫秒）：打错字 4~12 秒、发错 6~20 秒、深夜冲动 40~110 秒（撤回只能在两分钟内） */
export function slipDelayMs(kind: SlipKind, seed: string): number {
  const r = (hash(seed) % 1000) / 1000;
  const [lo, hi] = kind === 'typo' ? [4, 12] : kind === 'wrong' ? [6, 20] : [40, 110];
  return Math.round((lo + (hi - lo) * r) * 1000);
}

/**
 * 从模型的提议里读出手滑；读不出或不合规矩返回 null（消息照常发，只是没有手滑）。
 * where：消息（dm / group）还是朋友圈（moment）；text：消息原文；kind：消息的形式（只有文字能打错字、发错）。
 * minuteOfDay：现在几点（regret 要深夜才算）；null = 不知道几点，regret 不算。
 */
export function readSlip(
  raw: unknown,
  opts: { where: 'dm' | 'group' | 'moment'; text: string; msgKind?: string; minuteOfDay: number | null; fix?: unknown; seed: string },
): Slip | null {
  const k = typeof raw === 'string' ? raw.trim().toLowerCase() : typeof raw === 'object' && raw ? String((raw as { kind?: unknown }).kind ?? '').trim().toLowerCase() : '';
  const kind = (SLIP_KINDS as readonly string[]).includes(k) ? (k as SlipKind) : null;
  if (!kind) return null;
  const fixRaw = opts.fix ?? (typeof raw === 'object' && raw ? (raw as { fix?: unknown }).fix : undefined);
  const fix = typeof fixRaw === 'string' ? fixRaw.replace(/\s+/g, ' ').trim().slice(0, FIX_MAX) : '';
  const textKind = !opts.msgKind || opts.msgKind === 'text';
  if (opts.where === 'moment') {
    // 朋友圈只有深夜冲动、第二天删
    if (kind !== 'regret' || opts.minuteOfDay === null || !lateNight(opts.minuteOfDay)) return null;
    return { kind };
  }
  if (kind === 'typo') {
    if (!textKind || !fix || fix === opts.text.trim()) return null;
    return { kind, fix, afterMs: slipDelayMs(kind, opts.seed) };
  }
  if (kind === 'wrong') {
    if (!textKind) return null;
    return { kind, ...(fix ? { fix } : {}), afterMs: slipDelayMs(kind, opts.seed) };
  }
  if (opts.minuteOfDay === null || !lateNight(opts.minuteOfDay)) return null;
  return { kind, afterMs: slipDelayMs(kind, opts.seed) };
}

/**
 * 深夜发的朋友圈什么时候删：TA 睡醒的时候（作息写了按作息，没写按 8:00），
 * 而且至少过了 3 小时。postedAt、返回值都是剧情分钟数（从第 0 天 0 点起算）。
 */
export function regretDeleteAt(postedAt: number, sleep?: string): number {
  const m = /(\d{1,2})[:：](\d{2})\s*[-~—–到至]+\s*(\d{1,2})[:：](\d{2})/.exec(sleep ?? '');
  const wake = m ? (Number(m[3]) % 24) * 60 + Number(m[4]) : 8 * 60;
  const day = Math.floor(postedAt / 1440);
  let at = day * 1440 + wake;
  while (at <= postedAt || at - postedAt < 180) at += 1440;
  return at;
}

/** 给模型的一行说明：这条为什么被撤回 / 删掉（写进撤回、删帖的描述里） */
export function slipNote(kind: SlipKind): string {
  return kind === 'typo' ? '打错字了' : kind === 'wrong' ? '发错地方了，本来不是发给这里的' : '深夜冲动发的，后来后悔了';
}

/** 给模型的规则（设置“人物会手滑”开了才带）。正面写法，界限只在最后一句。 */
export const SLIP_RULE = `人物会手滑（像真人用手机）：偶尔，在符合性格和处境的时候，让人物出一点小差错，一批最多一次，大多数批次什么都不出。
   - 打错字：dm.send / group.send 上加 "slip":"typo"，content.text 写打错的那句（错别字、拼音没选对、少字），"fix" 写改好的那句。程序会先显示打错的，几秒后撤回、再发改好的。适合打字快、着急、喝了点酒、半夜困的人。
   - 发错地方：加 "slip":"wrong"，content.text 写本来要发给别人（或别的群）的话，可以带 "fix" 补一句（“发错了”“不好意思发错群了”，也可以不补）。程序几秒后替 TA 撤回。内容要贴合 TA 和那个“本来的对象”的关系，可以是吐槽、私事、工作，看到的人会有反应。
   - 深夜冲动：22 点到 6 点之间，dm.send 加 "slip":"regret"，写一句冲动、真情流露或者丢人的话，程序一两分钟后撤回；moment.post 加 "slip":"regret"，TA 第二天睡醒会删掉。
   - 打了字没发：{"type":"typing.abandon","actor":"<人物ID>"}（群里加 "group"），{{user}}只会看到一会儿“对方正在输入…”，然后什么都没有。适合犹豫、想说又不敢说、话到嘴边咽回去的时候。
   撤回、删掉以后，看到过的人会记得，被问起来 TA 可能解释、装傻或者转移话题，按性格来。这些只在人物醒着、有理由的时候发生，口吻和平时一致。`;
