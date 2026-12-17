/**
 * 通知中心：点一下状态栏打开（锁屏上的通知仍在锁屏）。
 * 把散在各个 App 里的提醒收在一起：未读消息、未接来电、信件、快递、待收转账、好友申请、广场互动、约会配对、日程。
 * 通知是按现在的状态算出来的，不另外存；“清除”只是把当前这些先收起来，有新的会再出现。
 */
import { callState } from '../core/calls.ts';
import { upcoming } from '../core/calendar.ts';
import { chatTimeLabel, storyNow } from '../core/clock.ts';
import { mailPartyName, mailState } from '../core/mail.ts';
import { shopState, STAGE_LABEL } from '../core/shop.ts';
import { formatMoney, friendRequests, pendingMoments, transferStates } from '../core/social.ts';
import { squareState } from '../core/square.ts';
import { pendingPays } from '../core/story-pay.ts';
import type { Archive } from '../core/types.ts';
import { convList, displayName } from '../core/views.ts';
import { saveSettings } from '../host/st.ts';
import { h, icon } from './dom.ts';
import type { Phone } from './phone.ts';
import { appTitle, openConversation, openMoments } from './apps.ts';
import { downloadReport } from './report.ts';

type Glyph = Parameters<typeof icon>[0];

interface Notice {
  key: string;
  app: string;
  glyph: Glyph;
  color: string;
  title: string;
  text: string;
  /** 越大越新 */
  order: number;
  when?: string;
  open: () => void;
}

