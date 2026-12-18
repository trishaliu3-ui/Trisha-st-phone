import { menuAt } from './menu.ts';
import { ask } from './confirm.ts';
import { deleteChooser } from './delete-menu.ts';
import { createSelector } from './multi-select.ts';
import { appTitle } from './apps.ts';
/** 信件 App：现代的邮件（联系人、学校、公司、平台、国外的人）和慢慢寄到的书信 */
import { chatTimeLabel } from '../core/clock.ts';
import { DISTANCE, MAIL_CATS, mailPartyName, PAPERS, type Distance, type Mail, type MailCat, type MailParty, type MailStyle } from '../core/mail.ts';
import type { Archive } from '../core/types.ts';
import { displayName } from '../core/views.ts';
import { avatar, h, icon, longPress } from './dom.ts';
import { WIDE, type Phone, type View, type ViewFactory } from './phone.ts';
import { nav, nn, pav } from './social-views.ts';
import { split } from './split.ts';
import { openShare } from './chat-view.ts';

type Box = 'in' | 'out';
type Filter = 'all' | 'people' | MailCat;

/** 通信方的头像：联系人用自己的头像，外部的人和机构用名字首字 */
function partyAv(s: Readonly<Archive>, m: Mail, side: 'from' | 'to', size: number): HTMLElement {
  const id = side === 'from' ? m.from : m.to;
  if (id === 'ext') {
    const a = avatar(m.ext?.name ?? '?', size);
    a.classList.add('sp-ml-extav');
    a.dataset.cat = m.cat;
    return a;
  }
  return pav(s, id, size);
}

const who = (s: Readonly<Archive>) => (id: string) => displayName(s, id);

