/**
 * 红包和转账（4.4）的纯逻辑，不引用别的模块：
 * - 24 小时没领完 / 没收款就退回（overdue）；
 * - 群里抢红包：谁会抢、隔多久抢（grabPlan）；
 * - 领完、退回时聊天里那一行提示（packetDoneText / refundText / transferBackText）。
 */

/** 一天 = 1440 分钟（剧情时间；还没有剧情时间时用现实时间，单位一样是分钟） */
export const MONEY_DAY = 1440;

/** 发出去的时间 sentAt、现在 now（分钟）：超过 24 小时了没有 */
export function overdue(sentAt: number | undefined, now: number): boolean {
  return sentAt !== undefined && Number.isFinite(sentAt) && now - sentAt >= MONEY_DAY;
}

export type GrabVoice = 'chatty' | 'lurker' | 'sticker' | 'long' | 'rare' | 'organizer';

export interface GrabMember {
  id: string;
  /** 在群里的样子（group-life 的 Voice）；不知道就当普通 */
  voice?: GrabVoice;
  /** 在睡觉 / 在忙：这会儿看不到，不抢 */
  away?: boolean;
}

export interface GrabPacket {
  /** 一共几个 */
  count: number;
  /** 已经领了几个 */
  taken: number;
  /** 专属红包给谁 */
  for?: string;
  /** 发红包的人（自己不抢自己的） */
  from: string;
  /** 已经领过的人 */
  grabbed: readonly string[];
}

/** 每种样子抢红包的积极程度：话多的、爱发表情的手快，潜水的也会冒出来抢（群红包是潜水党最活跃的时候） */
const EAGER: Record<GrabVoice | 'normal', number> = { chatty: 0.95, sticker: 0.9, organizer: 0.75, normal: 0.75, long: 0.6, lurker: 0.6, rare: 0.35 };
/** 手快的先抢：每种样子大概隔几秒 */
const SPEED: Record<GrabVoice | 'normal', [number, number]> = { chatty: [2, 8], sticker: [2, 10], organizer: [5, 20], normal: [4, 18], long: [8, 30], lurker: [5, 40], rare: [20, 60] };

/**
 * 群红包发出来以后，群里的人谁会抢、隔几秒抢（只算人物；你自己点）。
 * - 发红包的人、已经领过的、在睡觉在忙的不抢；
 * - 专属红包只有那个人会领（醒着就领）；
 * - 其他人按样子决定抢不抢、多快；抢到没有了就停（后面的人“手慢了”）。
 * rnd 可以传固定的随机数，测试用。
 */
export function grabPlan(members: readonly GrabMember[], p: GrabPacket, rnd: () => number = Math.random): { actor: string; delaySec: number }[] {
  const left = p.count - p.taken;
  if (left <= 0) return [];
  const can = members.filter(m => m.id !== 'user' && m.id !== p.from && !m.away && !p.grabbed.includes(m.id));
  if (p.for) {
    const m = can.find(x => x.id === p.for);
    if (!m) return [];
    const [lo, hi] = SPEED[m.voice ?? 'normal'];
    return [{ actor: m.id, delaySec: Math.round(lo + rnd() * (hi - lo)) }];
  }
  const out: { actor: string; delaySec: number }[] = [];
  for (const m of can) {
    const v = m.voice ?? 'normal';
    if (rnd() >= EAGER[v]) continue;
    const [lo, hi] = SPEED[v];
    out.push({ actor: m.id, delaySec: Math.round(lo + rnd() * (hi - lo)) });
  }
  out.sort((x, y) => x.delaySec - y.delaySec);
  // 同一秒的错开一点，看起来是一个一个领的
  for (let i = 1; i < out.length; i++) if (out[i]!.delaySec <= out[i - 1]!.delaySec) out[i]!.delaySec = out[i - 1]!.delaySec + 1;
  return out.slice(0, left);
}

/** 手气最佳：拼手气红包领完了、不止一个时，拿得最多的那一份（一样多算先领的） */
export function luckiest<T extends { amount: number }>(grabs: readonly T[], finished: boolean, lucky: boolean, count: number): T | undefined {
  if (!finished || !lucky || count <= 1 || !grabs.length) return undefined;
  return grabs.reduce((x, y) => (y.amount > x.amount ? y : x), grabs[0]!);
}

/** 你的红包被领完时，聊天里那一行 */
export function packetDoneText(count: number, inGroup: boolean, bestName?: string): string {
  if (!inGroup || count <= 1) return '你的红包已被领完';
  return `你发的 ${count} 个红包已被领完${bestName ? `，${bestName}是手气最佳` : ''}`;
}

/** 红包过期退回时聊天里那一行（mine：是不是你发的） */
export function refundText(mine: boolean, left: string, fromName: string): string {
  return mine ? `红包超过 24 小时没领完，剩下的 ${left} 已退回零钱` : `${fromName}的红包超过 24 小时没领，已退回给${fromName}`;
}

/** 转账过期退回时聊天里那一行（mine：是不是你转的） */
export function transferBackText(mine: boolean, amount: string, otherName: string): string {
  return mine ? `${otherName}超过 24 小时没收款，${amount} 已退回零钱` : `${otherName}转给你的 ${amount} 超过 24 小时没收，已退回给${otherName}`;
}