function collect(phone: Phone, s: Archive): Notice[] {
  const app = phone.app;
  const chat = app.chat();
  const root = (id: string) => phone.appRoot?.(id);
  const open = (id: string) => () => void (root(id) && phone.openApp(id, root(id)!));
  const out: Notice[] = [];
  const now = storyNow(s, chat).minutes;
  // 消息
  for (const c of convList(s, chat)) {
    if (!c.unread || (c.person && s.contacts[c.person.id]?.muted)) continue;
    out.push({ key: `msg:${c.key}:${c.last?.seq ?? 0}`, app: appTitle('messages'), glyph: 'chat', color: '#22c55e', title: c.title, text: `${c.unread > 1 ? `[${c.unread} 条] ` : ''}${c.last?.text ?? ''}`, order: c.last?.seq ?? 0, open: () => openConversation(phone, c.key, !!c.group) });
  }
  // 正文里你好像回了谁、但原话对不上的：等你确认（收起来也能在通知里看到）
  for (const c of convList(s, chat)) {
    if (!c.pending) continue;
    out.push({ key: `pend:${c.key}:${c.pending}`, app: '待确认', glyph: 'chat', color: '#f59e0b', title: c.title, text: `正文里你好像回了 TA ${c.pending} 句，点开确认要不要记进手机`, order: Number.MAX_SAFE_INTEGER - 1, open: () => openConversation(phone, c.key, !!c.group) });
  }
  // 朋友圈：正文里你好像发了 / 评论了，原话对不上
  const pm = pendingMoments(s, chat);
  if (pm.length) out.push({ key: `pend:moments:${pm[0]!.eventId}:${pm.length}`, app: '待确认', glyph: 'moments', color: '#f59e0b', title: '朋友圈', text: `正文里你好像发了 ${pm.length} 条朋友圈或评论，点开确认要不要记进手机`, order: Number.MAX_SAFE_INTEGER - 1, open: () => openMoments(phone) });
  // 正文里写到你花的钱（买东西、付款）：确认后才扣钱
  const pp = pendingPays(s, chat);
  if (pp.length) out.push({ key: `pend:pay:${pp[0]!.eventId}:${pp.length}`, app: '待确认', glyph: 'wallet', color: '#f59e0b', title: '钱包', text: `正文里写到你花了 ${pp.length} 笔钱（${pp.slice(0, 2).map(x => x.title).join('、')}${pp.length > 2 ? '……' : ''}），点开确认要不要从钱包扣`, order: Number.MAX_SAFE_INTEGER - 1, open: open('wallet') });
  // 待收的转账、好友申请
  for (const t of transferStates(s, chat).values()) if (t.status === 'pending' && t.to === 'user') out.push({ key: `tf:${t.id}`, app: '转账', glyph: 'wallet', color: '#f59e0b', title: displayName(s, t.from), text: `转账 ${formatMoney(t.amount)} 待收款${t.note ? `：${t.note}` : ''}`, order: t.seq, open: () => openConversation(phone, t.from, false) });
  for (const r of friendRequests(s, chat)) if (r.status === 'pending' && r.to === 'user') out.push({ key: `fr:${r.eventId}`, app: '好友申请', glyph: 'userplus', color: '#22c55e', title: displayName(s, r.from), text: r.greeting || '请求添加你为好友', order: r.seq, open: open('messages') });
  // 未接来电、留言
  const seen = s.callSeen ?? 0;
  for (const c of callState(s, chat).calls) {
    if (c.caller === 'user' || c.result === 'done' || c.seq <= seen) continue;
    out.push({ key: `call:${c.id}`, app: appTitle('phone'), glyph: 'phone', color: '#22c55e', title: displayName(s, c.with), text: c.voicemail ? `未接来电 · 留言：${c.voicemail.text}` : `未接${c.kind === 'video' ? '视频' : ''}来电`, order: c.seq, when: chatTimeLabel(c.at, now), open: open('phone') });
  }
  // 信件
  const ms = mailState(s, chat);
  const read = new Set(s.mailRead ?? []);
  for (const m of ms.mails) {
    if (m.to !== 'user' || !m.delivered || read.has(m.id)) continue;
    out.push({ key: `mail:${m.id}`, app: appTitle('mail'), glyph: 'mail', color: '#3b82f6', title: mailPartyName(m, 'from', id => displayName(s, id)), text: m.subject || (m.translation ?? m.body).slice(0, 40), order: m.seq, when: chatTimeLabel(m.arrive, ms.now), open: open('mail') });
  }
  // 快递：两天内送到的、正在派送的
  const sh = shopState(s, chat);
  for (const o of sh.orders) {
    if (o.to !== 'user' || o.refunded) continue;
    const last = o.steps.at(-1);
    if ((o.stage === 'delivered' && sh.now - (o.at + o.span) < 2 * 1440) || o.stage === 'delivering')
      out.push({ key: `ord:${o.id}:${o.stage}`, app: appTitle('shop'), glyph: 'truck', color: '#ff5e62', title: o.lines.map(l => l.name).join('、').slice(0, 24), text: STAGE_LABEL[o.stage], order: o.seq, ...(last ? { when: chatTimeLabel(last.at, sh.now) } : {}), open: open('shop') });
  }
  for (const g of sh.received) {
    if (g.stage === 'delivered' && sh.now - (g.at + g.span) < 2 * 1440) out.push({ key: `gift:${g.id}`, app: appTitle('shop'), glyph: 'gift', color: '#ff5e62', title: g.anonymous ? '有人送你的礼物' : `${displayName(s, g.from)}送你的礼物`, text: `「${g.name}」已送到`, order: g.seq, open: open('shop') });
  }
  // 广场互动
  if (s.sqMe?.name) {
    const sq = squareState(s, chat);
    const fresh = sq.notices.filter(n => n.seq > (s.sqMe?.seenSeq ?? 0) && !s.sqMe?.muted?.includes(n.actor) && !s.sqMe?.blocked?.includes(n.actor));
    if (fresh.length) out.push({ key: `sq:${fresh.at(-1)!.seq}`, app: appTitle('square'), glyph: 'square', color: '#5c6bff', title: `${fresh.length} 条新互动`, text: '有人回复、点赞、转发或关注了你', order: fresh.at(-1)!.seq, open: open('square') });
  }
  // 约会（只有自己看得到）
  const d = s.dating;
  if (d?.me) {
    const newMatch = d.matches.filter(m => !m.msgs.length && !m.ended).length;
    const unread = d.matches.filter(m => m.msgs.length > m.read && !m.ended);
    if (newMatch || unread.length) out.push({ key: `dt:${newMatch}:${unread.map(m => m.msgs.length).join(',')}`, app: appTitle('dating'), glyph: 'flame', color: '#ff5a78', title: unread.length ? `${unread.length} 个人给你发了消息` : `${newMatch} 个新配对`, text: '去心动里看看', order: s.seq, open: open('dating') });
  }
  // 日程：今天和明天
  for (const u of upcoming(s, chat, now, 1, { real: phone.settings.festivals })) out.push({ key: `cal:${u.item.id}:${u.minutes}`, app: appTitle('calendar'), glyph: 'calendar', color: '#ef4444', title: u.item.title, text: `${u.inDays === 0 ? '今天' : '明天'}${u.item.time ? ` ${u.item.time}` : ''}${u.item.place ? ` · ${u.item.place}` : ''}`, order: -1, open: open('calendar') });
  return out.sort((a, b) => b.order - a.order);
}

