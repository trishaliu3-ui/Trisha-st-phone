/**
 * 常见聊天软件的细节功能：富消息（语音、位置、表情）、撤回、拍一拍、红包。
 * 和其他社交状态一样，红包领取情况、撤回状态都由“当前生效的事件”推导。
 */
import { sameStoryMoney } from './story-money.ts';
import { isEventEffective, newId, type ChatView } from './archive.ts';
import { ensureDmConv, MAX_TEXT, pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import type { Proposal } from './protocol.ts';
import { ensureGroupConv, formatMoney, groupStates, parseAmount, walletState } from './social.ts';
import type { Archive, MsgKind, PhoneEvent, ShareContent } from './types.ts';

// ---------- 富消息 ----------

export interface RichContent {
  kind: MsgKind;
  text: string;
  /** 语音秒数 */
  duration?: number;
  /** 表情：素材引用（内置 b:xxx 或本机素材 ID） */
  sticker?: string;
  share?: ShareContent;
}

export const SHARE_SOURCES: Record<string, string> = { moment: '朋友圈', link: '链接', chat: '聊天记录', square: '广场', calendar: '日程', shop: '商品', book: '小说片段', note: '备忘录', photo: '照片', fav: '收藏', mail: '信件', game: '小游戏', music: '音乐', dating: '约会软件截图', weather: '天气', location: '位置', bill: '账单' };

/** 整理分享内容：截断过长字段，聊天记录最多 30 条 */
export function cleanShare(sh: Partial<ShareContent> | undefined): ShareContent | null {
  if (!sh) return null;
  const title = String(sh.title ?? '').trim().slice(0, 80);
  // 小说片段可以长一些，人物要真的读到内容才能点评
  const desc = String(sh.desc ?? '').trim().slice(0, sh.source === 'book' ? 1500 : sh.source === 'music' ? 900 : 600);
  const items = Array.isArray(sh.items) ? sh.items.slice(0, 30).map(i => ({ name: String(i?.name ?? '').slice(0, 40), text: String(i?.text ?? '').slice(0, 300) })) : undefined;
  if (!title && !desc && !items?.length) return null;
  return {
    source: String(sh.source ?? 'link').slice(0, 20),
    title: title || (items?.length ? '聊天记录' : desc.slice(0, 20)),
    desc,
    ...(sh.author ? { author: String(sh.author).slice(0, 40) } : {}),
    ...(sh.ref ? { ref: String(sh.ref).slice(0, 60) } : {}),
    ...(items?.length ? { items } : {}),
  };
}

/** 分享内容给模型看的文字 */
export function shareLabel(sh: ShareContent): string {
  const src = SHARE_SOURCES[sh.source] ?? sh.source;
  if (sh.items?.length) return `[分享·${src}「${sh.title}」：${sh.items.map(i => `${i.name}：${i.text}`).join(' / ')}]`;
  return `[分享·${src}${sh.author ? `（${sh.author}）` : ''}「${sh.title}」${sh.desc ? `：${sh.desc}` : ''}]`;
}

/** 表情库条目：含义是给模型看的，图片只在本机显示 */
export interface StickerDef {
  id: string;
  meaning: string;
}

/** 语音时长：按字数估算，1–60 秒 */
export function voiceSeconds(text: string): number {
  return Math.max(1, Math.min(60, Math.round(Array.from(text).length / 4)));
}

/** 按含义找表情：完全相同优先，其次互相包含 */
/** 意思相近的表情（表情库里没有原词时，从同一组里挑一个） */
const STICKER_FAMILIES: string[][] = [
  ['讨好', '撒娇', '求求', '拜托', '可怜', '卖萌', '乖巧', '眨眼', '求你'],
  ['开心', '高兴', '哈哈', '大笑', '笑', '嘿嘿', '得意', '耶', '快乐', '偷笑'],
  ['生气', '愤怒', '哼', '气死', '不爽', '炸毛', '发火', '凶'],
  ['哭', '难过', '委屈', '伤心', '大哭', '泪', '呜呜', '心碎'],
  ['害羞', '脸红', '羞', '捂脸', '不好意思'],
  ['无语', '尴尬', '汗', '流汗', '沉默', '翻白眼', '呆'],
  ['震惊', '惊讶', '吃惊', '惊', '啊这', '目瞪口呆'],
  ['晚安', '睡觉', '困', '打哈欠', '睡了'],
  ['爱你', '比心', '亲亲', '么么哒', '抱抱', '喜欢', '心动', '贴贴'],
  ['疑惑', '问号', '不懂', '啥', '黑人问号', '迷惑'],
  ['点赞', '好的', 'ok', '收到', '赞', '没问题', '可以'],
  ['再见', '拜拜', '溜了', '走了'],
  ['加油', '冲', '奋斗', '打气'],
  ['谢谢', '感谢', '谢啦', '抱拳'],
];
function family(word: string): number {
  const w = word.toLowerCase();
  return STICKER_FAMILIES.findIndex(f => f.some(x => w === x || (x.length >= 2 && w.includes(x))));
}

export function matchSticker(meaning: string, lib: StickerDef[]): StickerDef | undefined {
  const m = meaning.trim();
  if (!m) return undefined;
  const exact = lib.find(s => s.meaning === m) ?? lib.find(s => s.meaning.includes(m) || m.includes(s.meaning));
  if (exact) return exact;
  const f = family(m);
  return f < 0 ? undefined : lib.find(s => family(s.meaning) === f);
}

/** 把模型给的 content 转成消息内容；没有内容返回 null */
export function richFromProposal(c: Proposal['content'], stickers: StickerDef[] = [], resolve?: (sh: Partial<ShareContent>) => ShareContent | null): RichContent | null {
  if (!c) return null;
  const pick = (v: unknown) => String(v ?? '').trim();
  const image = pick(c.image);
  if (image) return { kind: 'image', text: image.slice(0, 300) };
  const voice = pick(c.voice);
  if (voice) return { kind: 'voice', text: voice.slice(0, MAX_TEXT), duration: voiceSeconds(voice) };
  const loc = pick(c.location);
  if (loc) return { kind: 'location', text: loc.slice(0, 80) };
  // 人物分享实物（好物、广场、朋友圈、歌）：按 ID 找到它；找不到就当链接
  const sh = c.share ? (resolve ? resolve(c.share as Partial<ShareContent>) : null) ?? cleanShare({ ...c.share, source: 'link' }) : null;
  if (sh) return { kind: 'share', text: sh.title, share: sh };
  const st = pick(c.sticker);
  if (st) {
    const hit = matchSticker(st, stickers);
    return { kind: 'sticker', text: (hit?.meaning ?? st).slice(0, 40), ...(hit ? { sticker: hit.id } : {}) };
  }
  const text = pick(c.text);
  return text ? { kind: 'text', text } : null;
}

/** 消息事件 payload 中的富内容字段 */
export function richPayload(r: RichContent): Record<string, unknown> {
  return {
    text: r.text,
    ...(r.kind !== 'text' ? { kind: r.kind } : {}),
    ...(r.duration ? { duration: r.duration } : {}),
    ...(r.sticker ? { sticker: r.sticker } : {}),
    ...(r.share ? { share: r.share } : {}),
  };
}

/** 给人看（注入、预览）的文字 */
export function richLabel(payload: Record<string, unknown>, forModel = true): string {
  const t = String(payload.text ?? '');
  switch (payload.kind) {
    case 'image':
      return forModel ? `[图片：${t}]` : '[图片]';
    case 'voice':
      return forModel ? `[语音 ${Number(payload.duration ?? voiceSeconds(t))}″：${t}]` : `[语音] ${Number(payload.duration ?? voiceSeconds(t))}″`;
    case 'location':
      return payload.live ? `[实时位置共享：${t}]` : `[位置：${t}]`;
    case 'sticker':
      return t ? `[表情：${t}]` : '[表情]';
    case 'share': {
      const sh = payload.share as ShareContent | undefined;
      return sh ? (forModel ? shareLabel(sh) : `[${SHARE_SOURCES[sh.source] ?? '分享'}] ${sh.title}`) : t;
    }
    default:
      return t;
  }
}

// ---------- 撤回 ----------

/** 被撤回的消息 ID → 撤回事件 */
export function recalledMap(a: Archive, chat: ChatView): Map<string, PhoneEvent> {
  const out = new Map<string, PhoneEvent>();
  for (const e of a.events) if (e.type === 'msg.recall' && isEventEffective(a, e, chat)) out.set(String(e.payload.target), e);
  return out;
}

function recallable(a: Archive, chat: ChatView, target: PhoneEvent | undefined, actor: string): string | null {
  if (!target || (target.type !== 'dm.send' && target.type !== 'group.send')) return '只能撤回文字、图片等消息';
  if (target.actor !== actor) return '只能撤回自己发的消息';
  if (!isEventEffective(a, target, chat)) return '这条消息已经失效';
  if (recalledMap(a, chat).has(target.id)) return '已经撤回过了';
  return null;
}

export function userRecall(a: Archive, ctx: ApplyContext, opId: string, eventId: string): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const target = a.events.find(e => e.id === eventId);
  const bad = recallable(a, ctx.chat, target, 'user');
  if (bad) return { ok: false, reason: bad };
  const e = pushEvent(a, ctx, { type: 'msg.recall', origin: 'user', actor: 'user', payload: { target: eventId }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

// ---------- 拍一拍 ----------

/** 在私聊（dm=人物 ID）或群聊里拍一拍某人 */
export function userPat(a: Archive, ctx: ApplyContext, opId: string, where: { dm?: string; group?: string }, target: string): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  if (where.group) {
    const g = groupStates(a, ctx.chat).get(where.group);
    if (!g || !g.userIn) return { ok: false, reason: '你不在这个群里' };
    if (target !== 'user' && !g.members.includes(target)) return { ok: false, reason: '对方不在群里' };
  } else {
    const pid = where.dm ?? '';
    const c = a.contacts[pid];
    if (!c || c.blocked) return { ok: false, reason: '对方不是可聊天的联系人' };
    if (target !== 'user' && target !== pid) return { ok: false, reason: '只能拍自己或对方' };
  }
  const e = pushEvent(a, ctx, { type: 'pat', origin: 'user', actor: 'user', payload: { target, ...(where.group ? { group: where.group } : { to: where.dm }) }, opId });
  const conv = where.group ? ensureGroupConv(a, where.group) : ensureDmConv(a, where.dm!);
  conv.hidden = false;
  conv.readSeq = e.seq;
  return { ok: true, eventId: e.id, duplicate: false };
}

// ---------- 红包 ----------

export interface RedPacketState {
  id: string;
  eventId: string;
  from: string;
  /** 私聊红包的接收人；群红包为 undefined */
  to?: string;
  group?: string;
  total: number;
  count: number;
  /** exclusive：群里的专属红包，只有 for 那个人能领（4.4） */
  mode: 'normal' | 'lucky' | 'exclusive';
  /** 专属红包给谁（'user' 或人物 ID） */
  for?: string;
  note: string;
  shares: number[];
  grabs: { actor: string; amount: number; seq: number; eventId: string }[];
  seq: number;
  /** 超过 24 小时没领完，剩下的已退回（4.4） */
  expired?: boolean;
  /** 退回了多少（分） */
  refunded?: number;
  /** 退回那条事件 */
  refundEventId?: string;
}

export const MAX_PACKET_COUNT = 50;

/**
 * 拆分红包：普通红包平均分（零头给第一个），拼手气用“二倍均值法”随机分。
 * 结果在发红包时就固定下来写进事件，领取顺序决定每人拿到的那一份。
 */
export function splitPacket(total: number, count: number, mode: 'normal' | 'lucky', rand: () => number = Math.random): number[] {
  if (count <= 1) return [total];
  if (mode === 'normal') {
    const base = Math.floor(total / count);
    const out = Array.from({ length: count }, () => base);
    out[0]! += total - base * count;
    return out;
  }
  const out: number[] = [];
  let left = total;
  for (let i = count; i > 1; i--) {
    const max = Math.floor((left / i) * 2) - 1;
    const v = Math.max(1, Math.min(left - (i - 1), Math.floor(rand() * max) + 1));
    out.push(v);
    left -= v;
  }
  out.push(left);
  return out;
}

export function redPacketStates(a: Archive, chat: ChatView): Map<string, RedPacketState> {
  const out = new Map<string, RedPacketState>();
  for (const e of a.events) {
    if ((e.type !== 'redpacket.send' && e.type !== 'redpacket.grab' && e.type !== 'redpacket.refund') || !isEventEffective(a, e, chat)) continue;
    const id = String(e.payload.packet);
    if (e.type === 'redpacket.send') {
      out.set(id, {
        id,
        eventId: e.id,
        from: e.actor,
        ...(e.payload.to ? { to: String(e.payload.to) } : {}),
        ...(e.payload.group ? { group: String(e.payload.group) } : {}),
        total: Number(e.payload.amount),
        count: Number(e.payload.count ?? 1),
        mode: e.payload.mode === 'lucky' ? 'lucky' : e.payload.mode === 'exclusive' && e.payload.for ? 'exclusive' : 'normal',
        ...(e.payload.for ? { for: String(e.payload.for) } : {}),
        note: String(e.payload.note ?? ''),
        shares: ((e.payload.shares as number[]) ?? [Number(e.payload.amount)]).map(Number),
        grabs: [],
        seq: e.seq,
      });
      continue;
    }
    const p = out.get(id);
    if (!p || p.expired) continue;
    if (e.type === 'redpacket.refund') {
      const left = p.total - p.grabs.reduce((n, g) => n + g.amount, 0);
      if (left <= 0) continue;
      p.expired = true;
      p.refunded = left;
      p.refundEventId = e.id;
      continue;
    }
    if (p.grabs.length >= p.shares.length || p.grabs.some(g => g.actor === e.actor)) continue;
    if (p.for && e.actor !== p.for) continue;
    p.grabs.push({ actor: e.actor, amount: p.shares[p.grabs.length]!, seq: e.seq, eventId: e.id });
  }
  return out;
}

/** 红包能不能被 actor 领：返回原因，可以领返回 null */
export function grabBlocker(a: Archive, chat: ChatView, p: RedPacketState | undefined, actor: string): string | null {
  if (!p) return '红包不存在';
  if (p.grabs.some(g => g.actor === actor)) return '已经领过了';
  if (p.grabs.length >= p.shares.length) return '红包已被领完';
  if (p.expired) return '红包已过期（超过 24 小时）';
  if (p.for && p.for !== actor) return '这是专属红包，只有指定的人能领';
  if (p.to) {
    if (p.to !== actor) return '这个红包不是发给你的';
  } else if (p.group) {
    const g = groupStates(a, chat).get(p.group);
    if (!g) return '群聊不存在';
    if (actor === 'user' ? !g.userIn : !g.members.includes(actor)) return '不在这个群里';
  }
  return null;
}

export function userSendRedPacket(
  a: Archive,
  ctx: ApplyContext,
  opId: string,
  where: { dm?: string; group?: string },
  amountText: string,
  count: number,
  mode: 'normal' | 'lucky' | 'exclusive',
  note: string,
  forId?: string,
): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const cents = parseAmount(amountText);
  if (cents === null) return { ok: false, reason: '金额要大于 0，最多两位小数' };
  const exclusive = !!where.group && mode === 'exclusive';
  const n = where.group && !exclusive ? Math.floor(count) : 1;
  if (!(n >= 1 && n <= MAX_PACKET_COUNT)) return { ok: false, reason: `红包个数要在 1–${MAX_PACKET_COUNT} 之间` };
  if (cents < n) return { ok: false, reason: '每个红包至少 0.01' };
  if (cents > 20_000 * n && (!where.group || exclusive)) return { ok: false, reason: '单个红包最多 200.00' };
  if (where.group) {
    const g = groupStates(a, ctx.chat).get(where.group);
    if (!g || !g.userIn) return { ok: false, reason: '你不在这个群里' };
    if (exclusive && (!forId || !g.members.includes(forId))) return { ok: false, reason: '专属红包要选一个群成员' };
  } else {
    const c = a.contacts[where.dm ?? ''];
    if (!c || c.blocked) return { ok: false, reason: '对方不是可聊天的联系人' };
  }
  const w = walletState(a, ctx.chat);
  if (!w.initialized) return { ok: false, reason: '先在钱包里设置初始余额' };
  if (cents > w.available) return { ok: false, reason: `余额不足，可用 ${formatMoney(w.available, w.currency)}` };
  const split = where.group && mode === 'lucky' ? 'lucky' : 'normal';
  const shares = splitPacket(cents, n, split);
  const e = pushEvent(a, ctx, {
    type: 'redpacket.send',
    origin: 'user',
    actor: 'user',
    payload: { packet: newId('rp'), ...(where.group ? { group: where.group } : { to: where.dm }), amount: cents, count: n, mode: exclusive ? 'exclusive' : split, ...(exclusive ? { for: forId } : {}), note: note.trim().slice(0, 30) || '恭喜发财，大吉大利', shares },
    opId,
  });
  const conv = where.group ? ensureGroupConv(a, where.group) : ensureDmConv(a, where.dm!);
  conv.hidden = false;
  conv.readSeq = e.seq;
  return { ok: true, eventId: e.id, duplicate: false };
}

export function userGrabRedPacket(a: Archive, ctx: ApplyContext, opId: string, packetId: string): OpResult {
  if (a.ops[opId]) return { ok: true, eventId: a.ops[opId]!, duplicate: true };
  const p = redPacketStates(a, ctx.chat).get(packetId);
  const bad = grabBlocker(a, ctx.chat, p, 'user');
  if (bad) return { ok: false, reason: bad };
  const e = pushEvent(a, ctx, { type: 'redpacket.grab', origin: 'user', actor: 'user', payload: { packet: packetId }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

// ---------- 模型提议 ----------

type R = { outcome: Outcome; eventId?: string; reason?: string };
type Resolve = (key: string | undefined) => string | undefined | 'failed';

export function applyWechat(a: Archive, p: Proposal, ctx: ApplyContext, counters: { messages: () => number; addMessage: () => void; interactions: number }, resolvePerson: Resolve, resolveGroup: (k: string | undefined) => string | undefined): R | null {
  const type = String(p.type ?? '');
  const origin = p.origin === 'extracted' ? 'extracted' : 'npc_initiative';
  const npc = (): string | R => {
    if (p.actor === 'user') return { outcome: 'rejected', reason: '模型不能替玩家操作' };
    const pid = resolvePerson(p.actor);
    if (pid === 'failed') return { outcome: 'rejected', reason: '依赖的提议未通过' };
    if (!pid) return { outcome: 'rejected', reason: '人物不存在' };
    return pid;
  };
  switch (type) {
    case 'msg.recall': {
      const pid = npc();
      if (typeof pid !== 'string') return pid;
      const target = a.events.find(e => e.id === p.refers);
      const bad = recallable(a, ctx.chat, target, pid);
      if (bad) return { outcome: 'rejected', reason: bad };
      const e = pushEvent(a, ctx, { type: 'msg.recall', origin, actor: pid, payload: { target: target!.id } });
      return { outcome: 'committed', eventId: e.id };
    }
    case 'pat': {
      const pid = npc();
      if (typeof pid !== 'string') return pid;
      if (counters.interactions >= ctx.limits.maxInteractions) return { outcome: 'rejected', reason: '超过本轮互动上限' };
      const gid = resolveGroup(p.group);
      const target = p.target === 'user' || !p.target ? 'user' : resolvePerson(p.target);
      if (!target || target === 'failed') return { outcome: 'rejected', reason: '拍的对象不存在' };
      if (gid) {
        const g = groupStates(a, ctx.chat).get(gid);
        if (!g || !g.userIn || !g.members.includes(pid)) return { outcome: 'rejected', reason: '不在这个群里' };
      } else {
        const c = a.contacts[pid];
        if (!c || c.blocked) return { outcome: 'rejected', reason: '不是可聊天的联系人' };
      }
      counters.interactions += 1;
      const e = pushEvent(a, ctx, { type: 'pat', origin, actor: pid, payload: { target, ...(gid ? { group: gid } : { to: 'user' }) } });
      (gid ? ensureGroupConv(a, gid) : ensureDmConv(a, pid)).hidden = false;
      return { outcome: 'committed', eventId: e.id };
    }
    case 'redpacket.send': {
      const pid = npc();
      if (typeof pid !== 'string') return pid;
      // 正文里写到的红包：依据就是正文，上限放宽到十倍，不被本轮消息数挤掉（多放两条），同一个只收一次
      const fromStory = origin === 'extracted' && ctx.source.kind === 'reply';
      if (!fromStory && !String(p.basis ?? '').trim()) return { outcome: 'rejected', reason: '发红包需要写明合理原因' };
      const cents = parseAmount(p.amount ?? '');
      if (cents === null) return { outcome: 'rejected', reason: '金额缺失或格式不对' };
      if (cents > ctx.limits.maxNpcTransfer * (fromStory ? 10 : 1)) return { outcome: 'rejected', reason: '超过人物单笔上限' };
      if (counters.messages() >= ctx.limits.maxMessages + (fromStory ? 2 : 0)) return { outcome: 'rejected', reason: '超过本轮消息上限' };
      const gid = resolveGroup(p.group);
      if (fromStory && sameStoryMoney(a, ctx.chat, { type: 'redpacket.send', actor: pid, to: gid ?? 'user', amount: cents }, ctx.now)) return { outcome: 'noop', reason: '这个红包已经记过了' };
      let count = 1;
      let forId: string | undefined;
      if (gid) {
        const g = groupStates(a, ctx.chat).get(gid);
        if (!g || !g.userIn || !g.members.includes(pid)) return { outcome: 'rejected', reason: '不在这个群里' };
        // 专属红包（4.4）：写了 for 就只给那一个人（{{user}} 或群里的人）
        if (p.for !== undefined && p.for !== null && String(p.for).trim()) {
          const f = p.for === 'user' ? 'user' : resolvePerson(String(p.for));
          if (!f || f === 'failed' || f === pid || (f === 'user' ? !g.userIn : !g.members.includes(f))) return { outcome: 'rejected', reason: '专属红包要给群里的人' };
          forId = f;
        }
        count = forId ? 1 : Math.max(1, Math.min(MAX_PACKET_COUNT, Math.floor(Number(p.count ?? g.members.length + 1)) || 1));
      } else {
        const c = a.contacts[pid];
        if (!c || c.blocked) return { outcome: 'rejected', reason: '不是可聊天的联系人' };
      }
      if (cents < count) return { outcome: 'rejected', reason: '金额太小' };
      const mode = gid && !forId && p.mode === 'lucky' ? 'lucky' : 'normal';
      const e = pushEvent(a, ctx, {
        type: 'redpacket.send',
        origin,
        actor: pid,
        payload: { packet: newId('rp'), ...(gid ? { group: gid } : { to: 'user' }), amount: cents, count, mode: forId ? 'exclusive' : mode, ...(forId ? { for: forId } : {}), note: String(p.note ?? '').slice(0, 30) || '恭喜发财，大吉大利', shares: splitPacket(cents, count, mode) },
      });
      (gid ? ensureGroupConv(a, gid) : ensureDmConv(a, pid)).hidden = false;
      counters.addMessage();
      return { outcome: 'committed', eventId: e.id };
    }
    case 'redpacket.grab': {
      const pid = npc();
      if (typeof pid !== 'string') return pid;
      const packet = redPacketStates(a, ctx.chat).get(String(p.packet));
      const bad = grabBlocker(a, ctx.chat, packet, pid);
      if (bad) return { outcome: bad === '已经领过了' ? 'noop' : 'rejected', reason: bad };
      const e = pushEvent(a, ctx, { type: 'redpacket.grab', origin, actor: pid, payload: { packet: packet!.id } });
      return { outcome: 'committed', eventId: e.id };
    }
    default:
      return null;
  }
}
