/**
 * 正文里的手机卡片（任务 2.7）：广场帖子、热搜、广场私信、朋友圈评论、通话、信、日历、小游戏、心动上的约，
 * 画成和手机里一样的只读卡片。
 * - 正文里能找到原文的：放回原来那一段（那一段基本就是帖子 / 热搜本身时，原文藏在卡片后面，复制、编辑、重新生成不受影响）；
 * - 找不到的：交给回执，放在这一楼末尾；
 * - 只改显示，关掉以后原样还原。卡片里没有按钮、输入框和链接。
 */
import { placeCards, type StoryCard } from '../core/story-cards.ts';
import { avatarColor, h } from './dom.ts';
import { runsOf } from './inline-bubbles.ts';

const CARD = 'stphone-scard';
const HIDE = 'stphone-scard-src';

function num(n: number): string {
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(n);
}

/** 帖子正文：#话题# 和 @人 用强调色 */
function rich(text: string): HTMLElement {
  const el = h('div', { class: 'spr-text' });
  let last = 0;
  for (const m of text.matchAll(/#[^\s#＃]{1,24}#?|@[^\s@，。,.:：!！?？]{1,20}/g)) {
    if (m.index! > last) el.append(text.slice(last, m.index));
    el.append(h('span', { class: 'spr-tag' }, m[0]));
    last = m.index! + m[0].length;
  }
  if (last < text.length) el.append(text.slice(last));
  return el;
}

function head(app: string, title?: string, sub?: string, seed?: string): HTMLElement {
  return h(
    'div',
    { class: 'spr-head' },
    title ? h('span', { class: 'spr-av', style: { background: avatarColor(seed ?? title) } }, Array.from(title)[0] ?? '?') : null,
    title ? h('span', { class: 'spr-name' }, title) : null,
    sub ? h('span', { class: 'spr-handle' }, sub) : null,
    h('span', { class: 'spr-app' }, app),
  );
}

function mmss(secs: number): string {
  const m = Math.floor(secs / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}` : `${m}:${String(secs % 60).padStart(2, '0')}`;
}

/** 一张卡片 */
export function storyCardEl(c: StoryCard): HTMLElement {
  const box = (label: string, ...kids: (HTMLElement | null)[]) => h('div', { class: `stphone-receipt ${CARD} spr-k-${c.kind.replace('.', '-')}`, role: 'figure', 'aria-label': `手机：${label}` }, ...kids);
  switch (c.kind) {
    case 'sq.post':
      return box(
        `${c.name} 的广场帖子`,
        head('广场', c.name, `@${c.handle}`),
        c.replyTo ? h('div', { class: 'spr-sub' }, `回复 ${c.replyTo}`) : null,
        rich(c.text),
        c.trans ? h('div', { class: 'spr-sub spr-trans' }, c.trans) : null,
        c.image ? h('div', { class: 'spr-sub' }, `[图片：${c.image}]`) : null,
        h('div', { class: 'spr-foot' }, h('span', null, `转发 ${num(c.reposts)}`), h('span', null, `赞 ${num(c.likes)}`), h('span', { class: 'spr-story' }, '正文里')),
      );
    case 'sq.trend':
      return box(
        '广场热搜',
        h('div', { class: 'spr-head' }, h('span', { class: 'spr-name' }, '热搜'), h('span', { class: 'spr-app' }, '广场')),
        h(
          'div',
          { class: 'spr-trends' },
          c.items.map(i =>
            h(
              'div',
              { class: 'spr-trend' },
              h('span', { class: `spr-rank${i.rank <= 3 ? ' spr-top' : ''}` }, String(i.rank)),
              h('div', { class: 'spr-trend-main' }, h('div', { class: 'spr-trend-tag' }, `#${i.tag.replace(/^#|#$/g, '')}#`), i.desc ? h('div', { class: 'spr-sub' }, i.desc) : null),
              h('span', { class: 'spr-heat' }, num(i.heat)),
            ),
          ),
        ),
      );
    case 'sq.dm':
      return box(
        `和 ${c.name} 的广场私信`,
        head('广场 · 私信', c.name),
        h('div', { class: 'spr-body' }, c.lines.map(l => h('div', { class: `spr-msg ${l.mine ? 'spr-mine' : 'spr-other'}` }, h('div', { class: 'spr-bubble' }, l.text)))),
      );
    case 'moment.comment':
      return box(
        `${c.owner} 的朋友圈评论`,
        head('朋友圈', c.owner),
        h('div', { class: 'spr-quote' }, c.post),
        h('div', { class: 'spr-comments' }, c.lines.map(l => h('div', null, h('b', null, `${l.name}：`), l.text))),
      );
    case 'call':
      return box(
        `和 ${c.name} 的通话`,
        head('电话', c.name),
        h(
          'div',
          { class: `spr-call${c.result === '已接通' ? '' : ' spr-missed'}` },
          `${c.outgoing ? '去电' : '来电'} · ${c.video ? '视频' : '语音'} · ${c.result}${c.secs ? ` · ${mmss(c.secs)}` : ''}`,
        ),
        c.summary ? h('div', { class: 'spr-sub' }, c.summary) : null,
        c.voicemail ? h('div', { class: 'spr-quote' }, `留言：${c.voicemail}`) : null,
      );
    case 'mail':
      return box(
        `${c.from} 的信`,
        head('信笺', c.from, `→ ${c.to}`),
        c.subject ? h('div', { class: 'spr-mail-subject' }, c.subject) : null,
        c.excerpt ? h('div', { class: 'spr-sub' }, c.excerpt) : null,
      );
    case 'calendar':
      return box('日历', head('日历'), h('div', { class: 'spr-cal' }, h('b', null, `${c.date}${c.time ? ` ${c.time}` : ''}`), h('div', null, c.title), c.place ? h('div', { class: 'spr-sub' }, c.place) : null));
    case 'game':
      return box(`${c.name} 的结果`, head('游园会', c.name), h('div', null, `和 ${c.with}：${c.result}`));
    case 'dating': {
      const what = c.what === 'met' ? '你们见到面了' : c.what === 'cancel' ? '这次的约取消了' : `约好了：${[c.when, c.place].filter(Boolean).join(' · ') || '见面'}`;
      return box(`心动上和「${c.name}」`, head('心动', `「${c.name}」`, undefined, c.name), h('div', { class: 'spr-dating' }, what));
    }
  }
}

