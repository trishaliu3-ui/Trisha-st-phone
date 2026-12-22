/**
 * 广场抽奖开奖（4.5）：抽奖帖发出去一天（剧情时间；还没有剧情时间时按现实时间）后，
 * 程序从真的转发了的账号里抽（结果按帖子固定），记一条 sq.draw（origin 'system'）。
 * 跟着剧情走：回退到发帖之前，开奖也一起没了。被作者删掉的抽奖帖不开奖。
 */
import type { ChatView } from './archive.ts';
import { pushEvent, type ApplyContext } from './apply.ts';
import { timeline } from './clock.ts';
import { squareState } from './square.ts';
import { drawLottery, lotteryDue } from './square-live.ts';
import type { Archive, PhoneEvent } from './types.ts';

/** 现在该开奖的抽奖帖：帖子 ID 和中奖的账号 */
export function dueLotteries(a: Archive, chat: ChatView, realNow?: number): { post: string; winners: string[] }[] {
  const st = squareState(a, chat, { story: true });
  const posts = [...st.posts.values()].filter(p => p.lottery && !p.lottery.drawn && !p.deleted);
  if (!posts.length) return [];
  const tl = realNow === undefined ? timeline(a, chat) : timeline(a, chat, realNow);
  const out: { post: string; winners: string[] }[] = [];
  for (const p of posts) {
    // 帖子是 ago 分钟以前发的：发帖时间往前推
    const at = tl.at.get(p.id);
    if (!lotteryDue(at === undefined ? undefined : at - p.ago, tl.now.minutes)) continue;
    // 转发的人按转发先后（Set 保留插入顺序）
    out.push({ post: p.id, winners: drawLottery(p.id, p.author, [...p.reposts], p.lottery!.count) });
  }
  return out;
}

/** 开奖；返回新记的事件（没有到点的返回空数组） */
export function drawDueLotteries(a: Archive, ctx: ApplyContext, realNow?: number): PhoneEvent[] {
  return dueLotteries(a, ctx.chat, realNow).map(d => pushEvent(a, ctx, { type: 'sq.draw', origin: 'system', actor: 'system', payload: { post: d.post, winners: d.winners } }));
}