export function mailApp(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let box: Box = 'in';
  let filter: Filter = 'all';
  const body = h('div', { class: 'sp-app-body sp-ml' });
  const seg = h('div', { class: 'sp-sq-seg sp-cal-seg' });
  const chips = h('div', { class: 'sp-ml-chips' });
  const side = wide ? split(phone, pane, () => h('div', { class: 'sp-empty' }, '选一封信')) : null;
  const open = (f: ViewFactory) => (side ? side.open(f, { replace: true }) : void pane.push(f));
  const fetchBtn = h('button', { class: 'sp-nav-btn', 'aria-label': '收取邮件', title: '收取邮件（学校、公司、平台等外部来信）', onclick: () => void app.fetchMail().then(render) }, icon('refresh'));
  const master = h(
    'div',
    { class: 'sp-master' },
    nav(phone, appTitle('mail'), fetchBtn, h('button', { class: 'sp-nav-btn', 'aria-label': '我的邮箱', title: '我的邮箱地址和签名', onclick: () => open(mailMeView) }, icon('me')), h('button', { class: 'sp-nav-btn', 'aria-label': '写信', title: '写信', onclick: () => open(composeView({})) }, icon('edit'))),
    seg,
    chips,
    body,
  );
  const el = h('div', { class: `sp-app-screen${wide ? ' sp-two-col' : ''}` }, master, side?.el ?? null);
  /** 现在列表里显示的信（和 render 里一样的筛选） */
  const shown = (): Mail[] => {
    const s = app.state;
    if (!s) return [];
    const { mails } = app.mails();
    const inbox = mails.filter(m => m.to === 'user' && m.delivered);
    const inFilter = (m: Mail) => filter === 'all' || (filter === 'people' ? m.from !== 'ext' : m.from === 'ext' && m.cat === filter);
    return box === 'in' ? inbox.filter(inFilter) : mails.filter(m => m.from === 'user');
  };
  const specOf = (m: Mail) => ({ eventId: m.eventId, what: m.fromStory ? '这封信（正文里写到的）' : '这封信' });
  const sel = createSelector({
    phone,
    root: el,
    order: () => shown().map(m => m.id),
    specOf: id => {
      const m = shown().find(x => x.id === id);
      return m ? specOf(m) : null;
    },
    onChange: () => render(),
    hide: () => [seg, chips],
  });
  master.append(sel.bar);
  const render = () => {
    const s = app.state;
    fetchBtn.classList.toggle('sp-spin', app.mailBusy);
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const { mails, now } = app.mails();
    const read = new Set(s.mailRead ?? []);
    const inbox = mails.filter(m => m.to === 'user' && m.delivered);
    const unread = inbox.filter(m => !read.has(m.id)).length;
    seg.replaceChildren(
      h('button', { class: box === 'in' ? 'sp-on' : '', onclick: () => ((box = 'in'), render()) }, `收件箱${unread ? ` · ${unread}` : ''}`),
      h('button', { class: box === 'out' ? 'sp-on' : '', onclick: () => ((box = 'out'), render()) }, '已寄出'),
    );
    if (box === 'in' && unread) seg.append(h('button', { class: 'sp-ml-allread', onclick: () => void app.markAllMailRead(inbox.map(m => m.id)) }, '全部已读'));
    // 分类：联系人 / 学校 / 工作 / 通知……只显示收件箱里有的
    const cats = new Set(inbox.map(m => (m.from === 'ext' ? m.cat : 'people')));
    const filters: Filter[] = ['all', 'people', 'school', 'work', 'personal', 'service', 'other'];
    const label = (f: Filter) => (f === 'all' ? '全部' : f === 'people' ? '联系人' : f === 'personal' ? '其他个人' : MAIL_CATS[f]);
    chips.replaceChildren(...(box === 'in' && cats.size > 1 ? filters.filter(f => f === 'all' || cats.has(f)).map(f => h('button', { class: `sp-chip${filter === f ? ' sp-on' : ''}`, onclick: () => ((filter = f), render()) }, label(f))) : []));
    const inFilter = (m: Mail) => filter === 'all' || (filter === 'people' ? m.from !== 'ext' : m.from === 'ext' && m.cat === filter);
    const list = box === 'in' ? inbox.filter(inFilter) : mails.filter(m => m.from === 'user');
    body.replaceChildren(
      list.length
        ? h(
            'ul',
            { class: 'sp-ml-list' },
            list.map(m => {
              const sideOf = box === 'in' ? 'from' : 'to';
              return h(
                'li',
                null,
                sel.mark(longPress(h(
                  'button',
                  { class: `sp-ml-item${box === 'in' && !read.has(m.id) ? ' sp-ml-new' : ''}`, onclick: () => open(readView(m.id)) },
                  partyAv(s, m, sideOf, 40),
                  h(
                    'div',
                    { class: 'sp-ml-main' },
                    h(
                      'div',
                      { class: 'sp-ml-top' },
                      h('b', null, mailPartyName(m, sideOf, who(s), '我')),
                      m.from === 'ext' || m.to === 'ext' ? h('span', { class: 'sp-ml-tag', dataset: { cat: m.cat } }, MAIL_CATS[m.cat]) : null,
                      m.lang ? h('span', { class: 'sp-ml-tag' }, m.lang.toUpperCase()) : null,
                      m.fromStory ? h('span', { class: 'sp-story-tag', title: '正文里写到的，手机里也记上了；不对的话长按 → 删除，选“当没发生过”' }, '正文里') : null,
                      h('time', null, box === 'out' && !m.delivered ? `在路上 · 约 ${Math.max(1, Math.ceil((m.arrive - now) / 60))} 小时` : chatTimeLabel(m.delivered ? m.arrive : m.at, now)),
                    ),
                    h('div', { class: 'sp-ml-subject' }, icon(m.style === 'email' ? 'mail' : 'note', 13), m.subject || (m.style === 'email' ? '（无主题）' : '一封信')),
                    h('div', { class: 'sp-ml-preview' }, (m.translation ?? m.body).replace(/\s+/g, ' ').slice(0, 60)),
                  ),
                ), el => sel.press(m.id, () => menuAt(phone, el, [{ label: '打开', glyph: 'mail', run: () => open(readView(m.id)) }, ...sel.menuItems(m.id), { label: '删除', glyph: 'trash', danger: true, run: () => void deleteChooser(phone, specOf(m)) }]))), m.id),
              );
            }),
          )
        : h(
            'div',
            { class: 'sp-empty' },
            box === 'in'
              ? filter !== 'all'
                ? '这个分类里没有信'
                : h('span', null, '信箱是空的。', h('button', { class: 'sp-btn-small sp-ml-base', onclick: () => void app.addBaseMails(3) }, '先收几封日常邮件'), h('small', null, '平台通知、账单之类，不调用模型。右上角的刷新会按你的身份收学校、公司或者朋友的来信。'))
              : '还没寄过信。点右上角写一封。',
          ),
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

export function readView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-ml-read' });
    const back = phone.backFn(phone.creating);
    const del = h('button', { class: 'sp-nav-btn', 'aria-label': '删除', title: '删除这封信', onclick: () => { const m = app.mails().mails.find(x => x.id === id); if (m) void deleteChooser(phone, { eventId: m.eventId, what: '这封信', after: () => back() }); } }, icon('trash'));
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '信', del), body);
    let showOrig = true;
    const render = () => {
      const s = app.state;
      if (!s) return;
      const { mails, now } = app.mails();
      const m: Mail | undefined = mails.find(x => x.id === id);
      if (!m) return body.replaceChildren(h('div', { class: 'sp-empty' }, '这封信已失效（剧情回退了）'));
      if (m.to === 'user' && m.delivered) app.markMailRead(m.id);
      const fromName = mailPartyName(m, 'from', who(s), '我');
      const toName = mailPartyName(m, 'to', who(s), '我');
      const addr = (side: 'from' | 'to') => ((side === 'from' ? m.from : m.to) === 'ext' && m.ext?.addr ? ` <${m.ext.addr}>` : (side === 'from' ? m.from : m.to) === 'user' && s.me?.email ? ` <${s.me.email}>` : '');
      const thread = mails.filter(x => x.replyTo === m.eventId || m.replyTo === x.eventId);
      // 外文邮件：默认显示原文，可以切到翻译
      const text = m.translation && !showOrig ? m.translation : m.body;
      const trans = m.translation ? h('button', { class: 'sp-ml-trans', onclick: () => ((showOrig = !showOrig), render()) }, icon('globe', 13), showOrig ? '翻译成中文' : `显示原文（${m.lang?.toUpperCase()}）`) : null;
      const replyPre = {
        to: m.from === 'user' ? m.to : m.from,
        style: m.style,
        replyTo: m.eventId,
        subject: m.subject ? `${m.lang && !/^zh/i.test(m.lang) ? 'Re: ' : '回复：'}${m.subject.replace(/^(回复：|Re:\s*)/i, '')}` : '',
        ...(m.ext ? { ext: m.ext, cat: m.cat } : {}),
      };
      body.replaceChildren(
        ...nn(
          m.style === 'email'
            ? h(
                'div',
                { class: 'sp-ml-email' },
                h('h2', null, m.subject || '（无主题）'),
                h('div', { class: 'sp-ml-head' }, partyAv(s, m, 'from', 36), h('div', null, h('b', null, fromName), h('small', { class: 'sp-ml-addr' }, addr('from')), h('div', { class: 'sp-row-sub' }, `发给 ${toName}${addr('to')} · ${chatTimeLabel(m.at, now)}`))),
                trans,
                h('div', { class: 'sp-ml-text' }, text),
              )
            : h(
                'div',
                { class: 'sp-ml-paper', dataset: { paper: m.paper } },
                m.subject ? h('div', { class: 'sp-ml-ptitle' }, m.subject) : null,
                trans,
                h('div', { class: 'sp-ml-text' }, text),
                h('div', { class: 'sp-ml-sign' }, fromName, h('small', null, chatTimeLabel(m.at, now))),
              ),
          m.fromStory ? h('p', { class: 'sp-hint' }, h('span', { class: 'sp-story-tag' }, '正文里'), ' 正文里写到的，手机里也记上了。不对的话在列表里长按它 → 删除，选“当没发生过”。') : null,
          m.from === 'user' && !m.delivered ? h('p', { class: 'sp-hint' }, `还在路上，约 ${Math.max(1, Math.ceil((m.arrive - now) / 60))} 小时后送到。`) : null,
          thread.length ? h('div', { class: 'sp-section-title' }, '往来') : null,
          ...thread.map(x => h('button', { class: 'sp-ml-thread', onclick: () => phone.openDetail(phone.activePane, readView(x.id)) }, `${mailPartyName(x, 'from', who(s), '我')}：${x.subject || x.body.slice(0, 20)}`)),
          h(
            'div',
            { class: 'sp-api-row' },
            m.from !== 'user' ? h('button', { class: 'sp-btn-primary', onclick: () => phone.openDetail(phone.activePane, composeView(replyPre)) }, m.style === 'email' ? '回复' : '回信') : null,
            h('button', { class: 'sp-btn-plain', onclick: () => openShare(phone, { source: 'mail', title: m.subject || '一封信', desc: (m.translation ?? m.body).slice(0, 600), author: fromName }) }, '分享'),
            h('button', { class: 'sp-btn-plain', onclick: () => void app.addFav({ kind: 'note', title: m.subject || `${fromName}的信`, desc: (m.translation ? `${m.body}\n\n（翻译）${m.translation}` : m.body).slice(0, 1500), from: fromName, ref: m.id }).then(r => phone.toast(r.ok ? '已收藏' : r.reason)) }, '收藏'),
          ),
        ),
      );
    };
    render();
    return { el, update: render };
  };
}

