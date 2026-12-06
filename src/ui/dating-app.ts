/** 约会 App：匿名资料、刷卡片（左滑跳过 / 右滑喜欢 / 超级喜欢）、配对后聊天 */
import { LOOKING, type DatingMe, type DatingProfile, type Gender, type Want } from '../core/dating.ts';
import { imageUrl } from './assets.ts';
import { avatarColor, h, icon } from './dom.ts';
import { chooseImage } from './library.ts';
import type { Phone, View, ViewFactory } from './phone.ts';
import { nav, nn } from './social-views.ts';

type Tab = 'find' | 'chats' | 'me';

function face(nick: string, size: number, photo?: string): HTMLElement {
  const el = h('span', { class: 'sp-dt-face', style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px`, background: `linear-gradient(140deg, ${avatarColor(nick)}, ${avatarColor(`${nick}~`)})` } }, photo ? '' : [...nick][0] ?? '?');
  if (photo) void imageUrl(photo).then(u => u && (el.style.backgroundImage = `url("${u}")`));
  return el;
}

const GENDER: Record<Gender, string> = { male: '男', female: '女', other: '' };

export function datingApp(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  let tab: Tab = 'find';
  const seg = h('div', { class: 'sp-sq-seg sp-cal-seg' });
  const body = h('div', { class: 'sp-app-body sp-dt' });
  const el = h('div', { class: 'sp-app-screen sp-dt-screen' }, nav(phone, '约会'), seg, body);
  let lastKey = '';

  const render = (force = false) => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const d = s.dating;
    if (!d?.me) {
      seg.replaceChildren();
      if (!body.querySelector('.sp-dt-setup')) body.replaceChildren(setupForm(phone, null, () => render(true)));
      return;
    }
    const unread = d.matches.filter(m => m.msgs.length > m.read && !m.ended).length;
    seg.replaceChildren(
      ...(['find', 'chats', 'me'] as Tab[]).map(k => h('button', { class: tab === k ? 'sp-on' : '', onclick: () => ((tab = k), render(true)) }, k === 'find' ? '发现' : k === 'chats' ? `配对${unread ? ` · ${unread}` : ''}` : '我')),
    );
    // 卡片区正在拖的时候不要整块重画
    const key = JSON.stringify([tab, d.profiles.filter(p => !p.swiped).map(p => p.id).slice(0, 3), d.matches.map(m => [m.id, m.msgs.length, m.read, m.ended]), app.datingBusy.has('gen'), d.me, d.known]);
    if (!force && key === lastKey) return;
    lastKey = key;
    if (tab === 'me') return body.replaceChildren(setupForm(phone, d.me, () => render(true)));
    if (tab === 'chats') {
      const live = d.matches.filter(m => !m.ended || m.msgs.length);
      const fresh = live.filter(m => !m.msgs.length);
      const talks = live.filter(m => m.msgs.length);
      const prof = (id: string) => d.profiles.find(p => p.id === id);
      body.replaceChildren(
        ...nn(
          fresh.length ? h('div', { class: 'sp-section-title' }, '新配对') : null,
          fresh.length ? h('div', { class: 'sp-dt-fresh' }, fresh.map(m => { const p = prof(m.id); return p ? h('button', { class: 'sp-dt-freshone', onclick: () => pane.push(chatView(m.id)) }, face(p.nick, 56), h('small', null, p.nick)) : null; }).filter((x): x is HTMLButtonElement => !!x)) : null,
          talks.length ? h('div', { class: 'sp-section-title' }, '聊天') : null,
          ...talks.map(m => {
            const p = prof(m.id);
            if (!p) return null;
            const last = m.msgs.at(-1)!;
            return h('button', { class: `sp-dt-row${m.msgs.length > m.read ? ' sp-unread' : ''}`, onclick: () => pane.push(chatView(m.id)) }, face(p.nick, 46), h('span', { class: 'sp-dt-row-t' }, h('b', null, p.nick), h('small', null, m.ended ? (m.ended === 'them' ? '对方取消了配对' : '你取消了配对') : app.datingBusy.has(m.id) ? '正在输入…' : `${last.who === 'me' ? '你：' : ''}${last.text}`)));
          }),
          !live.length ? h('div', { class: 'sp-empty' }, '还没有配对。去“发现”里右滑喜欢的人，对方也喜欢你就会配对。') : null,
        ),
      );
      return;
    }
    // 发现：卡片
    const left = d.profiles.filter(p => !p.swiped);
    const likedMe = left.filter(p => p.likedMe).length;
    if (!left.length) {
      body.replaceChildren(
        h(
          'div',
          { class: 'sp-dt-empty' },
          icon('flame', 40),
          h('b', null, app.datingBusy.has('gen') ? '正在找附近的人…' : '附近暂时没有新的人了'),
          h('p', null, '刷新会调用一次模型，按你的匿名资料和剧情的世界观生成附近的人。'),
          h('button', { class: 'sp-btn-primary', disabled: app.datingBusy.has('gen'), onclick: async () => { const e = await app.datingGenerate(); if (e) phone.toast(e); render(true); } }, '刷新附近的人'),
        ),
      );
      return;
    }
    const top = left[0]!;
    const next = left[1];
    const stack = h('div', { class: 'sp-dt-stack' }, next ? card(next, false) : null, card(top, true));
    const act = async (kind: 'pass' | 'like' | 'super', from?: HTMLElement) => {
      const c = from ?? stack.querySelector<HTMLElement>('.sp-dt-card.sp-top');
      if (c) {
        c.classList.add(kind === 'pass' ? 'sp-out-l' : kind === 'super' ? 'sp-out-u' : 'sp-out-r');
        await new Promise(r => setTimeout(r, 260));
      }
      const matched = await app.datingSwipe(top.id, kind);
      render(true);
      if (matched) matchPop(phone, top, () => pane.push(chatView(top.id)));
    };
    drag(stack.querySelector('.sp-dt-card.sp-top')!, kind => void act(kind));
    body.replaceChildren(
      ...nn(
        likedMe ? h('div', { class: 'sp-dt-likes' }, icon('heart', 13), ` 有 ${likedMe} 个人先喜欢了你，继续刷就会遇到`) : null,
        stack,
        h(
          'div',
          { class: 'sp-dt-btns' },
          h('button', { class: 'sp-dt-btn sp-pass', 'aria-label': '跳过', onclick: () => void act('pass') }, icon('close', 26)),
          h('button', { class: 'sp-dt-btn sp-super', 'aria-label': '超级喜欢', onclick: () => void act('super') }, icon('star', 22)),
          h('button', { class: 'sp-dt-btn sp-like', 'aria-label': '喜欢', onclick: () => void act('like') }, icon('heart', 26)),
        ),
      ),
    );
  };
  render(true);
  return { el, update: () => render() };
}

function card(p: DatingProfile, top: boolean): HTMLElement {
  return h(
    'div',
    { class: `sp-dt-card${top ? ' sp-top' : ''}` },
    h(
      'div',
      { class: 'sp-dt-photo', style: { background: `linear-gradient(160deg, ${avatarColor(p.nick)}, ${avatarColor(`${p.nick}~`)})` } },
      h('span', { class: 'sp-dt-initial' }, [...p.nick][0] ?? '?'),
      p.look ? h('span', { class: 'sp-dt-look' }, icon('photo', 12), p.look) : null,
      h('i', { class: 'sp-dt-stamp sp-yes' }, '喜欢'),
      h('i', { class: 'sp-dt-stamp sp-no' }, '跳过'),
    ),
    h(
      'div',
      { class: 'sp-dt-info' },
      h('div', { class: 'sp-dt-name' }, h('b', null, p.nick), h('span', null, `${p.age}${GENDER[p.gender] ? ` · ${GENDER[p.gender]}` : ''}`), h('small', null, `${p.dist < 1 ? '1 公里内' : `${Math.round(p.dist)} 公里`}`)),
      p.bio ? h('p', { class: 'sp-dt-bio' }, p.bio) : null,
      p.tags.length ? h('div', { class: 'sp-dt-tags' }, p.tags.map(t => h('span', null, t))) : null,
      ...p.prompts.map(x => h('div', { class: 'sp-dt-qa' }, h('small', null, x.q), h('div', null, x.a))),
    ),
  );
}

/** 卡片拖动：左右甩出去 = 跳过 / 喜欢，往上 = 超级喜欢 */
function drag(c: HTMLElement, done: (kind: 'pass' | 'like' | 'super') => void): void {
  let start: { x: number; y: number; id: number } | null = null;
  let dx = 0;
  let dy = 0;
  c.addEventListener('pointerdown', e => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.sp-dt-info')) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    c.setPointerCapture(e.pointerId);
    c.classList.add('sp-dragging');
  });
  c.addEventListener('pointermove', e => {
    if (!start || e.pointerId !== start.id) return;
    const k = c.getBoundingClientRect().width / c.offsetWidth || 1;
    dx = (e.clientX - start.x) / k;
    dy = (e.clientY - start.y) / k;
    c.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
    c.style.setProperty('--yes', String(Math.max(0, Math.min(1, dx / 90))));
    c.style.setProperty('--no', String(Math.max(0, Math.min(1, -dx / 90))));
  });
  const end = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    start = null;
    c.classList.remove('sp-dragging');
    if (dx > 100) return done('like');
    if (dx < -100) return done('pass');
    if (dy < -120) return done('super');
    c.style.transform = '';
    c.style.setProperty('--yes', '0');
    c.style.setProperty('--no', '0');
    dx = dy = 0;
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);
}

function matchPop(phone: Phone, p: DatingProfile, go: () => void): void {
  const me = phone.app.state?.dating?.me;
  const mask = h(
    'div',
    { class: 'sp-dt-match' },
    h('b', null, '配对成功'),
    h('p', null, `你和「${p.nick}」互相喜欢`),
    h('div', { class: 'sp-dt-match-faces' }, face(me?.nick ?? '我', 84, me?.photo), face(p.nick, 84)),
    h('button', { class: 'sp-btn-primary', onclick: () => (mask.remove(), go()) }, '打个招呼'),
    h('button', { class: 'sp-btn-plain', onclick: () => mask.remove() }, '继续刷'),
  );
  phone.activePane.el.append(mask);
}

function setupForm(phone: Phone, me: DatingMe | null, done: () => void): HTMLElement {
  const app = phone.app;
  let gender: Gender = me?.gender ?? 'other';
  let want: Want = me?.want ?? 'all';
  let looking = me?.looking ?? LOOKING[0]!;
  let photo = me?.photo;
  const nick = h('input', { class: 'sp-field', placeholder: '网名（不要用真名）', value: me?.nick ?? '' }) as HTMLInputElement;
  const age = h('input', { class: 'sp-field', type: 'number', min: 18, max: 80, placeholder: '年龄（18 岁以上）', value: me ? String(me.age) : '' }) as HTMLInputElement;
  const bio = h('textarea', { class: 'sp-field', rows: 3, placeholder: '一句话介绍自己（可以不写）' }) as HTMLTextAreaElement;
  bio.value = me?.bio ?? '';
  const tags = h('input', { class: 'sp-field', placeholder: '标签，用逗号分开：猫、摄影、夜跑', value: me?.tags.join('、') ?? '' }) as HTMLInputElement;
  const chips = h('div', { class: 'sp-dt-opts' });
  const photoBox = h('div', { class: 'sp-dt-photo-pick' });
  const drawPhoto = () => photoBox.replaceChildren(face(nick.value || '我', 64, photo), h('button', { class: 'sp-btn-plain', onclick: async () => { const id = await chooseImage(phone, 'photo', '资料照片', photo); if (id !== null) ((photo = id || undefined), drawPhoto()); } }, photo ? '换照片' : '加照片（可选）'));
  const drawChips = () =>
    chips.replaceChildren(
      h('div', { class: 'sp-label' }, '我是'),
      h('div', { class: 'sp-shop-tos' }, (['female', 'male', 'other'] as Gender[]).map(g => h('button', { class: `sp-chip${gender === g ? ' sp-on' : ''}`, onclick: () => ((gender = g), drawChips()) }, g === 'female' ? '女' : g === 'male' ? '男' : '不说'))),
      h('div', { class: 'sp-label' }, '想认识'),
      h('div', { class: 'sp-shop-tos' }, (['all', 'female', 'male'] as Want[]).map(g => h('button', { class: `sp-chip${want === g ? ' sp-on' : ''}`, onclick: () => ((want = g), drawChips()) }, g === 'all' ? '不限' : g === 'female' ? '女生' : '男生'))),
      h('div', { class: 'sp-label' }, '想找'),
      h('div', { class: 'sp-shop-tos' }, LOOKING.map(l => h('button', { class: `sp-chip${looking === l ? ' sp-on' : ''}`, onclick: () => ((looking = l), drawChips()) }, l))),
    );
  drawChips();
  drawPhoto();
  const save = async () => {
    const n = nick.value.trim();
    const a = Math.round(Number(age.value));
    if (!n) return phone.toast('写个网名');
    if (!(a >= 18 && a <= 80)) return phone.toast('约会 App 只给 18 岁以上的人用');
    const s = app.state;
    if (s && Object.values(s.people).some(p => p.name === n)) return phone.toast('这是匿名的，网名别用真名');
    await app.datingSet(d => (d.me = { nick: n.slice(0, 20), age: a, gender, want, looking, bio: bio.value.trim().slice(0, 200), tags: tags.value.split(/[,，、\s]+/).map(x => x.trim()).filter(Boolean).slice(0, 8), ...(photo ? { photo } : {}) }));
    phone.toast(me ? '已保存' : '建好了，去发现里看看');
    done();
  };
  const known = app.state?.dating?.known ?? false;
  return h(
    'div',
    { class: 'sp-form sp-dt-setup' },
    ...nn(
      me ? null : h('div', { class: 'sp-dt-hello' }, icon('flame', 34), h('b', null, '匿名约会'), h('p', null, '用网名和简介认识附近的人。没人知道你是谁，你也不知道对方是谁；只有你自己知道你在用这个 App，手机里的人物不会知道，除非你告诉 TA。')),
      photoBox,
      h('label', { class: 'sp-label' }, '网名', nick),
      h('label', { class: 'sp-label' }, '年龄', age),
      chips,
      h('label', { class: 'sp-label' }, '简介', bio),
      h('label', { class: 'sp-label' }, '标签', tags),
      h('button', { class: 'sp-btn-primary', onclick: () => void save() }, me ? '保存资料' : '开始'),
      me
        ? h(
            'div',
            { class: 'sp-dt-more' },
            h('label', { class: 'sp-check-row' }, h('input', { type: 'checkbox', class: 'sp-check', checked: known, onchange: (e: Event) => void app.datingSet(d => (d.known = (e.target as HTMLInputElement).checked)) }), '熟人也可能在用（人物列表里的人可能用匿名资料出现，你看不出来，TA 也不知道是你）'),
            h('button', { class: 'sp-cell sp-danger', onclick: async () => { if (!confirm('清空约会 App 的资料、卡片和聊天？')) return; await app.datingSet(d => { delete d.me; d.profiles = []; d.matches = []; }); done(); } }, '清空约会记录'),
          )
        : null,
    ),
  );
}

function chatView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const list = h('div', { class: 'sp-app-body sp-dt-chat' });
    const input = h('textarea', { class: 'sp-field sp-dt-input', rows: 1, placeholder: '发消息…' }) as HTMLTextAreaElement;
    const send = async () => {
      const t = input.value;
      if (!t.trim()) return;
      input.value = '';
      const r = await app.datingSend(id, t);
      if (!r.ok) phone.toast(r.reason);
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void send();
      }
    });
    const bar = h('div', { class: 'sp-dt-bar' }, input, h('button', { class: 'sp-call-send', 'aria-label': '发送', onclick: () => void send() }, icon('send', 18)));
    const p0 = app.state?.dating?.profiles.find(x => x.id === id);
    const menu = h('button', { class: 'sp-nav-btn', 'aria-label': '取消配对', title: '取消配对', onclick: async () => { if (!confirm('取消配对？之后就不能再聊了')) return; await app.datingSet(d => { const m = d.matches.find(x => x.id === id); if (m) m.ended = 'me'; }); } }, icon('more'));
    const el = h('div', { class: 'sp-app-screen sp-dt-chatscreen' }, nav(phone, p0?.nick ?? '聊天', menu), list, bar);
    let sig = '';
    const render = () => {
      const d = app.state?.dating;
      const m = d?.matches.find(x => x.id === id);
      const p = d?.profiles.find(x => x.id === id);
      if (!m || !p) return list.replaceChildren(h('div', { class: 'sp-empty' }, '这个配对不在了'));
      const busy = app.datingBusy.has(id);
      const next = JSON.stringify([m.msgs.length, m.ended, busy]);
      if (next === sig) return;
      sig = next;
      if (m.msgs.length > m.read) void app.datingSet(dd => { const mm = dd.matches.find(x => x.id === id); if (mm) mm.read = mm.msgs.length; });
      bar.classList.toggle('sp-hidden', !!m.ended);
      list.replaceChildren(
        ...nn(
          h('div', { class: 'sp-dt-chathead' }, face(p.nick, 64), h('b', null, `${p.nick} · ${p.age}`), h('small', null, p.bio || p.tags.join('、')), h('small', null, '你们都是匿名的。别急着给联系方式和地址。')),
          ...m.msgs.map(x => h('div', { class: `sp-dt-msg sp-${x.who}` }, x.text)),
          busy ? h('div', { class: 'sp-dt-msg sp-them sp-typing' }, '…') : null,
          m.ended ? h('div', { class: 'sp-dt-ended' }, m.ended === 'them' ? '对方取消了配对' : '你取消了配对') : null,
        ),
      );
      list.scrollTop = list.scrollHeight;
    };
    render();
    return { el, update: render };
  };
}
