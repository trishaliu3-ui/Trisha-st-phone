import { menuAt } from './menu.ts';
import { ask } from './confirm.ts';
import { deleteChooser } from './delete-menu.ts';
import { createSelector } from './multi-select.ts';
import { appTitle } from './apps.ts';
/** 电话 App：最近通话、通讯录、语音信箱，以及通话界面（打出去 / 打进来） */
import { chatTimeLabel } from '../core/clock.ts';
import { cleanSpoken, fmtSecs, RING_MS, type CallKind, type CallLine, type CallRecord, type CallResult, type IncomingCall } from '../core/calls.ts';
import { displayName } from '../core/views.ts';
import { h, icon, longPress } from './dom.ts';
import { WIDE, type Phone, type View, type ViewFactory } from './phone.ts';
import { nav, nn, pav } from './social-views.ts';
import { split } from './split.ts';
import { startRingtone } from './ringtone.ts';
import { player } from './music-store.ts';
import { ringAllowed } from '../core/audio-focus.ts';

type Tab = 'recent' | 'contacts' | 'voicemail';

const RESULT_LABEL: Record<CallResult, string> = { done: '', missed: '未接', declined: '已拒接', cancelled: '已取消', unreachable: '未打通' };

function resultText(c: CallRecord): string {
  if (c.result === 'done') return c.secs ? fmtSecs(c.secs) : '已通话';
  if (c.caller === 'user') return c.result === 'missed' ? '对方未接' : c.result === 'declined' ? '对方已拒接' : RESULT_LABEL[c.result];
  return c.result === 'declined' ? '你拒接了' : RESULT_LABEL[c.result];
}

