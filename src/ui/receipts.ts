import type { PhoneApp } from '../app.ts';
import { isAnchorActive, idSet } from '../core/archive.ts';
import { formatMoney, groupStates, transferStates } from '../core/social.ts';
import type { PhoneEvent } from '../core/types.ts';
import { displayName } from '../core/views.ts';
import * as host from '../host/st.ts';
import { avatarColor, h } from './dom.ts';
import { richLabel } from '../core/wechat.ts';
import { chatLines, stripThinking, type ChatFormat } from '../core/storytext.ts';
import { paintInline, restoreInline } from './inline-bubbles.ts';
import { storyCards, type StoryCard } from '../core/story-cards.ts';
import { squareState, type SquareState } from '../core/square.ts';
import { paintStoryCards, restoreStoryCards, storyCardEl } from './story-cards.ts';

const HOST_CLASS = 'stphone-receipt-host';

let rerender: (() => void) | null = null;
/** 设置改了以后重新画一遍正文里的卡片 */
export function setReceiptRenderer(fn: () => void): void {
  rerender = fn;
}
export function refreshReceipts(): void {
  rerender?.();
}
const TYPES = ['dm.send', 'group.send', 'transfer.send', 'moment.post', 'redpacket.send'];

/**
 * 正文里的只读手机卡片：内容直接取自正式事件，不含任何按钮、输入框或链接。
 * 只处理插件自己的挂载节点，不动正文文字和其他扩展的内容。
 */
/** 正文里的聊天行：同一段文字只解析一次（每次手机有变化都会重画，聊天长了很耗时） */
const lineCache = new Map<string, ReturnType<typeof chatLines>>();
function linesOf(mes: string, formats: ChatFormat[]): ReturnType<typeof chatLines> {
  const key = `${JSON.stringify(formats)}\u0000${mes}`;
  let v = lineCache.get(key);
  if (!v) {
    v = chatLines(stripThinking(mes), formats);
    if (lineCache.size > 400) lineCache.delete(lineCache.keys().next().value!);
    lineCache.set(key, v);
  }
  return v;
}

export interface InlineOpts {
  mode: 'auto' | 'phone' | 'off';
  formats: ChatFormat[];
}

