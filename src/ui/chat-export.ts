/**
 * 导出聊天记录（任务 3.5）的界面：下载成 .txt；一次导出好几个会话时打包成 .zip。
 * 入口：聊天页右上角 ⋯ →“导出聊天记录”；设置 → 数据与存储 →“导出聊天记录”（可以勾选好几个）。
 */
import { exportableConvs, exportConv, exportFileNames } from '../core/chat-export.ts';
import { writeZip } from '../core/zip.ts';
import { VERSION } from '../version.ts';
import { h } from './dom.ts';
import type { Phone } from './phone.ts';

const enc = new TextEncoder();
/** 开头加 BOM：老版本的 Windows 记事本才认得出是 UTF-8 */
const BOM = '\ufeff';

const p2 = (n: number) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
/**
 * 下载的文件名只用英文和数字：Chromium 一类浏览器遇到中文文件名会存成没有扩展名的“download”（模拟环境里试过）。
 * 会话名写在文件第一行；压缩包里面的文件用中文名（zip 里写明了 UTF-8，不受影响）。
 */
const txtName = () => {
  const d = new Date();
  return `stphone-chat-${today()}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.txt`;
};

function save(data: BlobPart, type: string, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => (a.remove(), URL.revokeObjectURL(a.href)), 4000);
}

/** 导出一个会话（聊天页 ⋯ 菜单） */
export function downloadConvText(phone: Phone, convId: string): void {
  const app = phone.app;
  if (!app.state) return;
  const ex = exportConv(app.state, app.chat(), convId, { now: new Date(), version: VERSION });
  if (!ex) return phone.toast('这个会话没法导出');
  save(BOM + ex.text, 'text/plain;charset=utf-8', txtName());
  phone.toast(`已导出和「${ex.title}」的 ${ex.count} 条消息（在浏览器的下载里）`, 3500);
}

/** 设置里：勾选要导出的会话，一个就是 .txt，好几个打包成 .zip */
export function exportChatsSheet(phone: Phone): void {
  const app = phone.app;
  if (!app.state) return phone.toast('先打开一个聊天');
  const list = exportableConvs(app.state, app.chat());
  if (!list.length) return phone.toast('还没有聊天记录');
  const pick = new Set(list.map(x => x.convId));
  const boxes: HTMLInputElement[] = [];
  const okBtn = h('button', { class: 'sp-btn-primary' }, '导出') as HTMLButtonElement;
  const allBtn = h('button', { class: 'sp-btn-plain' }, '全不选') as HTMLButtonElement;
  const sync = () => {
    okBtn.textContent = pick.size ? `导出 ${pick.size} 个` : '导出';
    okBtn.disabled = !pick.size;
    allBtn.textContent = pick.size === list.length ? '全不选' : '全选';
  };
  const close = () => mask.remove();
  const rows = list.map(c => {
    const box = h('input', { type: 'checkbox', class: 'sp-check', checked: true, onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? pick.add(c.convId) : pick.delete(c.convId), sync()) }) as HTMLInputElement;
    boxes.push(box);
    return h('label', { class: 'sp-check-row' }, box, `${c.title}${c.group ? '（群）' : ''}`, h('small', { class: 'sp-ex-count' }, ` ${c.count} 条`));
  });
  allBtn.onclick = () => {
    const on = pick.size !== list.length;
    pick.clear();
    if (on) list.forEach(c => pick.add(c.convId));
    boxes.forEach(b => (b.checked = on));
    sync();
  };
  okBtn.onclick = () => {
    const s = app.state;
    if (!s) return close();
    const now = new Date();
    const items = list.filter(c => pick.has(c.convId)).map(c => exportConv(s, app.chat(), c.convId, { now, version: VERSION })).filter(x => !!x);
    close();
    if (!items.length) return;
    if (items.length === 1) {
      const ex = items[0]!;
      save(BOM + ex.text, 'text/plain;charset=utf-8', txtName());
    } else {
      const names = exportFileNames(items);
      const zip = writeZip(items.map((ex, i) => ({ name: names[i]!, data: enc.encode(BOM + ex.text) })));
      save(zip as BlobPart, 'application/zip', `stphone-chats-${today()}.zip`);
    }
    phone.toast(`已导出 ${items.length} 个会话、${items.reduce((n, x) => n + x.count, 0)} 条消息（在浏览器的下载里）`, 3500);
  };
  const mask = h(
    'div',
    { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && close() },
    h(
      'div',
      { class: 'sp-sheet sp-bk-sheet sp-ex-sheet', role: 'dialog', 'aria-label': '导出聊天记录' },
      h('div', { class: 'sp-sheet-title' }, '导出聊天记录'),
      h('p', { class: 'sp-hint' }, '每个会话一份能直接读的文字记录（带剧情时间）。选一个下载 .txt，选好几个打包成 .zip。删掉的、撤掉的消息不在里面。'),
      h('div', { class: 'sp-ex-list' }, ...rows),
      h('div', { class: 'sp-sheet-btns' }, allBtn, h('button', { class: 'sp-btn-plain', onclick: close }, '取消'), okBtn),
    ),
  );
  sync();
  phone.activePane.el.append(mask);
}
