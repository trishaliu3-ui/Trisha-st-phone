/**
 * 多选（任务 3.4）：所有 App 的列表共用。
 * 长按一条 → 菜单里“多选”或“从这条往上全选”；多选时点一行就是勾 / 取消勾，
 * 长按一行就是从它往上全选；底下一条栏：取消 · 已选 N 条 · 全选 · （别的按钮）· 删除。
 * 删除走 deleteManyChooser（三种删法）。
 */
import { keepVisible, selectUpTo, toggleAll } from '../core/multi-select.ts';
import { deleteManyChooser, type DeleteSpec } from './delete-menu.ts';
import { h } from './dom.ts';
import type { MenuItem } from './menu.ts';
import type { Phone } from './phone.ts';

export interface SelectorOpts {
  phone: Phone;
  /** 屏幕上从上到下、能选的那些 ID */
  order: () => string[];
  /** 这条怎么删；null 表示这条不能删 */
  specOf: (id: string) => DeleteSpec | null;
  /** 多选时加上 sp-selecting 的那一层 */
  root: HTMLElement;
  /** 选中的变了：重画列表 */
  onChange: () => void;
  /** 多选时藏起来的东西（输入框等） */
  hide?: () => HTMLElement[];
  /** 栏上“删除”前面的按钮（例如合并转发） */
  extra?: (sel: ReadonlySet<string>) => HTMLElement[];
  /** 底栏浮在列表上（列表类 App）；聊天里是放在输入框的位置 */
  float?: boolean;
}

export interface Selector {
  readonly on: boolean;
  readonly selected: ReadonlySet<string>;
  has(id: string): boolean;
  start(id?: string): void;
  upTo(id: string): void;
  toggle(id: string): void;
  exit(): void;
  bar: HTMLElement;
  /** 画列表时给一行加上勾选框，多选时点这一行就是勾选 */
  mark<T extends HTMLElement>(row: T, id: string): T;
  /** 长按：多选时从这条往上全选，平时弹 fallback 菜单 */
  press(id: string, fallback: () => void): void;
  /** 长按菜单里加的两项 */
  menuItems(id: string): MenuItem[];
}

export function createSelector(o: SelectorOpts): Selector {
  let sel: Set<string> | null = null;
  const bar = h('div', { class: `sp-selectbar sp-hidden${o.float ? ' sp-selectbar-float' : ''}`, role: 'toolbar', 'aria-label': '多选' });
  const render = () => {
    bar.classList.toggle('sp-hidden', !sel);
    o.root.classList.toggle('sp-selecting', !!sel);
    for (const x of o.hide?.() ?? []) x.classList.toggle('sp-hidden', !!sel);
    if (!sel) return bar.replaceChildren();
    const order = o.order();
    const all = order.length > 0 && order.every(id => sel!.has(id));
    bar.replaceChildren(
      h('button', { class: 'sp-btn-plain', onclick: () => api.exit() }, '取消'),
      h('span', { class: 'sp-selectbar-n', title: '长按一条：从它往上全选' }, `已选 ${sel.size} 条`),
      h('button', { class: 'sp-btn-plain sp-sel-all', onclick: () => set(toggleAll(order, sel!)) }, all ? '全不选' : '全选'),
      ...(o.extra?.(sel) ?? []),
      h('button', { class: 'sp-mini-btn sp-danger sp-sel-del', disabled: !sel.size, onclick: () => void del() }, '删除'),
    );
  };
  const set = (next: Set<string>) => {
    sel = next;
    render();
    o.onChange();
  };
  const del = async () => {
    if (!sel?.size) return;
    const ids = o.order().filter(id => sel!.has(id));
    const specs = ids.map(o.specOf).filter((x): x is DeleteSpec => !!x);
    if (!specs.length) return o.phone.toast('选中的这些不能删除');
    const n = await deleteManyChooser(o.phone, specs.map(s => ({ ...s, after: undefined })));
    if (n) api.exit();
  };
  const api: Selector = {
    get on() {
      return !!sel;
    },
    get selected() {
      return sel ?? new Set<string>();
    },
    has: id => !!sel?.has(id),
    start: id => set(new Set(id ? [id] : [])),
    upTo: id => {
      const next = selectUpTo(o.order(), id, sel ?? new Set());
      set(next);
    },
    toggle: id => {
      if (!sel) return;
      const next = new Set(sel);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      set(next);
    },
    exit: () => {
      if (!sel) return;
      sel = null;
      render();
      o.onChange();
    },
    bar,
    mark: (row, id) => {
      if (!sel) return row;
      row.classList.add('sp-sel-row');
      row.classList.toggle('sp-sel-on', sel.has(id));
      row.setAttribute('aria-selected', String(sel.has(id)));
      const box = h('span', { class: `sp-sel-box${sel.has(id) ? ' sp-on' : ''}`, 'aria-hidden': 'true' });
      row.prepend(box);
      row.addEventListener(
        'click',
        e => {
          if (!sel) return;
          e.stopPropagation();
          e.preventDefault();
          api.toggle(id);
        },
        true,
      );
      return row;
    },
    press: (id, fallback) => (sel ? api.upTo(id) : fallback()),
    menuItems: id => [
      { label: '多选', glyph: 'check', run: () => api.start(id) },
      { label: '从这条往上全选', glyph: 'check', run: () => api.upTo(id) },
    ],
  };
  // 列表刷新后，已经不在的不再算选中（不触发重画）
  const origOnChange = o.onChange;
  o.onChange = () => {
    if (sel) sel = keepVisible(o.order(), sel);
    origOnChange();
    if (sel) render();
  };
  return api;
}