export function renderReceipts(app: PhoneApp, enabled: boolean, align?: 'left' | 'center' | 'right', inline: InlineOpts = { mode: 'auto', formats: [] }): void {
  const chatEl = document.getElementById('chat');
  if (!chatEl) return;
  const { user } = host.names();
  const isUser = (n: string) => ['{{user}}', '我', 'user', user.toLowerCase()].includes(n.trim().toLowerCase());
  // 正文里的聊天行：原位画成气泡（有别的气泡脚本时默认交给它）
  const other = inline.mode === 'auto' ? host.bubbleRenderer() : null;
  const paint = inline.mode === 'phone' || (inline.mode === 'auto' && !other);
  const s = app.state;
  const view = s ? app.chat() : null;
  const groups = s && view ? groupStates(s, view) : new Map<string, { name: string }>();
  const transfers = s && view ? transferStates(s, view) : new Map<string, { status: string }>();
  // 广场的状态算一次就够（只有这一楼有广场的卡片时才算）
  let sq: SquareState | undefined;
  const sqOf = () => (sq ??= squareState(s!, view!));
  // 广场帖子、热搜这些卡片放回正文里原来那一段（聊天气泡设成“不画”时一律放在末尾）
  const inPlace = inline.mode !== 'off';
  for (const mes of Array.from(chatEl.querySelectorAll<HTMLElement>('.mes[mesid]'))) {
    mes.querySelector(`:scope .${HOST_CLASS}`)?.remove();
    const msg = host.messageAt(Number(mes.getAttribute('mesid')));
    const textEl = mes.querySelector('.mes_text');
    const lines = msg?.mes ? linesOf(String(msg.mes), inline.formats) : [];
    if (textEl) {
      if (paint && lines.length) paintInline(textEl, lines, isUser, align ?? 'left');
      else restoreInline(textEl);
    }
    if (!enabled || !s || !view || !msg?.stphone_mid || msg.is_user) {
      if (textEl) restoreStoryCards(textEl);
      continue;
    }
    // 正文里已经写了的聊天行（不管是原样、别的脚本画的还是我们画的）不再在末尾重复一张卡片
    const inText = new Set(lines.map(l => l.content.trim()));
    const anchor = { mid: String(msg.stphone_mid), swipe: Number(msg.swipe_id ?? 0) };
    let leftCards: StoryCard[] = [];
    try {
      const cards = storyCards(s, view, anchor, sqOf);
      if (textEl && inPlace) leftCards = paintStoryCards(textEl, cards, align ?? 'left');
      else {
        if (textEl) restoreStoryCards(textEl);
        leftCards = cards;
      }
    } catch (err) {
      console.error('[stphone] 正文里的手机卡片画不出来', err);
    }
    const events = s.events.filter(
      e =>
        TYPES.includes(e.type) &&
        e.source.kind === 'reply' &&
        e.source.anchor?.mid === anchor.mid &&
        e.source.anchor?.swipe === anchor.swipe &&
        (e.status === 'committed' || e.status === 'needs_info') &&
        !(e.origin === 'extracted' && inText.has(String(e.payload.text ?? e.payload.voice ?? e.payload.image ?? e.payload.sticker ?? e.payload.location ?? '').trim())) &&
        !idSet(s.revokedEvents).has(e.id) &&
        isAnchorActive(e.source.anchor, view),
    );
    if (!events.length && !leftCards.length) continue;
    const byConv = new Map<string, PhoneEvent[]>();
    for (const e of events) {
      const key = e.payload.group ? `g:${String(e.payload.group)}` : e.type === 'moment.post' ? `m:${e.id}` : `d:${e.actor === 'user' ? String(e.payload.to) : e.actor}`;
      byConv.set(key, [...(byConv.get(key) ?? []), e]);
    }
    const cards = [...byConv].map(([key, evs]) => {
      const kind = key[0];
      const id = key.slice(2);
      const title = kind === 'g' ? (groups.get(id)?.name ?? '群聊') : kind === 'm' ? `${displayName(s, evs[0]!.actor)} 的朋友圈` : displayName(s, id);
      const seed = kind === 'd' ? (s.people[id]?.name ?? title) : title;
      const line = (e: PhoneEvent) => {
        const after = e.status === 'needs_info' ? (e.payload.waitFor ? '等你确认自己那句后显示' : '待确认，尚未发送') : e.origin !== 'extracted' ? '这段正文之后收到' : '';
        let content: HTMLElement;
        if (e.type === 'transfer.send') {
          const t = transfers.get(String(e.payload.transfer));
          const st = e.status === 'needs_info' ? '待确认' : !t ? '' : t.status === 'pending' ? '待领取' : t.status === 'accepted' ? '已收款' : '已退还';
          content = h('div', { class: 'spr-transfer' }, h('b', null, formatMoney(Number(e.payload.amount))), h('span', null, `转账 · ${st}`));
        } else if (e.type === 'redpacket.send') {
          content = h('div', { class: 'spr-transfer spr-packet' }, h('b', null, String(e.payload.note ?? '红包')), h('span', null, '红包'));
        } else if (e.type === 'moment.post') {
          content = h('div', { class: 'spr-bubble' }, String(e.payload.text ?? ''), e.payload.image ? `\n[图片：${String(e.payload.image)}]` : '');
        } else {
          content = h('div', { class: 'spr-bubble' }, richLabel(e.payload));
        }
        return h(
          'div',
          { class: `spr-msg ${e.actor === 'user' ? 'spr-mine' : 'spr-other'}` },
          kind === 'g' && e.actor !== 'user' ? h('div', { class: 'spr-sender' }, displayName(s, e.actor)) : null,
          content,
          after ? h('div', { class: `spr-note${e.status === 'needs_info' ? '' : ' spr-after'}` }, after) : null,
        );
      };
      return h(
        'div',
        { class: 'stphone-receipt', role: 'figure', 'aria-label': `手机：${title}` },
        h('div', { class: 'spr-head' }, h('span', { class: 'spr-av', style: { background: avatarColor(seed) } }, Array.from(title)[0] ?? '?'), h('span', { class: 'spr-name' }, title)),
        h('div', { class: 'spr-body' }, evs.map(line)),
      );
    });
    const hostEl = h('div', { class: HOST_CLASS, dataset: { align: align ?? 'left' } }, cards, leftCards.map(storyCardEl));
    const text = mes.querySelector('.mes_text');
    if (text) text.after(hostEl);
    else mes.querySelector('.mes_block')?.append(hostEl);
  }
}