interface ComposePre {
  to?: string;
  style?: MailStyle;
  replyTo?: string;
  subject?: string;
  ext?: MailParty;
  cat?: MailCat;
}

function composeView(pre: ComposePre): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const back = phone.backFn(phone.creating);
    const s = app.state!;
    let to = pre.to ?? '';
    let style: MailStyle = pre.style ?? 'email';
    let distance: Distance = 'near';
    let paper = 'plain';
    const contacts = Object.values(s.people).filter(p => s.contacts[p.id] && !p.status);
    // 写给外部：以前通信过的地址可以直接点
    const known = new Map<string, MailParty>();
    for (const m of app.mails().mails) if (m.ext) known.set(`${m.ext.name}|${m.ext.addr}`, m.ext);
    const extName = h('input', { class: 'sp-field', placeholder: '收件人名字（例如 教务处、Prof. Smith）', value: pre.ext?.name ?? '' }) as HTMLInputElement;
    const extAddr = h('input', { class: 'sp-field', placeholder: '邮箱地址（书信写收信地址）', value: pre.ext?.addr ?? '' }) as HTMLInputElement;
    const subject = h('input', { class: 'sp-field', placeholder: '主题（可选）', value: pre.subject ?? '' }) as HTMLInputElement;
    const text = h('textarea', { class: 'sp-field sp-ml-compose', rows: 10, placeholder: '写点什么……' }) as HTMLTextAreaElement;
    if (s.me?.mailSign && !pre.replyTo) text.value = `\n\n${s.me.mailSign}`;
    const opts = h('div', { class: 'sp-ml-opts' });
    const draw = () =>
      opts.replaceChildren(
        h('div', { class: 'sp-label' }, '寄给'),
        h(
          'div',
          { class: 'sp-shop-tos' },
          ...contacts.map(p => h('button', { class: `sp-chip sp-shop-to-chip${to === p.id ? ' sp-on' : ''}`, onclick: () => ((to = p.id), draw()) }, pav(s, p.id, 18), s.contacts[p.id]?.remark || p.name)),
          h('button', { class: `sp-chip${to === 'ext' ? ' sp-on' : ''}`, onclick: () => ((to = 'ext'), draw()) }, icon('globe', 13), ' 其他地址'),
        ),
        ...(to === 'ext'
          ? [
              extName,
              extAddr,
              known.size
                ? h('div', { class: 'sp-shop-tos' }, [...known.values()].slice(0, 8).map(k => h('button', { class: 'sp-chip', onclick: () => ((extName.value = k.name), (extAddr.value = k.addr)) }, k.name)))
                : h('span'),
            ]
          : []),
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
      const ext = to === 'ext' ? { name: extName.value.trim(), addr: extAddr.value.trim() } : undefined;
      const r = await app.sendMail({ to, style, subject: subject.value, body: text.value, distance, paper, ...(pre.replyTo ? { replyTo: pre.replyTo } : {}), ...(ext ? { ext, cat: pre.cat ?? 'personal' } : {}) });
      if (!r.ok) return phone.toast(r.reason);
      phone.toast(style === 'email' ? '邮件已发送' : `信寄出去了，约 ${Math.round(DISTANCE[distance].minutes / 1440)} 天后送到`);
      back();
    };
    const from = h('div', { class: 'sp-row-sub' }, `发件人：我${s.me?.email ? ` <${s.me.email}>` : '（在“我的邮箱”里可以设置地址和签名）'}`);
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      nav(phone, pre.replyTo ? '回信' : '写信', h('button', { class: 'sp-nav-text', onclick: () => void send() }, '寄出')),
      h('div', { class: 'sp-app-body sp-form sp-ml-write' }, from, opts, subject, text),
    );
    return { el };
  };
}

