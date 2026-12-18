/**
 * 导出聊天记录（任务 3.5）：把一个会话变成能直接读的纯文本。
 *
 * - 只导出手机上看得到的消息：删掉的、撤掉的不在里面；撤回的写“撤回了一条消息”（不写原文）。
 * - 时间用剧情时间（和聊天页的时间分隔一样），换天时加一行日期。
 * - 图片、语音、表情、转账这些都写成文字，读起来像一份聊天记录。
 * - 纯函数，不碰界面；界面层负责下载。
 */
import type { ChatView } from './archive.ts';
import { dateStr, parts, timeline, timeStr, WEEKDAYS } from './clock.ts';
import { formatMoney, groupStates, walletState } from './social.ts';
import type { Archive } from './types.ts';
import { SHARE_SOURCES } from './wechat.ts';
import { convMessages, displayName, strangerTitle, type DisplayMessage } from './views.ts';
import { strangerThread } from './apply.ts';

export interface ExportOpts {
  /** 导出时的现实时间（写在开头） */
  now?: Date;
  /** 插件版本（写在开头） */
  version?: string;
}

export interface ConvExport {
  convId: string;
  title: string;
  /** 正文里的条数（不含系统提示） */
  count: number;
  text: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

function dayLabel(t: number): string {
  const p = parts(t);
  return `${p.y}年${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}`;
}

function realStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const TRANSFER_STATUS: Record<string, string> = { pending: '待收款', accepted: '已收款', returned: '已退还' };

/** 一条消息的内容（不含时间和说话人） */
export function messageBody(m: DisplayMessage, currency = '¥'): string {
  const tail = m.text ? ` ${m.text}` : '';
  switch (m.kind) {
    case 'image':
      return `[图片]${tail}`;
    case 'voice':
      return `[语音 ${m.duration ?? 1}″]${tail}`;
    case 'location':
      return `[位置]${tail}`;
    case 'sticker':
      return m.text ? `[表情：${m.text}]` : '[表情]';
    case 'share': {
      const sh = m.share;
      if (!sh) return `[分享]${tail}`;
      const src = SHARE_SOURCES[sh.source] ?? '分享';
      const head = `[分享·${src}] ${sh.title}${sh.author ? `（${sh.author}）` : ''}${sh.desc ? ` —— ${sh.desc}` : ''}`;
      const items = (sh.items ?? []).map(it => `\n      ${it.name}：${it.text}`).join('');
      return head + items;
    }
    case 'transfer': {
      const amt = m.transfer?.amount ?? m.amount ?? 0;
      const st = m.transfer ? TRANSFER_STATUS[m.transfer.status] : '';
      return `[转账 ${formatMoney(amt, currency)}${st ? ` · ${st}` : ''}]${tail}`;
    }
    case 'redpacket': {
      const p = m.packet;
      const info = p ? `${p.count > 1 ? `${p.count} 个 · ` : ''}已领 ${p.grabs.length}/${p.count}` : '';
      return `[红包${info ? ` · ${info}` : ''}] ${m.text || '恭喜发财，大吉大利'}`;
    }
    default:
      return m.text;
  }
}

/** 会话的标题（和消息列表一致） */
export function convTitle(a: Archive, chat: ChatView, convId: string): string {
  const conv = a.convs[convId];
  if (!conv) return '';
  if (conv.kind === 'group') return groupStates(a, chat).get(conv.personId)?.name ?? '群聊';
  const p = a.people[conv.personId];
  if (!p) return '';
  return !a.contacts[p.id] && strangerThread(a, chat, p.id) ? strangerTitle(a, chat, p.id) : displayName(a, p.id);
}

/** 导出一个会话；会话不存在时返回 null。 */
export function exportConv(a: Archive, chat: ChatView, convId: string, opts: ExportOpts = {}): ConvExport | null {
  const conv = a.convs[convId];
  if (!conv) return null;
  const title = convTitle(a, chat, convId);
  if (!title) return null;
  const msgs = convMessages(a, chat, convId);
  const tl = timeline(a, chat);
  const currency = walletState(a, chat).currency;
  const me = displayName(a, 'user');
  const nameOf = (id: string) => (id === 'user' ? me : a.people[id] ? displayName(a, id) : '某人');
  const isGroup = conv.kind === 'group';

  const lines: string[] = [];
  let lastDay: number | null = null;
  let first: number | null = null;
  let last: number | null = null;
  let count = 0;
  for (const m of msgs) {
    const t = tl.at.get(m.eventId);
    if (t !== undefined) {
      const day = Math.floor(t / 1440);
      if (day !== lastDay) {
        if (lines.length) lines.push('');
        lines.push(`—— ${dayLabel(t)} ——`);
        lastDay = day;
      }
      first ??= t;
      last = t;
    }
    const hm = t !== undefined ? `${timeStr(parts(t))} ` : '';
    if (m.kind === 'system') {
      lines.push(`${hm}〔${m.text}〕`);
      continue;
    }
    count++;
    const marks = [m.sms ? '短信' : '', m.fromStory ? '正文里' : '', m.status === 'needs_info' ? '待确认' : ''].filter(Boolean);
    const quote = m.replyTo ? `\n      ↳ 回复 ${nameOf(m.replyTo.actor)}：${m.replyTo.text}` : '';
    lines.push(`${hm}${nameOf(m.actor)}：${messageBody(m, currency)}${marks.length ? `（${marks.join('·')}）` : ''}${quote}`);
  }

  const head: string[] = [`聊天记录：${title}${isGroup ? '（群聊）' : ''}`];
  if (isGroup) {
    const g = groupStates(a, chat).get(conv.personId);
    if (g) head.push(`成员：${[...(g.userIn ? [me] : []), ...g.members.map(nameOf)].join('、')}`);
  } else if (a.people[conv.personId] && displayName(a, conv.personId) !== a.people[conv.personId]!.name) {
    head.push(`对方：${a.people[conv.personId]!.name}`);
  }
  const range = first !== null && last !== null ? (dateStr(parts(first)) === dateStr(parts(last)) ? dayLabel(first) : `${dayLabel(first)} 至 ${dayLabel(last)}`) : '';
  head.push(`共 ${count} 条消息${range ? ` · 剧情时间 ${range}` : ''}`);
  const packed = a.compacted?.[convId];
  if (packed?.count) head.push(`更早的 ${packed.count} 条已经整理进记忆，不在这份记录里`);
  if (conv.clearedSeq > 0) head.push('你删除过这个会话，删除之前的消息不在这份记录里');
  if (opts.now) head.push(`导出于 ${realStamp(opts.now)}${opts.version ? `（SillyPhone Duo ${opts.version}）` : ''}`);
  head.push('────────────────');

  const body = lines.length ? lines : ['（还没有消息）'];
  return { convId, title, count, text: `${head.join('\n')}\n\n${body.join('\n')}\n` };
}

/** 能导出的会话（有消息的），顺序和消息列表一样：最近聊过的在前。 */
export function exportableConvs(a: Archive, chat: ChatView): { convId: string; title: string; count: number; group: boolean }[] {
  const out: { convId: string; title: string; count: number; group: boolean; lastSeq: number }[] = [];
  for (const conv of Object.values(a.convs)) {
    const title = convTitle(a, chat, conv.id);
    if (!title) continue;
    const msgs = convMessages(a, chat, conv.id).filter(m => m.kind !== 'system');
    if (!msgs.length) continue;
    out.push({ convId: conv.id, title, count: msgs.length, group: conv.kind === 'group', lastSeq: msgs.at(-1)!.seq });
  }
  return out.sort((x, y) => y.lastSeq - x.lastSeq).map(({ lastSeq: _l, ...r }) => r);
}

/** 文件名里不能用的字符换掉，太长的截短 */
export function safeFileName(s: string, max = 40): string {
  const t = s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  return [...(t || '聊天')].slice(0, max).join('');
}

/** 一批导出的文件名：重名的加序号 */
export function exportFileNames(items: { title: string }[]): string[] {
  const used = new Map<string, number>();
  return items.map(it => {
    const base = safeFileName(it.title);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return `${base}${n > 1 ? `-${n}` : ''}.txt`;
  });
}