export function callsApp(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let tab: Tab = 'recent';
  const seg = h('div', { class: 'sp-sq-seg sp-cal-seg' });
  const body = h('div', { class: 'sp-app-body sp-cl' });
  const side = wide ? split(phone, pane, () => h('div', { class: 'sp-empty' }, '选一条通话记录')) : null;
  const open = (f: ViewFactory) => (side ? side.open(f, { replace: true }) : void pane.push(f));
  const master = h('div', { class: 'sp-master' }, nav(phone, appTitle('phone')), seg, body);
  const el = h('div', { class: `sp-app-screen${wide ? ' sp-two-col' : ''}` }, master, side?.el ?? null);
  /** 现在列表里显示的通话（通讯录那页没有） */
  const shown = (): CallRecord[] => {
    const s = app.state;
    if (!s || tab === 'contacts') return [];
    const hidden = new Set(s.callHidden ?? []);
    const calls = app.calls().calls.filter(c => !hidden.has(c.id));
    return tab === 'voicemail' ? calls.filter(c => c.voicemail && c.voicemail.who === 'them') : calls;
  };
  const specOf = (c: CallRecord) => ({ eventId: c.id, what: c.fromStory ? '这条通话记录（正文里写到的）' : '这条通话记录' });
  const sel = createSelector({
    phone,
    root: el,
    order: () => shown().map(c => c.id),
    specOf: id => {
      const c = shown().find(x => x.id === id);
      return c ? specOf(c) : null;
    },
    onChange: () => render(),
    hide: () => [seg],
  });
  master.append(sel.bar);
  const callBtns = (pid: string) =>
    h(
      'span',
      { class: 'sp-cl-btns' },
      h('button', { class: 'sp-cl-dial', 'aria-label': '语音通话', title: '语音通话', onclick: (e: Event) => (e.stopPropagation(), placeCall(phone, pid, 'voice')) }, icon('phone', 17)),
      h('button', { class: 'sp-cl-dial', 'aria-label': '视频通话', title: '视频通话', onclick: (e: Event) => (e.stopPropagation(), placeCall(phone, pid, 'video')) }, icon('video', 17)),
    );
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    app.markCallsSeen();
    const hidden = new Set(s.callHidden ?? []);
    const { calls: all, now } = app.calls();
    const calls = all.filter(c => !hidden.has(c.id));
    const vms = calls.filter(c => c.voicemail && c.voicemail.who === 'them');
    seg.replaceChildren(
      h('button', { class: tab === 'recent' ? 'sp-on' : '', onclick: () => ((tab = 'recent'), render()) }, '最近通话'),
      h('button', { class: tab === 'contacts' ? 'sp-on' : '', onclick: () => ((tab = 'contacts'), render()) }, '通讯录'),
      h('button', { class: tab === 'voicemail' ? 'sp-on' : '', onclick: () => ((tab = 'voicemail'), render()) }, `留言${vms.length ? ` · ${vms.length}` : ''}`),
    );
    const row = (c: CallRecord) => {
      const missed = c.caller !== 'user' && c.result !== 'done';
      return h(
        'li',
        null,
        sel.mark(longPress(h(
          'button',
          { class: `sp-cl-row${missed ? ' sp-cl-missed' : ''}`, onclick: () => open(callDetailView(c.id)) },
          pav(s, c.with, 40),
          h(
            'span',
            { class: 'sp-cl-main' },
            h('b', null, displayName(s, c.with), c.fromStory ? h('span', { class: 'sp-story-tag', title: '正文里写到的通话，手机里也记上了；不对的话长按 → 删除，选“当没发生过”' }, '正文里') : null),
            h('small', null, icon(c.caller === 'user' ? 'callout' : 'callin', 12), icon(c.kind === 'video' ? 'video' : 'phone', 12), resultText(c), c.voicemail ? ' · 有留言' : '', c.summary ? ` · ${c.summary}` : ''),
          ),
          h('time', null, chatTimeLabel(c.at, now)),
          callBtns(c.with),
        ), el => sel.press(c.id, () => menuAt(phone, el, [{ label: '详情', glyph: 'phone', run: () => open(callDetailView(c.id)) }, ...sel.menuItems(c.id), { label: '删除', glyph: 'trash', danger: true, run: () => void deleteChooser(phone, specOf(c)) }]))), c.id),
      );
    };
    if (tab === 'contacts') {
      const people = Object.values(s.people).filter(p => s.contacts[p.id] && !p.status);
      body.replaceChildren(
        people.length
          ? h('ul', { class: 'sp-cl-list' }, people.map(p => h('li', null, h('div', { class: 'sp-cl-row' }, pav(s, p.id, 40), h('span', { class: 'sp-cl-main' }, h('b', null, displayName(s, p.id)), h('small', null, s.contacts[p.id]?.blocked ? '已拉黑' : p.signature ?? '')), callBtns(p.id)))))
          : h('div', { class: 'sp-empty' }, '还没有联系人。在“消息”里添加联系人后就能打电话。'),
      );
      return;
    }
    const list = tab === 'voicemail' ? vms : calls;
    body.replaceChildren(
      list.length
        ? h('ul', { class: 'sp-cl-list' }, list.map(row), tab === 'recent' ? h('li', null, h('button', { class: 'sp-cl-clear', onclick: async () => (await ask('清空最近通话？剧情里的通话不受影响。')) && void app.hideCalls(list.map(c => c.id)) }, '清空最近通话')) : null)
        : h('div', { class: 'sp-empty' }, tab === 'voicemail' ? '没有留言。没接到的来电，对方留了话会在这里。' : '还没有通话记录。在“通讯录”里点电话或视频图标拨出。'),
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

export function callDetailView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-cl-detail' });
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '通话详情'), body);
    const render = () => {
      const s = app.state;
      if (!s) return;
      const c = app.calls().calls.find(x => x.id === id);
      if (!c) return body.replaceChildren(h('div', { class: 'sp-empty' }, '这条记录已失效（剧情回退了）'));
      const name = displayName(s, c.with);
      body.replaceChildren(
        ...nn(
          h('div', { class: 'sp-cl-head' }, pav(s, c.with, 72), h('b', null, name), h('small', null, `${c.caller === 'user' ? '呼出' : '呼入'}${c.kind === 'video' ? '视频' : '语音'}通话 · ${resultText(c)}`, c.fromStory ? h('span', { class: 'sp-story-tag' }, '正文里') : null)),
          h(
            'div',
            { class: 'sp-api-row sp-cl-actions' },
            h('button', { class: 'sp-btn-primary', onclick: () => placeCall(phone, c.with, 'voice') }, icon('phone', 15), ' 语音'),
            h('button', { class: 'sp-btn-plain', onclick: () => placeCall(phone, c.with, 'video') }, icon('video', 15), ' 视频'),
          ),
          c.voicemail ? h('div', { class: 'sp-cl-vm' }, h('div', { class: 'sp-label' }, icon('voicemail', 14), c.voicemail.who === 'user' ? ' 你的留言' : ` ${name}的留言`), h('p', null, c.voicemail.text)) : null,
          c.summary ? h('p', { class: 'sp-hint' }, c.summary) : null,
          c.lines.length ? h('div', { class: 'sp-section-title' }, '通话内容') : null,
          c.lines.length ? h('div', { class: 'sp-call-log sp-cl-transcript' }, c.lines.map(l => h('div', { class: `sp-call-line sp-call-${l.who}` }, l.text))) : null,
        ),
      );
    };
    render();
    return { el, update: render };
  };
}

