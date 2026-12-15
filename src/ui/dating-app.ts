import { menuAt } from './menu.ts';
import { openShare } from './chat-view.ts';
import { chatTimeLabel, storyNow } from '../core/clock.ts';
import { ask } from './confirm.ts';
import { appTitle } from './apps.ts';
/** 约会 App：匿名资料、刷卡片（左滑跳过 / 右滑喜欢 / 超级喜欢）、配对后聊天 */
import { matchMeet, matchMet } from '../core/dating-story.ts';
import { datingPool, LOOKING, meetRelation, type DatingMe, type DatingProfile, type Gender, type Want } from '../core/dating.ts';
import { imageUrl } from './assets.ts';
import { avatarColor, h, icon, longPress } from './dom.ts';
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
  const el = h('div', { class: 'sp-app-screen sp-dt-screen' }, nav(phone, appTitle('dating')), seg, body);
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
            return longPress(h('button', { class: `sp-dt-row${m.msgs.length > m.read ? ' sp-unread' : ''}`, onclick: () => pane.push(chatView(m.id)) }, face(p.nick, 46), h('span', { class: 'sp-dt-row-t' }, h('b', null, p.nick), h('small', null, m.ended ? (m.ended === 'them' ? '对方取消了配对' : '你取消了配对') : app.datingBusy.has(m.id) ? '正在输入…' : `${last.who === 'me' ? '你：' : ''}${last.text}`))), el => menuAt(phone, el, [{ label: '聊天', glyph: 'chat', run: () => pane.push(chatView(m.id)) }, { label: '删除', glyph: 'trash', danger: true, run: async () => (await ask(m.ended ? '删除这段聊天？' : '取消配对并删除这段聊天？')) && void app.datingSet(d => { d.matches = d.matches.filter(x => x.id !== m.id); }) }]));
          }),
          !live.length ? h('div', { class: 'sp-empty' }, '还没有配对，去右滑几个') : null,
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
          h('p', null, '看看附近还有谁。'),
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
  const photos = p.photos?.length ? p.photos : p.look ? [p.look] : [];
  let at = 0;
  const look = h('span', { class: 'sp-dt-look' }, icon('photo', 12), photos[0] ?? '');
  const dots = h('span', { class: 'sp-dt-dots' }, photos.length > 1 ? photos.map((_, i) => h('i', { class: i === 0 ? 'sp-on' : '' })) : null);
  // 点照片左右两边换下一张（和 Tinder 一样）
  const flip = (e: MouseEvent) => {
    if (photos.length < 2) return;
    const r = photo.getBoundingClientRect();
    at = (at + (e.clientX > r.left + r.width / 2 ? 1 : photos.length - 1)) % photos.length;
    look.lastChild!.textContent = photos[at]!;
    [...dots.children].forEach((d, i) => d.classList.toggle('sp-on', i === at));
  };
  const photo = h(
      'div',
      { class: 'sp-dt-photo', style: { background: `linear-gradient(160deg, ${avatarColor(p.nick)}, ${avatarColor(`${p.nick}~`)})` } },
      dots,
      h('span', { class: 'sp-dt-initial' }, [...p.nick][0] ?? '?'),
      photos.length ? look : null,
      p.wants ? h('span', { class: 'sp-dt-wants' }, p.wants) : null,
      h('i', { class: 'sp-dt-stamp sp-yes' }, '喜欢'),
      h('i', { class: 'sp-dt-stamp sp-no' }, '跳过'),
    );
  const c = h(
    'div',
    { class: `sp-dt-card${top ? ' sp-top' : ''}` },
    photo,
    h(
      'div',
      { class: 'sp-dt-info' },
      h('div', { class: 'sp-dt-name' }, h('b', null, p.nick), h('span', null, [p.age, GENDER[p.gender], p.height ? `${p.height}cm` : '', p.sign].filter(Boolean).join(' · ')), h('small', null, `${p.dist < 1 ? '1 公里内' : `${Math.round(p.dist)} 公里`}`)),
      p.bio ? h('p', { class: 'sp-dt-bio' }, p.bio) : null,
      p.tags.length ? h('div', { class: 'sp-dt-tags' }, p.tags.map(t => h('span', null, t))) : null,
      ...p.prompts.map(x => h('div', { class: 'sp-dt-qa' }, h('small', null, x.q), h('div', null, x.a))),
    ),
  );
  // 卡片拖动时指针被卡片接管，点击落在卡片上：按位置判断是不是点了照片
  c.addEventListener('click', e => {
    const r = photo.getBoundingClientRect();
    if (e.clientY >= r.top && e.clientY <= r.bottom && !c.style.transform) flip(e);
  });
  return c;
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
  const nick = h('input', { class: 'sp-field', placeholder: '网名', value: me?.nick ?? '' }) as HTMLInputElement;
  const age = h('input', { class: 'sp-field', type: 'number', min: 18, max: 80, placeholder: '年龄（18 岁以上）', value: me ? String(me.age) : '' }) as HTMLInputElement;
  const bio = h('textarea', { class: 'sp-field', rows: 3, placeholder: '简介，可以空着' }) as HTMLTextAreaElement;
  bio.value = me?.bio ?? '';
  const tags = h('input', { class: 'sp-field', placeholder: '标签：夜猫子、健身、狗派', value: me?.tags.join('、') ?? '' }) as HTMLInputElement;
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
    if (!(a >= 18 && a <= 80)) return phone.toast('只给 18 岁以上的人用');
    const s = app.state;
    if (s && Object.values(s.people).some(p => p.name === n)) return phone.toast('网名别用真名');
    await app.datingSet(d => (d.me = { nick: n.slice(0, 20), age: a, gender, want, looking, bio: bio.value.trim().slice(0, 200), tags: tags.value.split(/[,，、\s]+/).map(x => x.trim()).filter(Boolean).slice(0, 8), ...(photo ? { photo } : {}) }));
    phone.toast(me ? '已保存' : '好了，开始刷吧');
    done();
  };
  const known = app.state?.dating?.known ?? false;
  return h(
    'div',
    { class: 'sp-form sp-dt-setup' },
    ...nn(
      me ? null : h('div', { class: 'sp-dt-hello' }, icon('flame', 34), h('b', null, '匿名约会'), h('p', null, '附近的人，看对眼就聊，聊对了就约。大家都匿名。')),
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
            h('label', { class: 'sp-check-row' }, h('input', { type: 'checkbox', class: 'sp-check', checked: known, onchange: (e: Event) => void app.datingSet(d => (d.known = (e.target as HTMLInputElement).checked)) }), '剧情里的人也可能在用'),
            (() => {
              const s0 = app.state;
              if (!s0) return null;
              const pool = datingPool(s0);
              const last = s0.dating?.lastCandidate;
              return h(
                'p',
                { class: 'sp-hint sp-wrap' },
                '认识的人会用匿名资料出现（你认不出 TA，TA 也认不出你）；不认识的人就是普通网友。偶尔才会遇到，而且要按 TA 的性格、和你的关系、剧情判断会不会在这里，不合适就不会出现。人物资料 → 手机上的样子 → 约会软件 可以单独设“会用 / 不会出现”。',
                pool.length === 1 ? `\n现在只有 1 个人（${s0.people[pool[0]!]?.name ?? ''}）可能出现：打开的话遇到的基本就是 TA。` : pool.length ? `\n现在有 ${pool.length} 个人可能出现。` : '\n现在没有可能出现的人（都出现过了，或者都设了“不会出现”）。',
                last ? `\n上次考虑了 ${s0.people[last.pid]?.name ?? ''}：${last.fits ? '出现了' : '没出现'}${last.why ? `（${last.why}）` : ''}` : '',
              );
            })(),
            h('button', { class: 'sp-cell', onclick: async () => { if (!(await ask('把看过没配对的人清掉，重新刷？聊天不受影响。'))) return; await app.datingSet(d => { const keep = new Set(d.matches.map(m => m.id)); d.profiles = d.profiles.filter(p => keep.has(p.id)); }); phone.toast('清好了，去发现里刷新'); } }, '清掉看过的人，重新刷'),
            h('button', { class: 'sp-cell', onclick: async () => { if (!(await ask('删除已经取消配对的聊天？'))) return; await app.datingSet(d => { const gone = new Set(d.matches.filter(m => m.ended).map(m => m.id)); d.matches = d.matches.filter(m => !gone.has(m.id)); d.profiles = d.profiles.filter(p => !gone.has(p.id) || !p.swiped); }); phone.toast('删好了'); } }, '删除取消配对的聊天'),
            h('button', { class: 'sp-cell sp-danger', onclick: async () => { if (!(await ask('清空心动里的资料、卡片和聊天？'))) return; await app.datingSet(d => { delete d.me; d.profiles = []; d.matches = []; }); done(); } }, '清空约会记录'),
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
    const unmatch = async () => {
      if (!(await ask('取消配对？之后就不能再聊了'))) return;
      await app.datingSet(d => {
        const m = d.matches.find(x => x.id === id);
        if (m) m.ended = 'me';
      });
    };
    /** 交换微信：变成消息里的联系人（背后是熟人的话，这一下就知道是谁了） */
    const toContact = async () => {
      if (!(await ask('和 TA 交换微信？之后 TA 会出现在消息的通讯录里。', { ok: '交换', danger: false }))) return;
      const r = await app.datingToContact(id);
      if (!r.ok) return phone.toast(r.reason ?? '没加上');
      phone.toast(r.reveal ? `加上了……原来是${r.reveal}？` : '加上了，在消息里能找到 TA');
    };
    /** 截图发给朋友问“这人怎么样”：发出去就等于告诉 TA 你在用约会软件 */
    const shareProfile = async () => {
      const p = app.state?.dating?.profiles.find(x => x.id === id);
      const m = app.state?.dating?.matches.find(x => x.id === id);
      if (!p) return;
      if (!(await ask('把这个人的资料截图发给朋友？\n收到的人会知道你在用约会软件。只会发资料和你选的几句聊天，对方的真实身份（如果是熟人）不会因为截图就被认出来。', { ok: '选择发给谁', danger: false }))) return;
      const chat = (m?.msgs ?? []).slice(-4).map(x => `${x.who === 'me' ? '我' : p.nick}：${x.text}`);
      openShare(phone, { source: 'dating', title: `${p.nick} · ${p.age}`, desc: [p.wants ? `来找：${p.wants}` : '', p.bio, p.tags.length ? `标签：${p.tags.join('、')}` : '', p.look ? `照片：${p.look}` : '', chat.length ? `聊天截图：\n${chat.join('\n')}` : ''].filter(Boolean).join('\n') });
    };
    const menu: HTMLButtonElement = h('button', { class: 'sp-nav-btn', 'aria-label': '更多', title: '更多', onclick: () => menuAt(phone, menu, [{ label: '交换微信', glyph: 'userplus', run: () => void toContact() }, { label: '截图问朋友', glyph: 'share', run: () => void shareProfile() }, { label: '取消配对', glyph: 'close', danger: true, run: () => void unmatch() }]) }, icon('more')) as HTMLButtonElement;
    const el = h('div', { class: 'sp-app-screen sp-dt-chatscreen' }, nav(phone, p0?.nick ?? '聊天', menu), list, bar);
    let sig = '';
    const render = () => {
      const d = app.state?.dating;
      const m = d?.matches.find(x => x.id === id);
      const p = d?.profiles.find(x => x.id === id);
      if (!m || !p) return list.replaceChildren(h('div', { class: 'sp-empty' }, '这个配对不在了'));
      const busy = app.datingBusy.has(id);
      const nowM = storyNow(app.state!, app.chat()).minutes;
      const meet = matchMeet(app.state!, app.chat(), m);
      const met = matchMet(app.state!, app.chat(), m);
      const next = JSON.stringify([m.msgs.length, m.ended, busy, meet, met, Math.floor(nowM / 10)]);
      if (next === sig) return;
      sig = next;
      if (m.msgs.length > m.read) void app.datingSet(dd => { const mm = dd.matches.find(x => x.id === id); if (mm) mm.read = mm.msgs.length; });
      bar.classList.toggle('sp-hidden', !!m.ended);
      list.replaceChildren(
        ...nn(
          h('div', { class: 'sp-dt-chathead' }, face(p.nick, 64), h('b', null, `${p.nick} · ${p.age}`), h('small', null, [p.wants ? `来找：${p.wants}` : '', p.bio || p.tags.join('、')].filter(Boolean).join(' · '))),
          ...m.msgs.flatMap((x, i) => {
            // 隔了一小时以上（剧情时间）显示一次时间
            const prev = m.msgs[i - 1];
            const gap = x.st !== undefined && (prev?.st === undefined || x.st - prev.st >= 60);
            return [gap ? h('div', { class: 'sp-dt-time' }, chatTimeLabel(x.st!, nowM)) : null, h('div', { class: `sp-dt-msg sp-${x.who}` }, x.text)].filter((n): n is HTMLDivElement => !!n);
          }),
          meet ? h('div', { class: 'sp-dt-meet' }, icon('calendar', 14), ` 约好了：${meet.t !== undefined ? meetRelation(meet.t, nowM) : meet.when} · ${meet.where}${meet.at === m.meet?.at ? '' : ' · 正文里'}`) : null,
          met ? h('div', { class: 'sp-dt-meet' }, icon('heart', 14), ` 正文里你们已经见过面了${p.person && app.state?.people[p.person] ? `（是${app.state.people[p.person]!.name}）` : ''}`) : null,
          phone.settings.airplane && !m.ended && !busy && m.msgs.at(-1)?.who === 'me' ? h('button', { class: 'sp-btn-small sp-dt-askreply', onclick: () => void app.datingReply(id) }, '飞行模式中 · 让 TA 回复') : null,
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
