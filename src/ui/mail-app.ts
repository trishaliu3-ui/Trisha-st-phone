/** 信件 App：现代的邮件和慢慢寄到的书信 */
import { chatTimeLabel } from '../core/clock.ts';
import { DISTANCE, PAPERS, type Distance, type Mail, type MailStyle } from '../core/mail.ts';
import { displayName } from '../core/views.ts';
import { h, icon } from './dom.ts';
import { WIDE, type Phone, type View, type ViewFactory } from './phone.ts';
import { nav, nn, pav } from './social-views.ts';
import { split } from './split.ts';
import { openShare } from './chat-view.ts';

type Box = 'in' | 'out';

export function mailApp(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let box: Box = 'in';
  const body = h('div', { class: 'sp-app-body sp-ml' });
  const seg = h('div', { class: 'sp-sq-seg sp-cal-seg' });
  const side = wide ? split(phone, pane, () => h('div', { class: 'sp-empty' }, '选一封信')) : null;
  const open = (f: ViewFactory) => (side ? side.open(f, { replace: true }) : void pane.push(f));
  const master = h('div', { class: 'sp-master' }, nav(phone, '信件', h('button', { class: 'sp-nav-btn', 'aria-label': '写信', title: '写信', onclick: () => open(composeView({})) }, icon('edit'))), seg, body);
  const el = h('div', { class: `sp-app-screen${wide ? ' sp-two-col' : ''}` }, master, side?.el ?? null);
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const { mails, now } = app.mails();
    const read = new Set(s.mailRead ?? []);
    const inbox = mails.filter(m => m.to === 'user' && m.delivered);
    const unread = inbox.filter(m => !read.has(m.id)).length;
    seg.replaceChildren(
      h('button', { class: box === 'in' ? 'sp-on' : '', onclick: () => ((box = 'in'), render()) }, `收件箱${unread ? ` · ${unread}` : ''}`),
      h('button', { class: box === 'out' ? 'sp-on' : '', onclick: () => ((box = 'out'), render()) }, '已寄出'),
    );
    const list = box === 'in' ? inbox : mails.filter(m => m.from === 'user');
    body.replaceChildren(
      list.length
        ? h(
            'ul',
            { class: 'sp-ml-list' },
            list.map(m => {
              const other = box === 'in' ? m.from : m.to;
              return h(
                'li',
                null,
                h(
                  'button',
                  { class: `sp-ml-item${box === 'in' && !read.has(m.id) ? ' sp-ml-new' : ''}`, onclick: () => open(readView(m.id)) },
                  pav(s, other, 40),
                  h(
                    'div',
                    { class: 'sp-ml-main' },
                    h('div', { class: 'sp-ml-top' }, h('b', null, displayName(s, other)), h('time', null, box === 'out' && !m.delivered ? `在路上 · 约 ${Math.max(1, Math.ceil((m.arrive - now) / 60))} 小时` : chatTimeLabel(m.delivered ? m.arrive : m.at, now))),
                    h('div', { class: 'sp-ml-subject' }, icon(m.style === 'email' ? 'mail' : 'note', 13), m.subject || (m.style === 'email' ? '（无主题）' : '一封信')),
                    h('div', { class: 'sp-ml-preview' }, m.body.replace(/\s+/g, ' ').slice(0, 60)),
                  ),
                ),
              );
            }),
          )
        : h('div', { class: 'sp-empty' }, box === 'in' ? '还没有收到信。人物有长话要说时会写给你；你寄出的信送到后，对方也可能回信。' : '还没寄过信。点右上角写一封：邮件几乎马上送到，书信要按距离走上几天（剧情时间）。'),
    );
  };
  render();
  return {
    el,
    update: () => {
      render();
      side?.update();
    },
    destroy: () => side?.destroy(),
    ...(side ? { showDetail: (f: ViewFactory) => side.open(f) } : {}),
  };
}