/** 我的邮箱：地址和签名 */
function mailMeView(phone: Phone): View {
  const app = phone.app;
  const s = app.state;
  const addr = h('input', { class: 'sp-field', placeholder: '例如 lin@example.com', value: s?.me?.email ?? '' }) as HTMLInputElement;
  const sign = h('textarea', { class: 'sp-field', rows: 3, placeholder: '签名（写信时自动加在末尾，可以不写）' }) as HTMLTextAreaElement;
  sign.value = s?.me?.mailSign ?? '';
  const save = async () => {
    const a = addr.value.trim();
    if (a && !/^[^\s@]+@[^\s@]+$/.test(a)) return phone.toast('邮箱地址格式不对');
    const r = await app.setMe({ email: a, mailSign: sign.value.trim().slice(0, 200) });
    phone.toast(r.ok ? '已保存' : r.reason);
  };
  const el = h(
    'div',
    { class: 'sp-app-screen' },
    nav(phone, '我的邮箱', h('button', { class: 'sp-nav-text', onclick: () => void save() }, '保存')),
    h('div', { class: 'sp-app-body sp-form sp-ml-write' }, h('div', { class: 'sp-label' }, '邮箱地址'), addr, h('div', { class: 'sp-label' }, '签名'), sign, null),
  );
  return { el };
}
