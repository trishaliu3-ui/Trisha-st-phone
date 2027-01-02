/**
 * 长按出来的操作菜单。整个小手机统一：长按任何一条东西（消息、信、通话、收藏、聊天……）都是弹这个菜单，
 * 菜单里再选“删除”等操作，删除前再用 ask() 确认一次。
 */
import { h, icon } from './dom.ts';
import type { Pane, Phone } from './phone.ts';

export type MenuItem = { label: string; glyph: Parameters<typeof icon>[0]; danger?: boolean; run: () => void };

/** 在屏幕里弹出的浮动菜单（长按消息）；点别处关闭 */
export function popMenu(phone: Phone, pane: Pane, anchor: HTMLElement, items: { label: string; glyph: Parameters<typeof icon>[0]; danger?: boolean; run: () => void }[], opts: { head?: HTMLElement } = {}): void {
  pane.el.querySelector('.sp-pop')?.remove();
  if (!items.length && !opts.head) return;
  const s = phone.scale();
  const r = anchor.getBoundingClientRect();
  const pr = pane.el.getBoundingClientRect();
  const x = (r.left + r.width / 2 - pr.left) / s;
  const top = (r.top - pr.top) / s;
  const below = top < 110;
  const buttons = items.map(it =>
      h(
        'button',
        {
          role: 'menuitem',
          class: it.danger ? 'sp-danger' : '',
          onclick: (e: Event) => {
            e.stopPropagation();
            pop.remove();
            it.run();
          },
        },
        icon(it.glyph, 18),
        h('span', null, it.label),
      ),
  );
  // 上面多一排（表情回应）时：菜单竖着排两行，按钮那行可以换行
  const pop = opts.head
    ? h('div', { class: `sp-pop sp-pop-head${below ? ' sp-pop-below' : ''}`, role: 'menu' }, opts.head, buttons.length ? h('div', { class: 'sp-pop-row' }, buttons) : null)
    : h('div', { class: `sp-pop${below ? ' sp-pop-below' : ''}`, role: 'menu' }, buttons);
  const width = pane.el.clientWidth;
  const w = Math.min(Math.max(items.length * 54 + 12, opts.head ? 6 * 40 + 12 : 0), width - 16);
  pop.style.left = `${Math.max(8, Math.min(width - w - 8, x - w / 2))}px`;
  pop.style.width = `${w}px`;
  pop.style.top = below ? `${top + r.height / s + 8}px` : `${top - 8}px`;
  pane.el.append(pop);
  const close = (e: Event) => {
    if (pop.contains(e.target as Node)) return;
    pop.remove();
    pane.el.removeEventListener('pointerdown', close, true);
  };
  setTimeout(() => pane.el.addEventListener('pointerdown', close, true));
}

/** 在当前屏上、贴着某个元素弹出操作菜单 */
export function menuAt(phone: Phone, anchor: HTMLElement, items: MenuItem[]): void {
  popMenu(phone, phone.activePane, anchor, items);
}