// ---------- 通话界面 ----------

let active: { el: HTMLElement; ringId?: string } | null = null;

export function inCall(): boolean {
  return !!active;
}

export function placeCall(phone: Phone, pid: string, kind: CallKind): void {
  if (active) return phone.toast('正在通话中');
  callScreen(phone, { with: pid, kind, caller: 'user' });
}

/** 来电监听：有人打来时弹出来电界面；响过没接的记成未接 */
export function installCallWatcher(phone: Phone): () => void {
  const app = phone.app;
  const shown = new Set<string>();
  const check = () => {
    if (!app.state) return;
    const { ringing, expired } = app.calls();
    if (expired.length) void app.expireRings();
    if (!ringing || shown.has(ringing.ringId) || active) return;
    shown.add(ringing.ringId);
    if (!app.claimRing(ringing.ringId)) return;
    // 收起时：callScreen 里弹来电卡片（接听 / 拒绝），不再弹普通横幅
    callScreen(phone, { with: ringing.from, kind: ringing.kind, caller: ringing.from, ring: ringing });
  };
  const off = app.onChange(check);
  const timer = setInterval(check, 5000);
  check();
  return () => {
    off();
    clearInterval(timer);
  };
}

interface CallOpts {
  with: string;
  kind: CallKind;
  caller: string;
  ring?: IncomingCall;
}

type Phase = 'dialing' | 'incoming' | 'connected' | 'noanswer' | 'ended';

