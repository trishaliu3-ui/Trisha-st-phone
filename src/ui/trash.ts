/**
 * 回收站：删除的消息、信、评论、动态和图片先留 7 天，可以恢复或者彻底删除。
 * 消息类跟着这个聊天走；图片是这台设备上所有聊天共用的。
 */
import { ask } from './confirm.ts';
import { h } from './dom.ts';
import { deleteImage, imageUrl, listTrashedImages, restoreImage } from './assets.ts';
import type { Phone, View } from './phone.ts';
import { nav } from './social-views.ts';

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 60 ? `${Math.max(1, m)} 分钟前` : m < 1440 ? `${Math.round(m / 60)} 小时前` : `${Math.round(m / 1440)} 天前`;
};
const left = (t: number) => `还剩 ${Math.max(1, 7 - Math.floor((Date.now() - t) / 86400000))} 天`;

export function trashView(phone: Phone): View {
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-settings sp-trash' });
  const draw = async () => {
    const s = app.state;
    const now = Date.now();
    const items = (s?.trash ?? []).filter(x => now - x.at < 7 * 86400000).sort((a, b) => b.at - a.at);
    const imgs = await listTrashedImages();
    const u = app.undoAvailable();
    body.replaceChildren(
      h('p', { class: 'sp-set-note' }, '删除的东西在这里留 7 天，之后自动清掉。别的删除（联系人、聊天、备忘录、日程……）刚删完半小时内可以撤销一次。'),
      ...(u
        ? [h(
            'div',
            { class: 'sp-set-section sp-trash-undo' },
            h('div', { class: 'sp-set-title' }, '刚才的删除'),
            h(
              'div',
              { class: 'sp-set-row' },
              h('span', { class: 'sp-set-label' }, u.label, h('small', null, ago(u.at))),
              h('button', { class: 'sp-mini-btn', onclick: () => void app.undoLast().then(r => (phone.toast(r.ok ? `已撤销：${u.label}` : r.reason), void draw())) }, '撤销'),
            ),
          )]
        : []),
      h(
        'div',
        { class: 'sp-set-section' },
        h('div', { class: 'sp-set-title' }, `这个聊天里删除的（${items.length}）`),
        ...(items.length
          ? items.map(x =>
              h(
                'div',
                { class: 'sp-set-row' },
                h('span', { class: 'sp-set-label' }, `${x.kind}：${x.label || '（没有文字）'}`, h('small', null, `${ago(x.at)} · ${left(x.at)}`)),
                h('button', { class: 'sp-mini-btn', onclick: () => void app.restoreDeleted(x.id).then(r => (phone.toast(r.ok ? '恢复了' : r.reason), void draw())) }, '恢复'),
              ),
            )
          : [h('p', { class: 'sp-set-note' }, '没有。')]),
        items.length ? h('button', { class: 'sp-cell sp-danger', onclick: async () => { if (!(await ask('清空这个聊天的回收站？\n清空后就不能恢复了。'))) return; await app.forgetDeleted(items.map(x => x.id)); void draw(); } }, '清空') : null,
      ),
      h(
        'div',
        { class: 'sp-set-section' },
        h('div', { class: 'sp-set-title' }, `删除的图片（${imgs.length}）`),
        ...(imgs.length
          ? imgs.map(a => {
              const th = h('span', { class: 'sp-trash-img' });
              void imageUrl(a.id).then(u => u && (th.style.backgroundImage = `url("${u}")`));
              return h(
                'div',
                { class: 'sp-set-row' },
                th,
                h('span', { class: 'sp-set-label' }, a.name || '图片', h('small', null, `${ago(a.trashed)} · ${left(a.trashed)}`)),
                h('button', { class: 'sp-mini-btn', onclick: async () => { await restoreImage(a.id); phone.toast('恢复到素材库了（原来用它的地方要重新选一下）'); void draw(); } }, '恢复'),
              );
            })
          : [h('p', { class: 'sp-set-note' }, '没有。')]),
        imgs.length ? h('button', { class: 'sp-cell sp-danger', onclick: async () => { if (!(await ask('彻底删除这些图片？\n删除后就不能恢复了。'))) return; for (const a of imgs) await deleteImage(a.id); void draw(); } }, '清空') : null,
      ),
    );
  };
  void draw();
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, '回收站'), body);
  return { el, update: () => void draw() };
}
