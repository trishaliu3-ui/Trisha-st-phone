/**
 * 生成记录：最近几次请求发了什么、模型回了什么、哪些被采用、哪些被拦下以及原因。
 * 只在内存里（刷新页面就没了），不存进聊天，也不发给模型。
 */
import { isContextOverflow } from './prompt-fit.ts';

export interface GenResultLine {
  type: string;
  outcome: string;
  reason?: string;
}

export interface GenEntry {
  id: number;
  tag?: string;
  feature: string;
  at: number;
  ms: number;
  system: string;
  user: string;
  raw: string;
  error?: string;
  /** 修复格式的重试 */
  retry?: boolean;
  /** 程序自己做了什么（比如提示太长、删减资料后重试） */
  note?: string;
  results?: GenResultLine[];
  /** 结果的一句话（空 / 失败 / 过期） */
  status?: string;
}

const MAX = 20;
const list: GenEntry[] = [];
let seq = 0;
const subs = new Set<() => void>();

export function genLog(): readonly GenEntry[] {
  return list;
}

export function onGenLog(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

const emit = () => subs.forEach(f => f());

export function logGen(e: Omit<GenEntry, 'id'>): GenEntry {
  const entry = { ...e, id: ++seq };
  list.unshift(entry);
  if (list.length > MAX) list.length = MAX;
  emit();
  return entry;
}

/** 协调器跑完后把每条提案的结果补到同一个 tag 的记录上 */
export function annotateGen(tag: string, status: string, results?: GenResultLine[]): void {
  const e = list.find(x => x.tag === tag);
  if (!e) return;
  e.status = status;
  if (results) e.results = results.map(r => ({ type: r.type, outcome: r.outcome, ...(r.reason ? { reason: r.reason } : {}) }));
  emit();
}

export function clearGenLog(): void {
  list.length = 0;
  emit();
}

export const OUTCOME_LABEL: Record<string, string> = {
  committed: '采用',
  rejected: '拦下',
  needs_info: '待补充',
  referenced: '沿用已有',
  noop: '没变化',
};

const TYPE_WORD: Record<string, string> = {
  'dm.send': '私聊消息', 'group.send': '群消息', 'moment.post': '朋友圈', 'moment.comment': '评论', 'moment.like': '点赞', 'transfer.send': '转账', 'redpacket.send': '红包',
  'call.ring': '电话', 'mail.send': '信', 'shop.gift': '礼物', 'shop.order': '订单', 'wallet.pay': '付款', 'clock.set': '改剧情时间', 'calendar.add': '记日历', 'calendar.remove': '划掉日程', 'person.evolve': '改人设', 'couple.answer': '答今天的题', 'couple.wish': '想一起做的事', 'couple.done': '一起做到了', 'their.phone': '翻到的手机', 'dm.read': '已读', 'pat': '拍一拍', 'msg.react': '表情回应',
  'sq.post': '广场帖子', 'shop.item': '商品', 'music.like': '收藏歌', 'peek': '瞄到', 'call.log': '通话记录', 'person.create': '新人物', 'contact.add': '加联系人', 'dating.story': '心动上的约', 'game.result': '小游戏结果',
};

/** 新增了什么，一句话（“2 条私聊消息、1 条朋友圈”）；clock.set 之类不算 */
export function addedWords(results: readonly GenResultLine[]): string {
  const m = new Map<string, number>();
  for (const r of results) {
    if (r.outcome !== 'committed' || !TYPE_WORD[r.type] || r.type === 'clock.set') continue;
    const w = TYPE_WORD[r.type]!;
    m.set(w, (m.get(w) ?? 0) + 1);
  }
  return [...m].map(([w, n]) => `${n} 条${w}`).join('、');
}

/** 拦下的原因翻成人话 */
export function humanReason(reason: string | undefined): string {
  const r = reason ?? '';
  if (/^风格检查：/.test(r)) {
    const why = r.replace(/^风格检查：/, '');
    if (/动作|神态|旁白|描写/.test(why)) return '写得像小说旁白（有动作、神态描写），不像在手机上打字';
    if (/太长/.test(why)) return '太长了，不像随手发的消息';
    if (/表情/.test(why)) return '表情太多';
    if (/重复|一样|相似/.test(why)) return '和 TA 最近说过的话几乎一样';
    return `不像 TA 会发的消息（${why}）`;
  }
  if (/在睡觉/.test(r)) return r.replace(/（.*?）/, '') + '，不会主动发东西';
  if (/最多发 \d+ 条/.test(r)) return r;
  if (/拉黑/.test(r)) return '被拉黑了';
  if (/不是可聊天的联系人|不是联系人/.test(r)) return '还不是联系人';
  if (/已故|失踪|联系不上/.test(r)) return r;
  if (/重复|已经/.test(r)) return `重复了（${r}）`;
  return r || '程序没采用';
}

/** 这次请求的结果，一句人话：给生成记录列表和详情顶上用 */
export function humanSummary(e: GenEntry): string {
  const s = summaryOf(e);
  return e.note ? `${s}${s ? '。' : ''}（${e.note}）` : s;
}

function summaryOf(e: GenEntry): string {
  if (e.status?.startsWith('模型拒绝了') || (e.raw && !e.error && /无法协助|无法满足|不能协助|I cannot fulfill|I can't help|I can't assist|content polic|safety constraints/i.test(e.raw.replace(/<stphone_update>[\s\S]*?<\/stphone_update>/g, '')))) return '模型拒绝了这次请求（多半是因为正文或资料里有它不肯写的内容）。不是程序没触发；可以换个模型，或者在 正文联动 → 高级设置 里打开“手机少带正文原文”。';
  if (e.error && isContextOverflow(e.error)) return `请求失败：提示太长，超过了模型能读的长度（上下文）。可以换一个上下文更长的模型，或者在设置里少带些资料（${e.error.slice(0, 80)}）`;
  if (e.error) return /abort|中止/i.test(e.error) ? '请求被中止了（切换聊天、关闭页面或者手动停止）' : /401|403|key|密钥/i.test(e.error) ? `请求失败：API 密钥或权限有问题（${e.error}）` : /429|rate|频繁|quota|额度/i.test(e.error) ? `请求失败：请求太频繁或者额度用完了（${e.error}）` : /timeout|超时/i.test(e.error) ? '请求失败：等太久没有回应（超时）' : `请求失败：${e.error}`;
  if (e.status?.startsWith('没调用模型：')) return `没调用模型：${e.status.slice(6)}`;
  const res = e.results;
  if (!res) return e.status ?? '';
  const ok = res.filter(r => r.outcome === 'committed');
  const bad = res.filter(r => r.outcome === 'rejected');
  if (!res.length) return '模型这次决定什么都不发（没有合适的新内容，或者人物不想回）';
  const words = (xs: GenResultLine[]) => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(TYPE_WORD[x.type] ?? x.type, (m.get(TYPE_WORD[x.type] ?? x.type) ?? 0) + 1);
    return [...m].map(([w, n]) => `${n} 条${w}`).join('、');
  };
  const parts = [ok.length ? `采用了 ${words(ok)}` : '一条都没采用'];
  if (bad.length) parts.push(`拦下 ${bad.length} 条：${[...new Set(bad.map(b => humanReason(b.reason)))].slice(0, 3).join('；')}`);
  return parts.join('，');
}

// ---------- 出错记录（给“问题报告”用） ----------
const errors: { at: number; text: string }[] = [];
export function logError(text: string): void {
  errors.push({ at: Date.now(), text: text.slice(0, 500) });
  if (errors.length > 30) errors.shift();
}
export function recentErrors(): readonly { at: number; text: string }[] {
  return errors;
}