function callScreen(phone: Phone, o: CallOpts): void {
  const app = phone.app;
  const s = app.state;
  if (!s) return;
  const name = displayName(s, o.with);
  let phase: Phase = o.ring ? 'incoming' : 'dialing';
  const lines: CallLine[] = [];
  let secs = 0;
  let startedAt = 0;
  let muted = false;
  let speaker = false;
  let camOff = false;
  let busy = false;
  let closed = false;
  let lastErr = '';
  let sound = '';
  let view = '';
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, f: () => void) => timers.push(setTimeout(() => !closed && f(), ms));

  const status = h('div', { class: 'sp-call-status' });
  const caption = h('div', { class: 'sp-call-caption' });
  const log = h('div', { class: 'sp-call-log' });
  const input = h('textarea', { class: 'sp-field sp-call-input', rows: 1, placeholder: '说点什么……（回车发送）' }) as HTMLTextAreaElement;
  const vmInput = h('textarea', { class: 'sp-field sp-call-input', rows: 2, placeholder: '留言（可选）：对方看到未接来电时会听到' }) as HTMLTextAreaElement;
  const bar = h('div', { class: 'sp-call-bar' });
  const ctrls = h('div', { class: 'sp-call-ctrls' });
  const el = h(
    'div',
    { class: 'sp-call', dataset: { kind: o.kind, phase }, role: 'dialog', 'aria-label': `${o.kind === 'video' ? '视频' : '语音'}通话：${name}` },
    h('div', { class: 'sp-call-bg' }, pav(s, o.with, 200)),
    h(
      'div',
      { class: 'sp-call-inner' },
      h('div', { class: 'sp-call-top' }, h('div', { class: 'sp-call-av' }, pav(s, o.with, o.kind === 'video' ? 56 : 96)), h('div', { class: 'sp-call-name' }, name), status),
      o.kind === 'video' ? h('div', { class: 'sp-call-self' }) : null,
      caption,
      log,
      bar,
      ctrls,
    ),
  );
  const selfTile = el.querySelector<HTMLElement>('.sp-call-self');
  active = { el, ...(o.ring ? { ringId: o.ring.ringId } : {}) };
  phone.overlay(el);

  // 灵动岛（4b.1）：通话界面可以收起来，顶部胶囊显示通话时长，点一下回来
  const minimized = () => el.classList.contains('sp-call-hidden');
  const report = () => {
    const live = !closed && (phase === 'dialing' || phase === 'connected' || phase === 'noanswer');
    phone.setCallLive(live ? { name, video: o.kind === 'video', since: phase === 'connected' ? startedAt : null, shown: !minimized(), restore: () => restore() } : null);
  };
  const restore = () => {
    el.classList.remove('sp-call-hidden');
    if (!phone.visible) phone.show();
    report();
  };
  const minimize = () => {
    el.classList.add('sp-call-hidden');
    report();
  };
  el.prepend(h('button', { class: 'sp-call-min', title: '收起通话：通话不挂断，点顶上的小胶囊回来', 'aria-label': '收起通话', onclick: minimize }, icon('chevron', 18)));

  // 打进来时：响铃、小图标跟着响；收起着就弹来电卡片，能直接接、挂
  let stopRing: () => void = () => {};
  let closeCard: () => void = () => {};
  const quiet = () => {
    stopRing();
    closeCard();
    stopRing = closeCard = () => {};
    phone.setRinging(null);
  };
  // 音乐打断（4b.4）：响铃、接通、打出去时先停歌；电话结束后，是电话停的就接着放
  let holding = false;
  const grab = () => {
    if (holding) return;
    holding = true;
    player.holdForCall();
  };
  const letGo = () => {
    if (!holding) return;
    holding = false;
    player.releaseCall();
  };
  const setPhase = (p: Phase) => {
    phase = p;
    el.dataset.phase = p;
    if (p !== 'incoming') quiet();
    if (p === 'dialing' || p === 'connected') grab();
    if (p === 'ended') letGo();
    // 通话结束时界面在收起状态：拿回来给你看结果
    if (p === 'ended' && minimized()) {
      el.classList.remove('sp-call-hidden');
      phone.toast(`和${name}的通话结束了`);
    }
    draw();
    report();
  };
  const tick = setInterval(() => {
    if (phase === 'connected') {
      secs = Math.round((Date.now() - startedAt) / 1000);
      status.textContent = fmtSecs(secs);
    }
  }, 500);

  const close = (ms = 1400) => {
    if (phase !== 'ended') setPhase('ended');
    later(ms, () => {
      closed = true;
      letGo();
      clearInterval(tick);
      for (const t of timers) clearTimeout(t);
      el.classList.add('sp-call-out');
      setTimeout(() => el.remove(), 260);
      active = null;
      report();
    });
  };

  const addLine = (l: CallLine) => {
    lines.push(l);
    log.append(h('div', { class: `sp-call-line sp-call-${l.who}` }, l.text));
    log.scrollTop = log.scrollHeight;
  };
  /** 对方说的几句：一句一句出来，像在说话 */
  const speak = async (said: string[]) => {
    for (const t of said) {
      if (closed || phase !== 'connected') return;
      const dots = h('div', { class: 'sp-call-line sp-call-them sp-call-typing' }, '…');
      log.append(dots);
      log.scrollTop = log.scrollHeight;
      await new Promise(r => setTimeout(r, Math.min(2400, 500 + t.length * 55)));
      dots.remove();
      if (closed || phase !== 'connected') return;
      addLine({ who: 'them', text: t });
    }
  };
  const takeExtras = (j: Record<string, unknown>) => {
    sound = cleanSpoken(String(j.sound ?? ''));
    if (o.kind === 'video') view = String(j.view ?? '').trim().slice(0, 120) || view;
    caption.replaceChildren(...nn(view ? h('div', { class: 'sp-call-view' }, icon('video', 12), view) : null, sound ? h('div', { class: 'sp-call-sound' }, sound) : null));
  };
  const saidOf = (j: Record<string, unknown>) => {
    const raw = Array.isArray(j.lines) ? j.lines : j.line ? [j.line] : j.text ? [j.text] : [];
    return raw.map(x => cleanSpoken(String(x ?? ''))).filter(Boolean).slice(0, 4);
  };

  const finish = async (result: CallResult, extra: { voicemail?: { who: 'user' | 'them'; text: string }; after?: string } = {}) => {
    if (phase === 'ended') return;
    setPhase('ended');
    status.textContent = result === 'done' ? `通话结束 ${fmtSecs(secs)}` : result === 'cancelled' ? '已取消' : status.textContent;
    const r = await app.logCall({ caller: o.caller, with: o.with, kind: o.kind, result, secs, lines, ...(o.ring ? { ring: o.ring.ringId } : {}), ...extra });
    if (!r.ok) phone.toast(r.reason);
    close();
  };

  const connect = (first: string[], j: Record<string, unknown> = {}) => {
    startedAt = Date.now();
    el.classList.remove('sp-call-hidden');
    setPhase('connected');
    status.textContent = '00:00';
    takeExtras(j);
    void speak(first);
  };

  const talk = async () => {
    if (busy || phase !== 'connected') return;
    busy = true;
    lastErr = '';
    draw();
    const j = await app.callAsk({ with: o.with, kind: o.kind, phase: 'talk', caller: o.caller, lines, userCamOff: camOff });
    busy = false;
    if (closed || phase !== 'connected') return;
    if (typeof j === 'string') {
      lastErr = j;
      return draw();
    }
    takeExtras(j);
    draw();
    await speak(saidOf(j));
    if (j.end === true && phase === 'connected') {
      status.textContent = '对方挂断了';
      later(900, () => void finish('done'));
    }
  };

  const sendLine = (t: string) => {
    const text = t.trim().slice(0, 300);
    if (!text || phase !== 'connected') return;
    if (muted) return phone.toast('你开了静音，对方听不到');
    addLine({ who: 'user', text });
    input.value = '';
    void talk();
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendLine(input.value);
    }
  });

  const btn = (label: string, glyph: Parameters<typeof icon>[0], on: boolean, f: () => void, cls = '') => h('button', { class: `sp-call-btn${on ? ' sp-on' : ''}${cls ? ` ${cls}` : ''}`, 'aria-label': label, onclick: f }, h('span', null, icon(glyph, 24)), h('small', null, label));
  const hang = (label = '挂断') => btn(label, 'phone', false, () => hangUp(), 'sp-call-hang');

  const hangUp = () => {
    if (phase === 'connected') return void finish('done');
    if (phase === 'dialing') return void finish('cancelled');
    if (phase === 'noanswer') return void finish('missed', vmInput.value.trim() ? { voicemail: { who: 'user', text: vmInput.value.trim() } } : {});
    if (phase === 'incoming') return void finish('declined', o.ring?.voicemail ? { voicemail: { who: 'them', text: o.ring.voicemail } } : {});
  };

  function draw(): void {
    if (selfTile) selfTile.replaceChildren(camOff ? h('small', null, '摄像头已关') : pav(s!, 'user', 56));
    if (phase === 'incoming') {
      status.textContent = o.kind === 'video' ? '邀请你视频通话…' : '来电…';
      bar.replaceChildren();
      ctrls.replaceChildren(btn('拒绝', 'phone', false, () => hangUp(), 'sp-call-hang'), btn('接听', o.kind === 'video' ? 'video' : 'phone', false, () => connect([o.ring!.open]), 'sp-call-accept'));
      return;
    }
    if (phase === 'dialing') {
      bar.replaceChildren();
      ctrls.replaceChildren(btn('静音', 'micoff', muted, () => ((muted = !muted), draw())), hang('取消'), btn(o.kind === 'video' ? '摄像头' : '扬声器', o.kind === 'video' ? 'camera' : 'speaker', o.kind === 'video' ? !camOff : speaker, () => (o.kind === 'video' ? (camOff = !camOff) : (speaker = !speaker), draw())));
      return;
    }
    if (phase === 'noanswer') {
      bar.replaceChildren(vmInput);
      ctrls.replaceChildren(btn('留言并挂断', 'voicemail', false, () => hangUp(), 'sp-call-accept'), btn('直接挂断', 'phone', false, () => ((vmInput.value = ''), hangUp()), 'sp-call-hang'));
      return;
    }
    if (phase === 'ended') {
      bar.replaceChildren();
      ctrls.replaceChildren();
      return;
    }
    // 通话中
    bar.replaceChildren(
      ...nn(
        lastErr ? h('div', { class: 'sp-call-err' }, lastErr, h('button', { class: 'sp-mini-btn', onclick: () => void talk() }, '重试')) : null,
        busy ? h('div', { class: 'sp-call-wait' }, `${name}正在说…`) : null,
        h('div', { class: 'sp-call-quick' }, ['嗯', '……', '你说', '等一下'].map(q => h('button', { class: 'sp-chip', onclick: () => sendLine(q) }, q))),
        h('div', { class: 'sp-call-say' }, input, h('button', { class: 'sp-call-send', 'aria-label': '说', onclick: () => sendLine(input.value) }, icon('send', 18))),
      ),
    );
    ctrls.replaceChildren(
      btn(muted ? '取消静音' : '静音', 'micoff', muted, () => ((muted = !muted), draw())),
      o.kind === 'video' ? btn(camOff ? '开摄像头' : '关摄像头', 'camera', !camOff, () => ((camOff = !camOff), draw())) : btn('扬声器', 'speaker', speaker, () => ((speaker = !speaker), draw())),
      hang(),
    );
  }
  draw();
  report();

  // ---------- 打进来：响一阵，没接就算未接 ----------
  if (o.ring) {
    phone.setRinging({ name, video: o.kind === 'video' });
    // 勿扰、静音时不响铃，歌也照放（接起来才停）
    if (ringAllowed(phone.settings)) {
      grab();
      stopRing = startRingtone();
    }
    closeCard = phone.outerCall({ name, video: o.kind === 'video', avatar: pav(s, o.with, 40), onAccept: () => connect([o.ring!.open]), onDecline: () => hangUp() });
    const left = Math.max(3000, RING_MS - (Date.now() - o.ring.createdAt));
    later(left, () => {
      if (phase !== 'incoming') return;
      status.textContent = '未接来电';
      void finish('missed', o.ring!.voicemail ? { voicemail: { who: 'them', text: o.ring!.voicemail } } : {});
      const root = phone.appRoot?.('phone');
      phone.notify(name, o.ring!.voicemail ? `未接来电 · 留言：${o.ring!.voicemail}` : '未接来电', () => void (root && phone.openApp('phone', root)), appTitle('phone'));
    });
    return;
  }

  // ---------- 打出去 ----------
  grab();
  const block = app.callBlocker(o.with);
  if (block) {
    status.textContent = block;
    if (s.people[o.with] && s.contacts[o.with] && !s.contacts[o.with]!.blocked) later(1800, () => void finish('unreachable'));
    else close(1800);
    return;
  }
  status.textContent = o.kind === 'video' ? '正在等待对方接受邀请…' : '正在呼叫…';
  const t0 = Date.now();
  void app.callAsk({ with: o.with, kind: o.kind, phase: 'pickup', caller: 'user', lines: [], userCamOff: camOff }).then(j => {
    if (closed || phase !== 'dialing') return;
    // 至少响几声再有结果
    const wait = Math.max(0, 2500 + Math.random() * 2500 - (Date.now() - t0));
    later(wait, () => {
      if (phase !== 'dialing') return;
      if (typeof j === 'string') {
        status.textContent = `呼叫失败：${j}`;
        return close(2200);
      }
      const answer = String(j.answer ?? '').toLowerCase();
      if (answer === 'yes') return connect(saidOf(j).length ? saidOf(j) : ['喂？'], j);
      if (answer === 'decline') {
        status.textContent = '对方已挂断';
        return void finish('declined', { after: String(j.after ?? '') });
      }
      // 没人接：再响一会儿，然后可以留言
      later(2500 + Math.random() * 2500, () => {
        if (phase !== 'dialing') return;
        status.textContent = '无人接听';
        setPhase('noanswer');
      });
    });
  });
}