function readView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-ml-read' });
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '信'), body);
    const render = () => {
      const s = app.state;
      if (!s) return;
      const { mails, now } = app.mails();
      const m: Mail | undefined = mails.find(x => x.id === id);
      if (!m) return body.replaceChildren(h('div', { class: 'sp-empty' }, '这封信已失效（剧情回退了）'));
      if (m.to === 'user' && m.delivered) app.markMailRead(m.id);
      const fromName = m.from === 'user' ? '我' : displayName(s, m.from);
      const toName = m.to === 'user' ? '我' : displayName(s, m.to);
      const other = m.from === 'user' ? m.to : m.from;
      const thread = mails.filter(x => x.replyTo === m.eventId || m.replyTo === x.eventId);
      body.replaceChildren(
        ...nn(
          m.style === 'email'
            ? h(
                'div',
                { class: 'sp-ml-email' },
                h('h2', null, m.subject || '（无主题）'),
                h('div', { class: 'sp-ml-head' }, pav(s, m.from, 36), h('div', null, h('b', null, fromName), h('div', { class: 'sp-row-sub' }, `发给 ${toName} · ${chatTimeLabel(m.at, now)}`))),
                h('div', { class: 'sp-ml-text' }, m.body),
              )
            : h(
                'div',
                { class: 'sp-ml-paper', dataset: { paper: m.paper } },
                m.subject ? h('div', { class: 'sp-ml-ptitle' }, m.subject) : null,
                h('div', { class: 'sp-ml-text' }, m.body),
                h('div', { class: 'sp-ml-sign' }, fromName, h('small', null, chatTimeLabel(m.at, now))),
              ),
          m.from === 'user' && !m.delivered ? h('p', { class: 'sp-hint' }, `还在路上，约 ${Math.max(1, Math.ceil((m.arrive - now) / 60))} 小时后（剧情时间）送到。送到之前 TA 不知道信里写了什么。`) : null,
          thread.length ? h('div', { class: 'sp-section-title' }, '往来') : null,
          ...thread.map(x => h('button', { class: 'sp-ml-thread', onclick: () => phone.openDetail(phone.activePane, readView(x.id)) }, `${x.from === 'user' ? '我' : displayName(s, x.from)}：${x.subject || x.body.slice(0, 20)}`)),
          h(
            'div',
            { class: 'sp-api-row' },
            m.from !== 'user' ? h('button', { class: 'sp-btn-primary', onclick: () => phone.openDetail(phone.activePane, composeView({ to: other, style: m.style, replyTo: m.eventId, subject: m.subject ? `回复：${m.subject.replace(/^回复：/, '')}` : '' })) }, m.style === 'email' ? '回复' : '回信') : null,
            h('button', { class: 'sp-btn-plain', onclick: () => openShare(phone, { source: 'mail', title: m.subject || '一封信', desc: m.body.slice(0, 600), author: fromName }) }, '分享'),
            h('button', { class: 'sp-btn-plain', onclick: () => void app.addFav({ kind: 'note', title: m.subject || `${fromName}的信`, desc: m.body.slice(0, 1500), from: fromName, ref: m.id }).then(r => phone.toast(r.ok ? '已收藏' : r.reason)) }, '收藏'),
          ),
        ),
      );
    };
    render();
    return { el, update: render };
  };
}

function composeView(pre: { to?: string; style?: MailStyle; replyTo?: string; subject?: string }): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const back = phone.backFn(phone.creating);
    const s = app.state!;
    let to = pre.to ?? '';
    let style: MailStyle = pre.style ?? 'email';
    let distance: Distance = 'near';
    let paper = 'plain';
    const contacts = Object.values(s.people).filter(p => s.contacts[p.id] && !p.status);
    const subject = h('input', { class: 'sp-field', placeholder: '主题（可选）', value: pre.subject ?? '' }) as HTMLInputElement;
    const text = h('textarea', { class: 'sp-field sp-ml-compose', rows: 10, placeholder: '写点什么……' }) as HTMLTextAreaElement;
    const opts = h('div', { class: 'sp-ml-opts' });
    const draw = () =>
      opts.replaceChildren(
        h('div', { class: 'sp-label' }, '寄给'),
        h('div', { class: 'sp-shop-tos' }, contacts.length ? contacts.map(p => h('button', { class: `sp-chip sp-shop-to-chip${to === p.id ? ' sp-on' : ''}`, onclick: () => ((to = p.id), draw()) }, pav(s, p.id, 18), s.contacts[p.id]?.remark || p.name)) : h('span', { class: 'sp-hint' }, '还没有联系人')),
        h('div', { class: 'sp-label' }, '方式'),
        h(
          'div',
          { class: 'sp-shop-tos' },
          h('button', { class: `sp-chip${style === 'email' ? ' sp-on' : ''}`, onclick: () => ((style = 'email'), draw()) }, icon('mail', 13), ' 邮件（马上送到）'),
          h('button', { class: `sp-chip${style === 'letter' ? ' sp-on' : ''}`, onclick: () => ((style = 'letter'), draw()) }, icon('note', 13), ' 书信（要走几天）'),
        ),
        ...(style === 'letter'
          ? [
              h('div', { class: 'sp-label' }, '路程（按剧情时间送达）'),
              h('div', { class: 'sp-shop-tos' }, (Object.keys(DISTANCE) as Distance[]).map(d => h('button', { class: `sp-chip${distance === d ? ' sp-on' : ''}`, onclick: () => ((distance = d), draw()) }, `${DISTANCE[d].label} · ${Math.round(DISTANCE[d].minutes / 1440)} 天`))),
              h('div', { class: 'sp-label' }, '信纸'),
              h('div', { class: 'sp-ml-papers' }, PAPERS.map(p => h('button', { class: `sp-ml-paperpick${paper === p.id ? ' sp-on' : ''}`, dataset: { paper: p.id }, onclick: () => ((paper = p.id), draw(), (text.dataset.paper = p.id)) }, p.label))),
            ]
          : []),
      );
    draw();
    const send = async () => {
      if (!to) return phone.toast('选一个收信人');
      const r = await app.sendMail({ to, style, subject: subject.value, body: text.value, distance, paper, ...(pre.replyTo ? { replyTo: pre.replyTo } : {}) });
      if (!r.ok) return phone.toast(r.reason);
      phone.toast(style === 'email' ? '邮件已发送' : `信寄出去了，约 ${Math.round(DISTANCE[distance].minutes / 1440)} 天后送到`);
      back();
    };
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, pre.replyTo ? '回信' : '写信', h('button', { class: 'sp-nav-text', onclick: () => void send() }, '寄出')), h('div', { class: 'sp-app-body sp-form sp-ml-write' }, opts, subject, text, h('p', { class: 'sp-hint' }, '信送到之前，对方不知道内容；送到后对方会按自己的作息和性格决定什么时候看、要不要回。')));
    return { el };
  };
}
