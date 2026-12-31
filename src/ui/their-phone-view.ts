/**
 * 6.3 翻 TA 的手机的界面（设计见 docs/翻TA的手机设计.md）。
 * 入口在人物资料页（theirPhoneBlock）；页面上半是程序直接拿的（TA 的朋友圈、广场账号），
 * 下半是模型写的（相册、备忘录、搜索、浏览、购物车、屏幕使用时间）。设置关着时什么都不显示。
 */
import { latestSnoop, ownStuff, phoneDay, phoneOf, theirPhoneAllowed, type SnoopMode, type TheirPhone } from '../core/their-phone.ts';
import { displayName } from '../core/views.ts';
import type { Archive } from '../core/types.ts';
import { appWorld } from './apps.ts';
import { choose } from './confirm.ts';
import { h, icon } from './dom.ts';
import type { Phone, View } from './phone.ts';

/** 问一句：偷偷翻，还是 TA 给你看的；取消返回 null */
async function pickMode(name: string): Promise<SnoopMode | null> {
  return choose<SnoopMode>(
    `翻 ${name} 的手机`,
    [
      { label: '偷偷翻', sub: 'TA 不知道；只有正文里写了被发现，TA 才会知道', value: 'secret' },
      { label: 'TA 给我看的', sub: 'TA 知道你在看', value: 'shown' },
    ],
    '这算剧情里的一件事：翻到的内容会记下来，之后 TA 的资料里会写“你翻过 TA 的手机”。每翻一次请求一次模型。',
  );
}

/** 资料页里的一块：入口。设置关着、古代世界、不是联系人时是 null */
export function theirPhoneBlock(phone: Phone, personId: string): HTMLElement | null {
  const s = phone.app.state;
  if (!s || !theirPhoneAllowed(s as Archive, personId, phone.settings.theirPhone === true, appWorld())) return null;
  const name = displayName(s, personId);
  return h(
    'div',
    { class: 'sp-cells sp-grouped sp-mt' },
    h(
      'button',
      { class: 'sp-cell sp-cell-row sp-tp-entry', onclick: () => phone.creating.push(theirPhoneView(personId)) },
      icon('phone', 18),
      h('span', { class: 'sp-cell-text' }, `翻 ${name} 的手机`),
      h('span', { class: 'sp-chev' }, icon('chevron', 15)),
    ),
  );
}

function section(title: string, items: (HTMLElement | string)[], empty = '（空的）'): HTMLElement {
  return h(
    'div',
    { class: 'sp-tp-sec' },
    h('div', { class: 'sp-section-title sp-pad' }, title),
    items.length ? h('ul', { class: 'sp-list sp-rounded' }, items.map(x => h('li', null, h('div', { class: 'sp-row sp-row-compact' }, typeof x === 'string' ? h('div', { class: 'sp-row-main' }, x) : x)))) : h('p', { class: 'sp-hint sp-pad' }, empty),
  );
}

function fmtMinutes(m: number): string {
  return m >= 60 ? `${Math.floor(m / 60)} 小时${m % 60 ? ` ${m % 60} 分钟` : ''}` : `${m} 分钟`;
}

function generated(p: TheirPhone): HTMLElement[] {
  const max = Math.max(1, ...p.screen.map(x => x.minutes));
  return [
    section('相册', p.photos.map(x => h('div', { class: 'sp-row-main sp-tp-photo' }, icon('photo', 16), ` ${x}`))),
    section('备忘录', p.notes.map(n => h('div', { class: 'sp-row-main' }, h('b', null, n.title), n.text && n.text !== n.title ? h('div', { class: 'sp-hint sp-tp-note' }, n.text) : null))),
    section('搜索记录', p.searches.map(x => h('div', { class: 'sp-row-main' }, icon('search', 14), ` ${x}`))),
    section('浏览记录', p.browse),
    section('购物车', p.cart),
    section(
      '屏幕使用时间（今天）',
      p.screen.map(x => h('div', { class: 'sp-row-main sp-tp-screen' }, h('div', { class: 'sp-tp-screen-top' }, h('span', null, x.app), h('span', { class: 'sp-cell-val' }, fmtMinutes(x.minutes))), h('div', { class: 'sp-tp-bar' }, h('i', { style: `width:${Math.round((x.minutes / max) * 100)}%` })))),
    ),
  ];
}

export function theirPhoneView(personId: string) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-tp' });
    const title = h('div', { class: 'sp-nav-title' }, 'TA 的手机');
    const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav sp-nav-plain' }, phone.backButton(pane), title, h('div', { class: 'sp-nav-right' })), body);
    let busy = false;
    const snoop = async () => {
      const s = app.state;
      if (!s || busy) return;
      const mode = await pickMode(displayName(s, personId));
      if (!mode) return;
      busy = true;
      render();
      const r = await app.snoopPhone(personId, mode);
      busy = false;
      if (r && r.status === 'done' && !r.results.some(x => x.outcome === 'committed')) phone.toast('没翻到东西，换个时候再试试');
      render();
    };
    const render = () => {
      const s = app.state;
      if (!s || !s.people[personId]) return body.replaceChildren(h('div', { class: 'sp-empty' }, '人物不存在'));
      const chat = app.chat();
      const name = displayName(s, personId);
      title.textContent = `${name}的手机`;
      const own = ownStuff(s as Archive, chat, personId);
      const snap = latestSnoop(s as Archive, chat, personId);
      const stale = snap && snap.payload.day !== phoneDay(s as Archive, chat);
      const lock = h(
        'div',
        { class: 'sp-tp-lock' },
        h('div', { class: 'sp-tp-lock-name' }, name),
        h('div', { class: 'sp-hint' }, snap ? `${snap.payload.mode === 'shown' ? 'TA 给你看的' : '偷偷翻的'} · ${String(snap.payload.day ?? '')}${stale ? '（不是今天的了）' : ''}` : '还没翻过'),
        h('button', { class: 'sp-btn-primary sp-tp-go', disabled: busy, onclick: () => void snoop() }, busy ? '正在翻…' : snap ? '再翻一次' : '翻一翻'),
      );
      const mine = [
        section(
          'TA 发的朋友圈',
          own.moments.map(m => h('div', { class: 'sp-row-main' }, m.visibility === 'private' ? h('span', { class: 'sp-tp-tag' }, '仅自己可见 ') : null, m.text || (m.image ? `[图片] ${m.image}` : ''))),
          '没发过',
        ),
        ...(own.square.length ? [section('登着的广场账号', own.square.map(x => h('div', { class: 'sp-row-main' }, h('b', null, `${x.account.name} @${x.account.handle}`), x.posts.length ? h('div', { class: 'sp-hint' }, x.posts.map(p => p.text).slice(0, 3).join(' ／ ')) : null)))] : []),
        h('p', { class: 'sp-hint sp-pad' }, `和你的聊天：${own.dmCount} 条（就是你们的私聊）`),
      ];
      body.replaceChildren(lock, ...(snap ? generated(phoneOf(snap)) : []), ...mine, h('p', { class: 'sp-hint sp-pad sp-mt' }, 'TA 的手机里只有 TA 做过、知道的事；你和别人的聊天不会出现在这里。翻到的内容跟着剧情走，换一个回复、回退剧情就没了。'));
    };
    render();
    return { el, personId };
  };
}
