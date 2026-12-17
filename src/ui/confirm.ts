/**
 * 小手机自己的确认框（代替浏览器的 confirm）：样式统一，手机上不会被浏览器拦，也不会把整个酒馆页面卡住。
 * 用法：if (!(await ask('删除这条？'))) return;
 * 带“删除 / 清空 / 作废 / 退出 / 取消配对”的问题，确认按钮显示成红色。
 */
import { h } from './dom.ts';

let host: { overlay(el: HTMLElement): void } | null = null;

export function setConfirmHost(phone: { overlay(el: HTMLElement): void }): void {
  host = phone;
}

const DANGER = /删除|删掉|清空|作废|没发生|抹掉|退出|取消配对|不玩|清掉|替换|恢复默认|退还|取消收藏/;

export function ask(text: string, opts: { ok?: string; cancel?: string; danger?: boolean } = {}): Promise<boolean> {
  if (!host) return Promise.resolve(window.confirm(text));
  return new Promise(resolve => {
    const [title, ...rest] = text.split('\n');
    const danger = opts.danger ?? DANGER.test(title ?? '');
    const done = (v: boolean) => {
      el.classList.remove('sp-show');
      setTimeout(() => el.remove(), 160);
      document.removeEventListener('keydown', key, true);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (e.stopPropagation(), done(false));
      else if (e.key === 'Enter') (e.stopPropagation(), e.preventDefault(), done(true));
    };
    const okLabel = opts.ok ?? (danger ? (/(删除|删掉)/.test(title ?? '') ? '删除' : /清空|清掉/.test(title ?? '') ? '清空' : '确定') : '好');
    const el = h(
      'div',
      { class: 'sp-ask', role: 'alertdialog', onclick: (e: Event) => e.target === el && done(false) },
      h(
        'div',
        { class: 'sp-ask-box' },
        h('b', null, title ?? ''),
        rest.length ? h('p', null, rest.join('\n').trim()) : null,
        h('div', { class: 'sp-ask-btns' }, h('button', { class: 'sp-ask-no', onclick: () => done(false) }, opts.cancel ?? '取消'), h('button', { class: `sp-ask-ok${danger ? ' sp-danger' : ''}`, onclick: () => done(true) }, okLabel)),
      ),
    );
    host!.overlay(el);
    document.addEventListener('keydown', key, true);
    requestAnimationFrame(() => el.classList.add('sp-show'));
  });
}

/**
 * 几个选项里选一个（每个选项下面有一行小字说明）；点空白处或“取消”返回 null。
 * 用在“删除”上：只从我手机里删 / 删帖或撤回 / 当没发生过。
 */
export function choose<T>(title: string, options: { label: string; sub?: string; danger?: boolean; value: T }[], note?: string): Promise<T | null> {
  if (!host) return Promise.resolve(options.length && window.confirm(`${title}\n${options[0]!.label}`) ? options[0]!.value : null);
  return new Promise(resolve => {
    const done = (v: T | null) => {
      el.classList.remove('sp-show');
      setTimeout(() => el.remove(), 160);
      document.removeEventListener('keydown', key, true);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (e.stopPropagation(), done(null));
    };
    const el = h(
      'div',
      { class: 'sp-ask sp-choose', role: 'dialog', 'aria-label': title, onclick: (e: Event) => e.target === el && done(null) },
      h(
        'div',
        { class: 'sp-ask-box' },
        h('b', null, title),
        note ? h('p', null, note) : null,
        h(
          'div',
          { class: 'sp-choose-list' },
          options.map(o => h('button', { class: `sp-choose-opt${o.danger ? ' sp-danger' : ''}`, onclick: () => done(o.value) }, h('span', null, o.label), o.sub ? h('small', null, o.sub) : null)),
        ),
        h('div', { class: 'sp-ask-btns' }, h('button', { class: 'sp-ask-no', onclick: () => done(null) }, '取消')),
      ),
    );
    host!.overlay(el);
    document.addEventListener('keydown', key, true);
    requestAnimationFrame(() => el.classList.add('sp-show'));
  });
}

/**
 * 填一行字（0.50：给 App 改名用）。点“好”返回填的字（去掉首尾空白），取消返回 null。
 * 输入框用 sp-field，跟着手机的配色。
 */
export function askText(title: string, opts: { value?: string; placeholder?: string; max?: number; note?: string } = {}): Promise<string | null> {
  if (!host) return Promise.resolve(window.prompt(title, opts.value ?? ''));
  return new Promise(resolve => {
    const input = h('input', { class: 'sp-field sp-ask-input', value: opts.value ?? '', placeholder: opts.placeholder ?? '', maxlength: opts.max ?? 40 }) as HTMLInputElement;
    const done = (v: string | null) => {
      el.classList.remove('sp-show');
      setTimeout(() => el.remove(), 160);
      document.removeEventListener('keydown', key, true);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (e.stopPropagation(), done(null));
      else if (e.key === 'Enter' && !e.isComposing) (e.stopPropagation(), e.preventDefault(), done(input.value.trim()));
    };
    const el = h(
      'div',
      { class: 'sp-ask', role: 'dialog', 'aria-label': title, onclick: (e: Event) => e.target === el && done(null) },
      h(
        'div',
        { class: 'sp-ask-box' },
        h('b', null, title),
        opts.note ? h('p', null, opts.note) : null,
        input,
        h('div', { class: 'sp-ask-btns' }, h('button', { class: 'sp-ask-no', onclick: () => done(null) }, '取消'), h('button', { class: 'sp-ask-ok', onclick: () => done(input.value.trim()) }, '好')),
      ),
    );
    host!.overlay(el);
    document.addEventListener('keydown', key, true);
    requestAnimationFrame(() => (el.classList.add('sp-show'), input.focus(), input.select()));
  });
}
