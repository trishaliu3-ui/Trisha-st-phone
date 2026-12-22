/**
 * 广场像真的社交平台（4.5）。纯逻辑，不引用别的模块（免得循环引用）。
 * - 账号的口吻和立场（voice / stance）：一旦定下来，每批都照着写；
 * - 抽奖帖（“转发抽 3 个人送……”）：认出来、到点由程序开奖（只从真的转发了的账号里抽）；
 * - 文字直播（“【文字直播】……”）：作者自己一条条往下接的回复串成一条直播；
 * - 转发链（引用的引用）：显示成“//@A：……//@B：……”；
 * - 给模型的规则 SQ_LIVE_RULE（设置“广场像真的社交平台”开了才带）。
 */

/** 一天（分钟）：抽奖帖发出去一天后开奖（剧情时间；还没有剧情时间时用现实时间） */
export const LOTTERY_DAY = 1440;

export interface Lottery {
  count: number;
  prize: string;
}

const CN_NUM: Record<string, number> = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const toNum = (s: string): number => (/^\d+$/.test(s) ? Number(s) : (CN_NUM[s] ?? 0));

/**
 * 认抽奖帖。认这几种写法：
 * “转发抽 3 个人送……”“转发抽三位宝子送……”“#抽奖# 抽 2 人 送……”“转评赞抽一个送……”
 * 认不出个数、或者没提“抽”的返回 null。个数 1~20。
 */