let openEl: HTMLElement | null = null;

export function toggleNotices(phone: Phone): void {
  if (openEl) return closeNotices();
  const s = phone.app.state;
  const panel = h('div', { class: 'sp-nc-panel' });
  const el = h('div', { class: 'sp-nc', role: 'dialog', 'aria-label': '通知中心', onclick: (e: Event) => e.target === el && closeNotices() }, panel);
  openEl = el;
  const render = () => {
    const now = s ? storyNow(s, phone.app.chat()) : null;
    const hidden = new Set(phone.settings.noticeHidden ?? []);
    const all = s ? collect(phone, s) : [];
    const list = all.filter(n => !hidden.has(n.key));
    const time = h('div', { class: 'sp-nc-time' }, now && now.source !== 'real' ? chatTimeLabel(now.minutes, now.minutes) : '');
    panel.replaceChildren(
      h('div', { class: 'sp-nc-head' }, h('b', null, '通知中心'), time, h('button', { class: `sp-nc-clear sp-nc-plane${phone.settings.airplane ? ' sp-on' : ''}`, title: '飞行模式：暂停所有自动调用模型（正文后的更新、自动回复、广场反应、约会回复）。手动点的照常。', onclick: () => { phone.settings.airplane = !phone.settings.airplane; saveSettings(); phone.applyTheme(); phone.app.emit(); phone.toast(phone.settings.airplane ? '飞行模式：不会再自动调用模型' : '已关闭飞行模式'); render(); } }, '✈ 飞行模式'), s ? h('button', { class: 'sp-nc-clear sp-nc-all', title: '一次请求：让所有联系人看看要不要发消息、发朋友圈、打电话或写信', onclick: () => { const w = phone.app.refreshWait(); if (w > 0) return phone.toast(`刚刷新过，${Math.ceil(w / 1000)} 秒后再试`); void phone.app.refresh(); closeNotices(); phone.toast('刷新中…'); } }, '全部刷新') : null, s ? h('button', { class: 'sp-nc-clear', title: '自动更新没触发、或者漏了：从最新一段正文里提取手机上的动作（发消息、发圈、发帖……），人物不主动', onclick: () => { void phone.app.extractLatest().then(err => phone.toast(err ?? '提取好了')); closeNotices(); phone.toast('正在从正文提取…'); } }, '从正文提取') : null, list.length ? h('button', { class: 'sp-nc-clear', onclick: () => { phone.settings.noticeHidden = [...hidden, ...list.map(n => n.key)].slice(-300); saveSettings(); render(); } }, '全部清除') : null),
      ...(list.length
        ? list.map(n =>
            h(
              'div',
              { class: 'sp-nc-wrap' },
              h(
                'button',
                { class: 'sp-nc-item', onclick: () => (closeNotices(), n.open()) },
                h('span', { class: 'sp-nc-ic', style: { background: n.color } }, icon(n.glyph, 15)),
                h('span', { class: 'sp-nc-main' }, h('span', { class: 'sp-nc-app' }, n.app, n.when ? h('time', null, n.when) : null), h('b', null, n.title), h('small', null, n.text)),
              ),
              h('button', { class: 'sp-nc-x', 'aria-label': '清除这条', onclick: () => { phone.settings.noticeHidden = [...(phone.settings.noticeHidden ?? []), n.key].slice(-300); saveSettings(); render(); } }, icon('close', 12)),
            ),
          )
        : [h('div', { class: 'sp-nc-empty' }, icon('bell', 28), h('span', null, all.length ? '都清除了' : '没有新通知'))]),
      h('button', { class: 'sp-nc-report', title: '版本、设备、最近的请求和出错、待确认的记录、手机存档，打成一个文件（不含 API 密钥）', onclick: () => (downloadReport(phone, false), phone.toast('问题报告已导出（在浏览器的下载里）')) }, '有问题？导出问题报告'),
      h('div', { class: 'sp-nc-grip', onclick: () => closeNotices() }),
    );
  };
  render();
  phone.overlay(el);
  requestAnimationFrame(() => el.classList.add('sp-show'));
}

export function closeNotices(): void {
  const el = openEl;
  openEl = null;
  if (!el) return;
  el.classList.remove('sp-show');
  setTimeout(() => el.remove(), 220);
}
