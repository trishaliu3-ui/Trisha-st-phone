/**
 * 展开（内屏）时的左右两栏：左边是 App 的主列表，右边打开详情。
 * 右栏有自己的返回栈：在详情里再点开别的页面，会叠在右栏里，返回回到上一页；右栏为空时显示占位内容。
 */
import { h } from './dom.ts';
import type { Pane, Phone, View, ViewFactory } from './phone.ts';

export interface Split {
  el: HTMLElement;
  open(factory: ViewFactory, opts?: { replace?: boolean }): void;
  top(): View | undefined;
  update(): void;
  destroy(): void;
  /** 重新画占位内容（右栏为空时） */
  refresh(): void;
  /** 关掉右栏里的所有页面，回到占位内容 */
  clear(): void;
}

export function split(phone: Phone, pane: Pane, placeholder: () => HTMLElement, onChange: () => void = () => {}): Split {
  const stack: View[] = [];
  const el = h('div', { class: 'sp-detail' });
  const show = () => el.replaceChildren(stack.at(-1)?.el ?? placeholder());
  const open = (factory: ViewFactory, opts: { replace?: boolean } = {}) => {
    if (opts.replace) {
      for (const v of stack) v.destroy?.();
      stack.length = 0;
    }
    const prev = { creating: phone.creating, embedding: phone.embedding, close: phone.embedClose, back: phone.embedBack };
    phone.creating = pane;
    phone.embedding = true;
    phone.embedBack = stack.length > 0;
    phone.embedClose = () => {
      stack.pop()?.destroy?.();
      show();
      stack.at(-1)?.update?.();
      onChange();
    };
    try {
      const v = factory(phone);
      v.factory ??= factory;
      stack.push(v);
    } finally {
      phone.creating = prev.creating;
      phone.embedding = prev.embedding;
      phone.embedClose = prev.close;
      phone.embedBack = prev.back;
    }
    show();
    onChange();
  };
  show();
  return {
    el,
    open,
    top: () => stack.at(-1),
    update: () => (stack.length ? stack.at(-1)!.update?.() : show()),
    destroy: () => {
      for (const v of stack) v.destroy?.();
      stack.length = 0;
    },
    refresh: () => !stack.length && show(),
    clear: () => {
      for (const v of stack) v.destroy?.();
      stack.length = 0;
      show();
    },
  };
}