export function parseLottery(text: string, tags: string[] = []): Lottery | null {
  const t = text.replace(/\s+/g, ' ');
  const hasTag = tags.some(x => /抽奖/.test(x)) || /#抽奖#?/.test(t);
  const m = t.match(/(?:转发?|转评赞?|关注\+?转发?)?抽\s*([0-9]{1,2}|[一两二三四五六七八九十])\s*(?:个|位|名|人)(?:[^\s，,。！!送]{0,4})?(?:[，, ]*(?:每人|各)?(?:送|发|包邮送|得)\s*([^，,。！!\n#]{1,24}))?/);
  if (!m) {
    if (!hasTag) return null;
    const prize = t.match(/送\s*([^，,。！!\n#]{1,24})/)?.[1];
    return { count: 1, prize: (prize ?? '').trim() || '小礼物' };
  }
  const count = toNum(m[1]!);
  if (count < 1 || count > 20) return null;
  if (!hasTag && !/转|关注|评/.test(m[0])) return null;
  return { count, prize: (m[2] ?? t.match(/送\s*([^，,。！!\n#]{1,24})/)?.[1] ?? '').trim() || '小礼物' };
}

/** 到点了没有（发出去一天） */
export function lotteryDue(postedAt: number | undefined, now: number): boolean {
  return postedAt !== undefined && Number.isFinite(postedAt) && now - postedAt >= LOTTERY_DAY;
}

/** 字符串 → 32 位种子（同一条帖子每次抽的结果一样，重算存档不会变） */
function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * 开奖：从转发了的账号里抽 count 个（作者自己不算）。同一条帖子结果固定。
 * entrants 按转发先后给；人不够就全中。
 */
export function drawLottery(postId: string, author: string, entrants: string[], count: number): string[] {
  const pool = [...new Set(entrants)].filter(x => x !== author);
  let s = seedOf(postId) || 1;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, Math.max(0, count));
}

/** 开奖后帖子下面那一行 */
export function lotteryResultText(names: string[], prize: string): string {
  if (!names.length) return `抽奖已结束：没有人转发，${prize}没送出去`;
  return `抽奖已开奖：恭喜 ${names.map(n => `@${n}`).join('、')} 获得${prize}`;
}

/** 文字直播帖：开头是“【文字直播】”“【直播】”“直播：”，或者带 #……直播# 话题 */
export function isLive(text: string, tags: string[] = []): boolean {
  return /^\s*(【(文字)?直播】|\[(文字)?直播\]|(文字)?直播[:：])/.test(text) || tags.some(t => /直播$/.test(t) && t.length <= 20);
}

interface PostLike {
  id: string;
  author: string;
  replies: string[];
  quote?: string;
  seq: number;
}

/** 文字直播的一条条：作者自己在这条下面（和自己的回复下面）接着发的，按先后 */
export function liveThread<P extends PostLike>(posts: Map<string, P>, rootId: string, max = 60): P[] {
  const root = posts.get(rootId);
  if (!root) return [];
  const out: P[] = [];
  const walk = (p: P) => {
    for (const r of p.replies) {
      const c = posts.get(r);
      if (!c || c.author !== root.author || out.length >= max) continue;
      out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out.sort((x, y) => x.seq - y.seq);
}

/** 转发链：这条引用的、引用的引用……从近到远，最多 max 层；绕回来的停下 */
export function quoteChain<P extends PostLike>(posts: Map<string, P>, id: string, max = 5): P[] {
  const out: P[] = [];
  const seen = new Set([id]);
  let cur = posts.get(id);
  while (cur?.quote && out.length < max && !seen.has(cur.quote)) {
    seen.add(cur.quote);
    const next = posts.get(cur.quote);
    if (!next) break;
    out.push(next);
    cur = next;
  }
  return out;
}

/** 微博式转发链的一行：“//@A：说的话” */
export function chainText(items: { name: string; text: string }[]): string {
  return items.map(x => `//@${x.name}：${x.text}`).join('');
}

/** 口吻、立场：整理模型给的（去空白、截短），都没有返回空对象 */
export function cleanVoice(v: unknown, s: unknown): { voice?: string; stance?: string } {
  const f = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);
  const voice = f(v);
  const stance = f(s);
  return { ...(voice ? { voice } : {}), ...(stance ? { stance } : {}) };
}

/** 账号那一行后面加的“口吻：……｜立场：……” */
export function voiceTail(acc: { voice?: string; stance?: string }): string {
  return `${acc.voice ? `｜口吻：${acc.voice}` : ''}${acc.stance ? `｜立场：${acc.stance}` : ''}`;
}

/**
 * 给模型的规则（开着“广场像真的社交平台”才带）。正面写法：写希望出现什么、什么样子。
 * 界限只写在最后一条，写成“只有……才……”，附原因。
 */
export const SQ_LIVE_RULE = `【像真的社交平台】
1. 内容要杂：日常和吐槽打底，夹着八卦、互相抬杠、阴阳怪气、玩梗接梗、求助、广告和营销号、深夜碎碎念；有人打错字、标点乱用、话说一半。一批里情绪有高有低，有人开心有人烦，有人吵起来。
2. 每个账号有固定的口吻和立场：新账号在 account 里写 "voice"（说话的样子，比如“短句、爱用省略号”“营销号腔、标题党”）和 "stance"（对常聊话题的态度，比如“护着主角那边”“什么都质疑”）。【已有账号】里写了口吻、立场的，照着写，前后一致；同一个人换话题也还是那个味道。
3. 发了又删：偶尔有人发完后悔，用 {"type":"sq.delete","origin":"npc_initiative","actor":"作者账号ID","post":"帖子ID"} 删掉自己的帖子（只能删自己的）。已删除的帖子别人可能截了图、会问“删了？”。
4. 剧情里公开发生的事会在网上发酵：先有人目击或爆料，然后有人猜、有人传错细节、有人带节奏、有人辟谣、有人只想吃瓜；热度随着剧情起落。认识的人刷到了，按自己的性格反应。
5. 平台上的玩法：带 #话题# 和超话的粉丝帖、热搜下面的讨论、一层层引用转发（转发时说自己的话）、抽奖帖（写成“转发抽 2 个人送……”，一天后程序从真的转发了的人里开奖，你不用写结果）、文字直播（第一条以“【文字直播】”开头，之后作者用回复自己那条的方式一条条往下接）。
6. 界限（只写这一处）：网上只有公开发生过、或者当事人自己发出来的事——私聊、心里话、只有少数人知道的事，只有当事人自己说出去才会出现在广场上；还没发生的剧情只有发生了才会有人聊。这样网友的“知道”才和剧情对得上。`;
