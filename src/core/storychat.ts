/**
 * 正文里固定格式的线上聊天（[类型|发送方|接收方|内容|附加|时间]）→ 手机里的消息。
 * 不调用模型：能确定是 {{user}} 和某个联系人（或某个群）之间的，就按“正文里明确发生的事”记进去；
 * 人物之间的私聊不是 {{user}} 手机里的东西，不记。已经记过的同一句不重复记。
 */
import { isEventEffective, type ChatView } from './archive.ts';
import type { Proposal } from './protocol.ts';
import { groupStates } from './social.ts';
import type { ChatLine } from './storytext.ts';
import type { Archive } from './types.ts';

export function chatLineProposals(a: Archive, chat: ChatView, lines: ChatLine[], names: { user: string; char: string }): Proposal[] {
  const norm = (s: string) => s.trim().toLowerCase();
  const isUser = (n: string) => ['{{user}}', '我', 'user', norm(names.user)].includes(norm(n));
  const person = (n: string): string | undefined => {
    const k = norm(n === '{{char}}' ? names.char : n);
    if (!k) return undefined;
    for (const p of Object.values(a.people)) {
      if (p.status) continue;
      if (norm(p.name) === k || p.aliases.some(x => norm(x) === k) || norm(a.contacts[p.id]?.remark ?? '') === k) return p.id;
    }
    // 角色卡名是“芙林”，聊天里写“Flynn”：卡名对应的人
    if (k === norm(names.char)) return Object.values(a.people).find(p => norm(p.name) === norm(names.char))?.id;
    return undefined;
  };
  const groups = [...groupStates(a, chat).values()];
  const group = (n: string) => groups.find(g => norm(g.name) === norm(n) && g.userIn)?.id;
  // 已经有的消息：同一个人、同一句话不再记
  const seen = new Set(
    a.events
      .filter(e => (e.type === 'dm.send' || e.type === 'group.send') && isEventEffective(a, e, chat))
      .slice(-80)
      .map(e => `${e.actor}|${String(e.payload.text ?? '').trim()}`),
  );
  const out: Proposal[] = [];
  for (const l of lines) {
    if (l.type === 'typing' || l.type === 'system' || !l.content.trim()) continue;
    const fromUser = isUser(l.from);
    const from = fromUser ? 'user' : person(l.from);
    const g = group(l.to);
    const to = isUser(l.to) ? 'user' : g ? undefined : person(l.to);
    if (!from || (!to && !g) || (from !== 'user' && to !== 'user' && !g) || (from === 'user' && to === 'user')) continue;
    const text = l.content.trim();
    if (l.type === 'call' || l.type === '通话') {
      const other = from === 'user' ? to : from;
      if (!other || other === 'user') continue;
      out.push({ type: 'call.log', origin: 'extracted', actor: from, with: other, call: /视频/.test(l.extra) ? 'video' : 'voice', result: /未接|没接|拒/.test(text) ? 'missed' : 'done', summary: `${text}${l.extra ? `（${l.extra}）` : ''}` } as unknown as Proposal);
      continue;
    }
    if (l.type === 'transfer' || l.type === '转账') {
      const amount = Number(text.replace(/[^\d.]/g, ''));
      if (!amount || g) continue;
      out.push({ type: 'transfer.send', origin: 'extracted', actor: from, to, amount, note: l.extra.slice(0, 20), basis: '正文里的转账' } as unknown as Proposal);
      continue;
    }
    if (l.type === 'redpacket' || l.type === '红包') continue; // 没有金额，记不了
    const key = `${from}|${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const content =
      l.type === 'voice' || l.type === '语音'
        ? { voice: text }
        : l.type === 'image' || l.type === '图片'
          ? { image: text }
          : l.type === 'sticker' || l.type === '表情'
            ? { sticker: text }
            : l.type === 'location' || l.type === '位置'
              ? { location: text }
              : l.type === 'file'
                ? { text: `[文件] ${text}` }
                : { text };
    const quote = from === 'user' ? { quote: true } : {};
    if (g) out.push({ type: 'group.send', kind: 'new', origin: 'extracted', group: g, actor: from, content: { ...content, ...quote } } as unknown as Proposal);
    else out.push({ type: 'dm.send', kind: 'new', origin: 'extracted', actor: from, to, content: { ...content, ...quote } } as unknown as Proposal);
  }
  return out.slice(0, 30);
}