/** 先把之前放进正文里的卡片拿掉、原文还原 */
export function restoreStoryCards(textEl: Element): void {
  delete (textEl as HTMLElement).dataset.spCards;
  delete (textEl as HTMLElement).dataset.spCardsLeft;
  for (const el of Array.from(textEl.querySelectorAll(`.${CARD}`))) el.remove();
  for (const s of Array.from(textEl.querySelectorAll(`.${HIDE}`))) s.replaceWith(...Array.from(s.childNodes));
}

/**
 * 把卡片放进正文里原来那一段。返回没找到位置的卡片（放这一楼末尾）。
 * 已经画过同样的内容就不动（别的脚本可能在监听正文的变化，来回改会打架）。
 */
export function paintStoryCards(textEl: Element, cards: StoryCard[], align: string): StoryCard[] {
  const el0 = textEl as HTMLElement;
  const sig = `${align}|${JSON.stringify(cards)}`;
  if (el0.dataset.spCards === sig) {
    const left = JSON.parse(el0.dataset.spCardsLeft ?? '[]') as StoryCard[];
    // 酒馆重画过这一楼（编辑、重新渲染）时卡片没了，要重新放
    if (left.length === cards.length || textEl.querySelector(`.${CARD}`)) return left;
  }
  restoreStoryCards(textEl);
  if (!cards.length) return [];
  // 正文按段切开（聊天气泡里的、我们自己的卡片不算）
  const containers = [textEl, ...Array.from(textEl.querySelectorAll('p, div, li, blockquote'))].filter(el => !el.closest(`.stphone-inline, .${CARD}`));
  const runs = containers.flatMap(el => runsOf(el));
  const places = placeCards(
    runs.map(r => r.text),
    cards,
  );
  const placed = new Set<number>();
  for (const pl of places) {
    const card = storyCardEl(cards[pl.card]!);
    card.dataset.align = align;
    card.classList.add('stphone-scard-inline');
    const block = runs.slice(pl.start, pl.end + 1);
    const first = block.find(r => r.nodes.length)?.nodes[0];
    if (!first?.parentNode) continue;
    if (pl.replace) {
      first.parentNode.insertBefore(card, first);
      for (const r of block) {
        const nodes = [...r.nodes, ...(r.br ? [r.br] : [])];
        if (!nodes.length || !nodes[0]!.parentNode) continue;
        const hide = h('span', { class: HIDE, hidden: true });
        nodes[0]!.parentNode.insertBefore(hide, nodes[0]!);
        hide.append(...nodes);
      }
    } else {
      const lastRun = block.at(-1)!;
      const after = lastRun.br ?? lastRun.nodes.at(-1);
      if (!after?.parentNode) continue;
      after.parentNode.insertBefore(card, after.nextSibling);
    }
    placed.add(pl.card);
  }
  const left = cards.filter((_, i) => !placed.has(i));
  el0.dataset.spCards = sig;
  el0.dataset.spCardsLeft = JSON.stringify(left);
  return left;
}
