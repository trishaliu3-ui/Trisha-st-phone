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
import { findPerson, normText } from './who.ts';

export function chatLineProposals(a: Archive, chat: ChatView, lines: ChatLine[], names: { user: string; char: string }): Proposal[] {
  const norm = (s: string) => s.trim().toLowerCase();
  const isUser = (n: string) => ['{{user}}', '我', 'user', norm(names.user)].includes(norm(n));
  const person = (n: string): string | undefined => {
    const k = norm(n === '{{char}}' ? names.char : n);
    if (!k) return undefined;
    // 全名、别名、备注、简称都认（“托比”就是“托比·莫兰”）；几个人都对得上时不猜
    const who = findPerson(a, n === '{{char}}' ? names.char : n, { skipGone: true });
    if (who && 'id' in who) return who.id;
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
      .map(e => `${e.actor}|${normText(String(e.payload.text ?? ''))}`),
  );
  const out: Proposal[] = [];
  /** 还不是人物的发送者（刚出场的人、没存的号码）：先建人物，消息放进陌生人 */
  const fresh = new Map<string, string>();
  const newcomer = (n: string): string | undefined => {
    const name = n.trim().replace(/^[@＠]/, '');
    if (!name || name.length > 20 || /^(群|系统|system)/i.test(name)) return undefined;
    const k = norm(name);
    if (fresh.has(k)) return fresh.get(k);
    if (fresh.size >= 3) return undefined;
    const ref = `np${fresh.size + 1}`;
    const number = /^[+\d][\d\s\-()]{4,}$/.test(name);
    out.push({ ref, type: 'person.create', kind: 'new', origin: 'extracted', person: { name: number ? `号码 ${name}` : name, summary: number ? '正文里给{{user}}发来消息的陌生号码' : '正文里给{{user}}发来消息的人' } } as unknown as Proposal);
    fresh.set(k, `$${ref}`);
    return `$${ref}`;
  };
  for (const l of lines) {
    if (['typing', 'system', 'recall', 'pat'].includes(l.type) || !l.content.trim()) continue;
    const fromUser = isUser(l.from);
    const toUser = isUser(l.to || names.user);
    const from = fromUser ? 'user' : (person(l.from) ?? (toUser && !group(l.to) ? newcomer(l.from) : undefined));
    // 格式里没有接收方：{{user}} 发的算发给角色卡的人，别人发的算发给 {{user}}
    const toName = l.to || (fromUser ? names.char : names.user);
    const g = group(toName);
    const to = isUser(toName) ? 'user' : g ? undefined : person(toName);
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
    const key = `${from}|${normText(text)}`;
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
                : l.type === 'video'
                  ? { text: `[视频] ${text}` }
                  : l.type === 'gift'
                    ? { text: `[礼物] ${text}` }
                    : { text };
    const quote = from === 'user' ? { quote: true } : {};
    const sms = l.type === 'sms' ? { via: 'sms' } : {};
    const num = from.startsWith('$') && /^[+\d][\d\s\-()]{4,}$/.test(l.from.trim()) ? { number: l.from.trim() } : {};
    if (g) out.push({ type: 'group.send', kind: 'new', origin: 'extracted', group: g, actor: from, content: { ...content, ...quote } } as unknown as Proposal);
    else out.push({ type: 'dm.send', kind: 'new', origin: 'extracted', actor: from, to, ...sms, ...num, content: { ...content, ...quote } } as unknown as Proposal);
  }
  return out.slice(0, 30);
}
