/**
 * 正文里一行一条的线上聊天，原位画成气泡（在它本来的位置，不挪到末尾）。
 * - 你有自己的气泡脚本 / 正则（例如“线上聊天气泡”）时默认不画，交给它；设置里可以改成总是用小手机的，或者不画。
 * - 只改显示：原文藏在气泡后面（复制、编辑、重新生成都不受影响），关掉以后原样还原。
 * - 看不出来是谁的、格式对不上的行不动。
 */
import type { ChatLine } from '../core/storytext.ts';
import { avatarColor, h } from './dom.ts';

const WRAP = 'stphone-inline';
const SRC = 'stphone-inline-src';

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** 先把之前画过的还原成原文 */
export function restoreInline(textEl: Element): void {
  delete (textEl as HTMLElement).dataset.spInline;
  for (const w of Array.from(textEl.querySelectorAll(`.${WRAP}`))) {
    const src = w.querySelector(`:scope > .${SRC}`);
    if (src) w.replaceWith(...Array.from(src.childNodes));
    else w.remove();
  }
}

/** 一段（被 <br> 隔开的）子节点 */
export interface Run {
  nodes: ChildNode[];
  br: ChildNode | null;
  text: string;
}

export function runsOf(el: Element): Run[] {
  const out: Run[] = [];
  let cur: ChildNode[] = [];
  const push = (br: ChildNode | null) => {
    out.push({ nodes: cur, br, text: norm(cur.map(n => n.textContent ?? '').join('')) });
    cur = [];
  };
  for (const n of Array.from(el.childNodes)) {
    if (n.nodeName === 'BR') push(n);
    else if (n.nodeType === 1 && /^(P|DIV|UL|OL|LI|BLOCKQUOTE|TABLE|PRE|H\d|DETAILS)$/.test(n.nodeName)) {
      if (cur.length) push(null);
    } else cur.push(n);
  }
  if (cur.length) push(null);
  return out;
}

function bubble(l: ChatLine, mine: boolean, showName: boolean): HTMLElement {
  const label: Record<string, string> = { voice: '语音', image: '图片', video: '视频', sticker: '表情', location: '位置', file: '文件', call: '通话', gift: '礼物', redpacket: '红包' };
  let content: HTMLElement;
  if (l.type === 'transfer') content = h('div', { class: 'spr-transfer' }, h('b', null, l.content), h('span', null, `转账${l.extra ? ` · ${l.extra}` : ''}`));
  else if (l.type === 'redpacket') content = h('div', { class: 'spr-transfer spr-packet' }, h('b', null, l.content || '红包'), h('span', null, '红包'));
  else if (l.type === 'recall' || l.type === 'pat' || l.type === 'system') return h('div', { class: 'spr-sys' }, l.content);
  else content = h('div', { class: 'spr-bubble' }, label[l.type] ? h('span', { class: 'spr-kind' }, `[${label[l.type]}] `) : null, l.content);
  return h('div', { class: `spr-msg ${mine ? 'spr-mine' : 'spr-other'}` }, showName ? h('div', { class: 'spr-sender' }, l.from) : null, content);
}

/**
 * 在一条楼层的正文里找到这些聊天行，原位换成气泡。返回画了几行。
 * @param isUser 发送方是不是 {{user}}
 */
export function paintInline(textEl: Element, lines: ChatLine[], isUser: (name: string) => boolean, align: string): number {
  // 已经画过同样的内容就不动（别的脚本可能在监听正文的变化，来回改会打架）
  const sig = `${align}|${lines.map(l => l.raw).join('\n')}`;
  const el0 = textEl as HTMLElement;
  if (el0.dataset.spInline === sig && textEl.querySelector(`.${WRAP}`)) return 0;
  restoreInline(textEl);
  delete el0.dataset.spInline;
  if (!lines.length) return 0;
  const byRaw = new Map(lines.map(l => [norm(l.raw), l]));
  let painted = 0;
  const containers = [textEl, ...Array.from(textEl.querySelectorAll('p, div, li, blockquote'))].filter(el => !el.closest(`.${WRAP}, .stphone-scard`));
  for (const el of containers) {
    const runs = runsOf(el);
    let group: { run: Run; line: ChatLine }[] = [];
    const flush = () => {
      if (!group.length) return;
      const first = group[0]!.run.nodes[0];
      if (!first) return void (group = []);
      // 只有一个对象：顶上写 TA 的名字；好几个人（群聊）：每条写名字
      const others = [...new Set(group.flatMap(g => [g.line.from, g.line.to]).filter(n => n && !isUser(n)))];
      const many = new Set(group.map(g => g.line.from).filter(n => !isUser(n))).size > 1;
      const title = others.length === 1 ? others[0]! : '';
      const src = h('span', { class: SRC, hidden: true });
      const wrap = h(
        'div',
        { class: `${WRAP} stphone-receipt`, dataset: { align } },
        title ? h('div', { class: 'spr-head' }, h('span', { class: 'spr-av', style: { background: avatarColor(title) } }, Array.from(title)[0] ?? '?'), h('span', { class: 'spr-name' }, title), group[0]!.line.time ? h('span', { class: 'spr-time' }, group[0]!.line.time) : null) : null,
        h('div', { class: 'spr-body' }, group.map(g => bubble(g.line, isUser(g.line.from), many && !isUser(g.line.from)))),
        src,
      );
      el.insertBefore(wrap, first);
      for (const g of group) {
        src.append(...g.run.nodes);
        if (g.run.br) src.append(g.run.br);
      }
      painted += group.length;
      group = [];
    };
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i]!;
      let line = run.text ? byRaw.get(run.text) : undefined;
      let merged: Run = run;
      // 一条消息里有换行：括号跨了好几段，拼起来再对
      if (!line && run.text.startsWith('[') && !run.text.endsWith(']')) {
        for (let k = 1; k <= 8 && i + k < runs.length; k++) {
          const parts = runs.slice(i, i + k + 1);
          const joined = norm(parts.map(r => r.text).join(' '));
          const hit = byRaw.get(joined);
          if (hit) {
            line = hit;
            merged = { nodes: parts.flatMap((r, j) => (j < parts.length - 1 && r.br ? [...r.nodes, r.br] : r.nodes)), br: parts.at(-1)!.br, text: joined };
            i += k;
            break;
          }
        }
      }
      if (line && merged.nodes.length) group.push({ run: merged, line });
      else if (run.text) flush();
      // 空行（只有 <br>）不打断一组
    }
    flush();
  }
  if (painted) el0.dataset.spInline = sig;
  return painted;
}
