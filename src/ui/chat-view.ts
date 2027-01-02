/**
 * 会话页（私聊 / 群聊）：气泡、长按菜单、表情、语音、位置、红包、转账卡片、拍一拍。
 */
import { ask, choose } from './confirm.ts';
import { deleteChooser } from './delete-menu.ts';
import { downloadConvText } from './chat-export.ts';
import { createSelector, type Selector } from './multi-select.ts';
import { stickerStoreView } from './sticker-store.ts';
import { newId } from '../core/archive.ts';
import { dmConvId, strangerThread } from '../core/apply.ts';
import { formatMoney, groupConvId, groupStates, walletState } from '../core/social.ts';
import { convList, convMessages, displayName, isPlainMessage, strangerTitle, type DisplayMessage } from '../core/views.ts';
import { grabBlocker, redPacketStates, SHARE_SOURCES } from '../core/wechat.ts';
import { chatTimeLabel, dmReadState, timeline } from '../core/clock.ts';
import { LIVE_MINUTES, liveLabel, liveShares, liveState } from '../core/live-loc.ts';
import { personStatus } from '../core/rhythm.ts';
import { chainAppend, parseChain, parsePoll, pollTally } from '../core/group-life.ts';
import { insertMention, noticeShort } from '../core/group-extra.ts';
import { luckiest } from '../core/money-extra.ts';
import { REACTIONS, reactionChips, reactionDef, reactionsMap } from '../core/reactions.ts';
import type { Archive, GameKind, MsgKind, ShareContent } from '../core/types.ts';
import * as host from '../host/st.ts';
import { saveSettings } from '../host/st.ts';
import { builtinGlyph, BUILTIN_STICKERS } from '../stickers.ts';
import { imageUrl } from './assets.ts';
import { addStickers, chooseImage, editMeaning, myStickers } from './library.ts';
import { avatar, h, icon } from './dom.ts';
import type { Pane, Phone, View } from './phone.ts';
import { chatSettingsView } from './settings-view.ts';
import { groupAvatar, groupInfoView, nav, nn, pav, sheet, transferDetailView, transferView } from './social-views.ts';

const draftKey = (key: string) => `stphone:draft:${host.chatKey()}:${key}`;
function loadDraft(key: string): string {
  try {
    return localStorage.getItem(draftKey(key)) ?? '';
  } catch {
    return '';
  }
}
function saveDraft(key: string, text: string): void {
  try {
    if (text) localStorage.setItem(draftKey(key), text);
    else localStorage.removeItem(draftKey(key));
  } catch {
    /* 草稿只是便利功能 */
  }
}

export type ConvRef = { kind: 'dm'; id: string } | { kind: 'group'; id: string };

export function chatView(personId: string) {
  return convView({ kind: 'dm', id: personId });
}

export function groupChatView(groupId: string) {
  return convView({ kind: 'group', id: groupId });
}

export { popMenu } from './menu.ts';
import { popMenu } from './menu.ts';
import { itemView } from './shop-app.ts';
import { postView } from './square-app.ts';
import { bookView } from './reader-app.ts';
import { musicApp } from './music-app.ts';
import { gamesApp, startGameWith } from './games-app.ts';
import { getTrack, player } from './music-store.ts';
import { momentsView } from './social-views.ts';
import { shopState } from '../core/shop.ts';
import { squareState } from '../core/square.ts';
import { findOne } from '../core/who.ts';
import { nextWallIn } from '../core/wall-due.ts';
import { WALL_LABEL } from '../core/wall.ts';

export { onLongPress } from './dom.ts';
import { onLongPress } from './dom.ts';

function convView(ref: ConvRef) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const isGroup = ref.kind === 'group';
    const where = isGroup ? { group: ref.id } : { dm: ref.id };
    const convId = isGroup ? groupConvId(ref.id) : dmConvId(ref.id);
    const title = h('button', { class: 'sp-nav-title sp-nav-title-btn', onclick: () => openInfo() });
    /** TA 现在在干嘛（在睡觉 · 07:30 醒 / 在上课 / 在线），点名字看资料 */
    const statusLine = h('span', { class: 'sp-nav-status' });
    const typing = h('div', { class: 'sp-typing sp-hidden' }, isGroup ? '有人正在输入…' : '对方正在输入…');
    /** 灰色提示（看了没回 / 在睡觉 / 在忙）或者红色的“没收到回复” */
    const replyInfo = h('div', { class: 'sp-replyinfo sp-hidden' });
    const list = h('div', { class: 'sp-msgs', role: 'log', 'aria-live': 'polite' });
    const newPill = h('button', { class: 'sp-newpill sp-hidden', onclick: () => scrollBottom(true) }, '有新消息 ↓');
    const input = h('textarea', { class: 'sp-input', rows: 1, placeholder: '', 'aria-label': '输入消息' }) as HTMLTextAreaElement;
    input.value = loadDraft(convId);
    const sendBtn = h('button', { class: 'sp-send', 'aria-label': '发送' }, '发送');
    const plusBtn = h('button', { class: 'sp-round-btn sp-plus', 'aria-label': '更多功能', 'aria-expanded': 'false' }, icon('plus', 20));
    const smileBtn = h('button', { class: 'sp-round-btn', 'aria-label': '表情', 'aria-expanded': 'false' }, icon('smile', 21));
    const voiceBtn = h('button', { class: 'sp-round-btn', 'aria-label': '语音', title: '切换语音消息（发送后显示为语音，内容作为转写）' }, icon('mic', 20));
    const note = h('div', { class: 'sp-blocked sp-hidden' });
    /** 陌生人对话：TA 不在你的通讯录里（可以回，也可以存为联系人） */
    const strangerBar = h('div', { class: 'sp-stranger-bar sp-hidden' });
    /** 表白墙这类账号（4.7）：投稿匿名还是署名、什么时候发 */
    const wallBar = h('div', { class: 'sp-stranger-bar sp-wall-bar sp-hidden' });
    /** “这是……”：陌生人其实是通讯录里的人（正文用了简称、外号），把消息并过去 */
    const thisIs = async () => {
      const s0 = app.state;
      if (!s0) return;
      const me = s0.people[ref.id];
      const guess = me ? findOne({ ...s0, people: Object.fromEntries(Object.entries(s0.people).filter(([id]) => id !== ref.id)) }, me.name) : undefined;
      const options = Object.values(s0.people)
        .filter(p => p.id !== ref.id && !p.status)
        .sort((x, y) => Number(y.id === guess) - Number(x.id === guess) || Number(!!s0.contacts[y.id]) - Number(!!s0.contacts[x.id]))
        .map(p => ({ label: displayName(s0, p.id), sub: p.id === guess ? '名字对得上' : s0.contacts[p.id] ? '通讯录里' : undefined, value: p.id }));
      if (!options.length) return phone.toast('通讯录里还没有别人');
      const into = await choose('这是谁？', options, '选中的人会收下这里的消息，这个陌生人会被删掉；同一句话不会出现两遍');
      if (!into) return;
      const r = await app.mergePerson(ref.id, into);
      phone.toast(r.ok ? `已并到「${displayName(app.state ?? s0, into)}」` : r.reason);
      if (r.ok) back();
    };
    const menu = h('div', { class: 'sp-menu sp-hidden', role: 'menu' });
    const replyBar = h('div', { class: 'sp-replybar sp-hidden' });
    let replyTo: string | undefined;
    let voiceMode = false;
    /** 展开了文字的语音 */
    const openVoice = new Set<string>();

    const toolBtn = (glyph: Parameters<typeof icon>[0], label: string, run: () => void) =>
      h('button', { class: 'sp-tool', onclick: () => (togglePanel(null), run()) }, h('span', { class: 'sp-tool-ic' }, icon(glyph, 24)), label);
    const tools = h(
      'div',
      { class: 'sp-tools sp-hidden' },
      toolBtn('photo', '图片', () => void sendImage()),
      toolBtn('location', '位置', () => void sendLocation()),
      toolBtn('redpacket', '红包', () => pane.push(redPacketComposeView(where))),
      isGroup ? null : toolBtn('wallet', '转账', () => pane.push(transferView(ref.id))),
      toolBtn('link', '链接', () => void shareLink()),
      toolBtn('hand', '拍一拍', () => void patSomeone()),
    );
    const stickerPanel = h('div', { class: 'sp-sticker-panel sp-hidden' });
    const wrap = h('div', { class: 'sp-msgs-wrap sp-chat-bg' }, list, newPill);
    const composer = h('div', { class: 'sp-composer' }, voiceBtn, input, smileBtn, plusBtn, sendBtn);
    /** 群公告（4.3）：聊天顶上一条，点开看全文；关掉后同一条不再显示，换了新公告再出来 */
    const noticeBar = h('div', { class: 'sp-notice-bar sp-hidden' });
    const noticeKey = `sp-notice-seen-${ref.id}`;
    const noticeSeen = (): number => {
      try {
        return Number(localStorage.getItem(noticeKey) ?? 0) || 0;
      } catch {
        return 0;
      }
    };
    let noticeHidden = 0;
    /** 手动 / 跟正文一起 模式：发完消息后在这里请对方回复 */
    const askBar = h('div', { class: 'sp-askbar sp-hidden' });
    /** 多选（合并转发、删除）：createSelector 在 el 建好后创建 */
    const selectBarSlot = h('div', { class: 'sp-selectbar-slot' });
    const el = h(
      'div',
      { class: 'sp-app-screen sp-chat' },
      nav(phone, title, h('button', { class: 'sp-nav-btn', title: '刷新这个会话（调用一次模型）', 'aria-label': '刷新', onclick: () => doRefresh() }, icon('refresh')), h('button', { class: 'sp-nav-btn', 'aria-label': '更多', onclick: () => toggleMenu() }, icon('more'))),
      menu,
      noticeBar,
      wrap,
      typing,
      replyInfo,
      strangerBar,
      wallBar,
      note,
      replyBar,
      askBar,
      composer,
      selectBarSlot,
      tools,
      stickerPanel,
    );
    const sel: Selector = createSelector({
      phone,
      root: el,
      order: () => (app.state ? convMessages(app.state, app.chat(), convId).filter(m => m.status === 'committed').map(m => m.eventId) : []),
      specOf: id => {
        const m = app.state ? convMessages(app.state, app.chat(), convId).find(x => x.eventId === id) : undefined;
        if (!m) return null;
        const canRecall = isPlainMessage(m) && m.mine && m.status === 'committed';
        return { eventId: m.eventId, what: '这条消息', ...(canRecall ? { story: { label: '撤回', run: () => app.recall(m.eventId) } } : {}) };
      },
      onChange: () => {
        togglePanel(null);
        rendered.clear();
        update();
      },
      hide: () => [composer],
      extra: picked => {
        const plain = app.state ? convMessages(app.state, app.chat(), convId).filter(m => picked.has(m.eventId) && isPlainMessage(m)).length : 0;
        return [h('button', { class: 'sp-mini-btn sp-solid', disabled: !plain, onclick: () => forwardSelected() }, '合并转发')];
      },
    });
    selectBarSlot.replaceWith(sel.bar);

    /** 查找这段聊天里的消息：点结果跳过去并闪一下 */
    const searchChat = () => {
      const s0 = app.state;
      if (!s0) return;
      const all = convMessages(s0, app.chat(), convId).filter(m => m.text && m.kind !== 'system');
      const q = h('input', { class: 'sp-field', placeholder: '查找聊天记录', type: 'search' }) as HTMLInputElement;
      const res = h('div', { class: 'sp-chatsearch-res' });
      const mask = h('div', { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && mask.remove() }, h('div', { class: 'sp-sheet sp-chatsearch' }, q, res));
      const draw = () => {
        const k = q.value.trim();
        const hits = k ? all.filter(m => m.text.includes(k)).reverse().slice(0, 50) : [];
        res.replaceChildren(
          ...(hits.length
            ? hits.map(m =>
                h(
                  'button',
                  {
                    class: 'sp-chatsearch-hit',
                    onclick: () => {
                      mask.remove();
                      const el = list.querySelector<HTMLElement>(`[data-id="${m.eventId}"]`);
                      if (!el) return phone.toast('这条太早了，往上翻翻看');
                      el.scrollIntoView({ block: 'center' });
                      el.classList.add('sp-flash');
                      setTimeout(() => el.classList.remove('sp-flash'), 1600);
                    },
                  },
                  h('b', null, m.mine ? '我' : displayName(s0, m.actor)),
                  h('span', null, m.text.length > 60 ? `${m.text.slice(0, 60)}…` : m.text),
                ),
              )
            : [h('div', { class: 'sp-empty' }, k ? '没找到' : '输入要找的字')]),
        );
      };
      q.addEventListener('input', draw);
      draw();
      pane.el.append(mask);
      setTimeout(() => q.focus(), 50);
    };

    const openInfo = () => {
      if (isGroup) pane.push(groupInfoView(ref.id));
      else phone.openDetail(pane, phone.personViewFactory!(ref.id));
    };
    const openProfile = (actor: string) => {
      if (actor === 'user') phone.meViewFactory && pane.push(phone.meViewFactory);
      else if (phone.personViewFactory) pane.push(phone.personViewFactory(actor));
    };

    // 本会话专属背景（存在用户外观设置里，不随剧情回退）
    const bgKey = `${host.chatKey()}|${convId}`;
    const applyConvBg = async () => {
      const id = phone.settings.convBgs[bgKey];
      const url = id ? await imageUrl(id) : null;
      if (url) wrap.style.setProperty('--sp-chat-img', `url("${url}")`);
      else wrap.style.removeProperty('--sp-chat-img');
    };
    void applyConvBg();

    let rendered = new Map<string, string>();
    let atBottom = true;
    let composing = false;

    const scrollBottom = (smooth = false) => {
      list.scrollTo({ top: list.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
      newPill.classList.add('sp-hidden');
    };
    list.addEventListener('scroll', () => {
      atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      if (atBottom) newPill.classList.add('sp-hidden');
    });

    // ---------- 各种消息 ----------
    const transferCard = (m: DisplayMessage) => {
      const s = app.state!;
      const cur = walletState(s, app.chat()).currency;
      const t = m.transfer;
      const line =
        m.status === 'needs_info'
          ? '待你确认'
          : !t
            ? ''
            : t.status === 'pending'
              ? m.text || (m.mine ? '你发起了一笔转账' : '请收款')
              : t.status === 'accepted'
                ? m.mine
                  ? '已被接收'
                  : '已收款'
                : t.auto
                  ? '超过 24 小时，已退回'
                  : m.mine
                    ? '已被退还'
                    : '已退还';
      const done = t && t.status !== 'pending';
      const card = h(
        'button',
        { class: `sp-transfer${done ? ' sp-done' : ''}`, 'aria-label': `转账 ${formatMoney(t?.amount ?? m.amount ?? 0, cur)}，${line}`, onclick: () => t && pane.push(transferDetailView(t.id)) },
        h(
          'div',
          { class: 'sp-transfer-top' },
          h('span', { class: 'sp-transfer-ic' }, icon(done ? (t?.status === 'accepted' ? 'check' : 'undo') : 'exchange', 22)),
          h('div', { class: 'sp-transfer-txt' }, h('div', { class: 'sp-transfer-amt' }, formatMoney(t?.amount ?? m.amount ?? 0, cur)), h('div', { class: 'sp-transfer-note' }, line)),
        ),
        h('div', { class: 'sp-transfer-foot' }, '转账', m.fromStory ? h('span', { class: 'sp-story-tag', title: '正文里写到的转账，手机里也记上了；不对的话长按删除，选“当没发生过”' }, '正文里') : null),
      );
      const actions: HTMLElement[] = [];
      if (m.status === 'needs_info' && m.mine)
        actions.push(
          h('span', null, m.reason ?? '需要确认'),
          h('button', { onclick: () => void app.confirmTransfer(m.eventId).then(r => !r.ok && phone.toast(r.reason)) }, '确认转账'),
          h('button', { onclick: () => void app.discardPending(m.eventId) }, '不转'),
        );
      return { card, extra: actions.length ? h('div', { class: 'sp-pending-bar' }, actions) : null };
    };

    const packetCard = (m: DisplayMessage) => {
      const p = m.packet;
      const mineGrab = p?.grabs.find(g => g.actor === 'user');
      const finished = !!p && p.grabs.length >= p.shares.length;
      const status = mineGrab ? '已领取' : finished ? (p!.to || p!.for ? '已被领取' : '已被领完') : p?.expired ? '已过期' : '';
      return h(
        'button',
        { class: `sp-packet${status ? ' sp-done' : ''}`, 'aria-label': `红包：${m.text}${status ? `，${status}` : ''}`, onclick: () => p && openPacket(p.id) },
        h('div', { class: 'sp-packet-top' }, h('span', { class: 'sp-packet-ic' }, icon('redpacket', 22)), h('div', { class: 'sp-packet-txt' }, h('div', { class: 'sp-packet-note' }, m.text || '恭喜发财，大吉大利'), status ? h('div', { class: 'sp-packet-st' }, status) : null)),
        h('div', { class: 'sp-packet-foot' }, p?.mode === 'lucky' ? '拼手气红包' : p?.for ? `专属红包 · 给${p.for === 'user' ? '你' : displayName(app.state!, p.for)}` : '红包', m.fromStory ? h('span', { class: 'sp-story-tag', title: '正文里写到的红包，手机里也记上了；不对的话长按删除，选“当没发生过”' }, '正文里') : null),
      );
    };

    const stickerEl = (m: DisplayMessage) => {
      const glyph = builtinGlyph(m.sticker);
      if (glyph) return h('div', { class: 'sp-sticker', title: m.text }, glyph);
      if (m.sticker) {
        const box = h('div', { class: 'sp-sticker sp-sticker-img', title: m.text });
        void imageUrl(m.sticker).then(u => {
          if (u) box.style.backgroundImage = `url("${u}")`;
          else box.replaceChildren(h('span', { class: 'sp-sticker-text' }, `[表情：${m.text}]`));
        });
        return box;
      }
      return h('div', { class: 'sp-sticker sp-sticker-text', title: '表情库里没有这个表情' }, m.text ? `[表情：${m.text}]` : '[表情]');
    };

    const voiceEl = (m: DisplayMessage) => {
      const d = m.duration ?? 1;
      const open = openVoice.has(m.eventId);
      const b = h(
        'div',
        { class: 'sp-bubble sp-voice', style: { width: `${Math.min(220, 70 + d * 4)}px` }, tabindex: 0, title: '点按显示/隐藏文字' },
        h('span', { class: 'sp-voice-wave' }, icon('wave', 18)),
        h('span', null, `${d}″`),
      );
      b.addEventListener('click', () => {
        if (openVoice.has(m.eventId)) openVoice.delete(m.eventId);
        else openVoice.add(m.eventId);
        rendered.clear();
        update();
      });
      return h('div', { class: 'sp-voice-wrap' }, b, open ? h('div', { class: 'sp-voice-text' }, m.text) : null);
    };

    const locationEl = (m: DisplayMessage) => {
      if (!m.live) return h('div', { class: 'sp-loc' }, h('div', { class: 'sp-loc-head' }, h('div', { class: 'sp-loc-title' }, m.text), h('div', { class: 'sp-loc-sub' }, '位置')), h('div', { class: 'sp-loc-map' }, h('span', { class: 'sp-loc-pin' }, icon('location', 22))));
      // 4.8：共享实时位置
      const st = app.state;
      const sh = st ? liveShares(st, app.chat()).find(x => x.id === m.eventId) : undefined;
      const now = st ? timeline(st, app.chat()).now.minutes : 0;
      const on = !!sh && liveState(sh, now).on;
      return h(
        'div',
        { class: `sp-loc sp-loc-live${on ? ' sp-on' : ''}` },
        h('div', { class: 'sp-loc-head' }, h('div', { class: 'sp-loc-title' }, m.text), h('div', { class: 'sp-loc-sub' }, liveLabel(sh, now))),
        h('div', { class: 'sp-loc-map' }, h('span', { class: 'sp-loc-pin' }, icon('location', 22)), on ? h('span', { class: 'sp-loc-pulse' }) : null),
        on && m.mine
          ? h('button', { class: 'sp-loc-stop', onclick: async (e: Event) => { e.stopPropagation(); if (!(await ask('结束共享实时位置？', { ok: '结束共享' }))) return; const r = await app.stopLive(m.eventId); if (!r.ok) phone.toast(r.reason); } }, '结束共享')
          : null,
      );
    };

    const sameRun = (x?: DisplayMessage, y?: DisplayMessage) => !!x && !!y && x.kind !== 'system' && y.kind !== 'system' && x.actor === y.actor;

    const avatarBtn = (s: Archive, actor: string) => {
      const b = h('button', { class: 'sp-msg-avbtn', 'aria-label': `${displayName(s, actor)}的资料（双击拍一拍）` }, pav(s, actor, 38));
      let t: ReturnType<typeof setTimeout> | undefined;
      b.addEventListener('click', () => {
        clearTimeout(t);
        t = setTimeout(() => openProfile(actor), 260);
      });
      b.addEventListener('dblclick', () => {
        clearTimeout(t);
        void doPat(actor);
      });
      return b;
    };

    // ---------- 4.2：群里的接龙、投票画成卡片（还是一条普通文字消息） ----------
    const cardCache = new Map<string, HTMLElement | null>();
    const groupCard = (m: DisplayMessage): HTMLElement | null => {
      const key = `${m.eventId}|${app.state?.rev ?? 0}`;
      if (cardCache.has(key)) return cardCache.get(key)!;
      const el = chainCard(m) ?? pollCard(m);
      if (cardCache.size > 300) cardCache.clear();
      cardCache.set(key, el);
      return el;
    };
    const myName = () => app.state?.me?.nickname || host.names().user;
    const chainCard = (m: DisplayMessage): HTMLElement | null => {
      const c = parseChain(m.text);
      if (!c) return null;
      const s = app.state!;
      // 只有同一个接龙里最新的那条有“接龙”按钮（后面的人接过了，前面的就是旧的）
      const later = convMessages(s, app.chat(), convId).filter(x => x.seq > m.seq && x.kind === 'text' && parseChain(x.text)?.title === c.title);
      const joined = c.lines.some(l => l.text.startsWith(myName()));
      return h(
        'div',
        { class: 'sp-gcard sp-chain', tabindex: 0 },
        h('div', { class: 'sp-gcard-head' }, h('span', { class: 'sp-gcard-tag' }, '接龙'), h('span', { class: 'sp-gcard-title' }, c.title)),
        c.lines.length ? h('ol', { class: 'sp-gcard-lines' }, c.lines.map(l => h('li', { value: String(l.n) }, l.text))) : null,
        later.length
          ? h('div', { class: 'sp-gcard-foot' }, '后面有人接上了，往下看最新的')
          : h(
              'button',
              {
                class: 'sp-gcard-btn',
                disabled: joined,
                onclick: async () => {
                  const v = await sheet(phone, `接龙：${c.title}`, [{ label: '你这一行', value: `${myName()} ` }], '接上');
                  const line = v?.[0]?.trim();
                  if (!line) return;
                  const r = await app.groupSend(ref.id, chainAppend(c, line), newId('op'));
                  if (!r.ok) phone.toast(r.reason);
                },
              },
              joined ? '你已经接过了' : '我也接',
            ),
      );
    };
    const pollCard = (m: DisplayMessage): HTMLElement | null => {
      const p = parsePoll(m.text);
      if (!p) return null;
      const s = app.state!;
      const replies = convMessages(s, app.chat(), convId).filter(x => x.seq > m.seq && x.kind === 'text' && x.status === 'committed').map(x => ({ actor: x.actor, text: x.text }));
      const tally = pollTally(p, replies);
      const total = [...tally.values()].reduce((n, x) => n + x.length, 0);
      const mine = [...tally].find(([, who]) => who.includes('user'))?.[0];
      return h(
        'div',
        { class: 'sp-gcard sp-poll', tabindex: 0 },
        h('div', { class: 'sp-gcard-head' }, h('span', { class: 'sp-gcard-tag' }, '投票'), h('span', { class: 'sp-gcard-title' }, p.question)),
        h(
          'div',
          { class: 'sp-poll-opts' },
          p.options.map(o => {
            const who = tally.get(o.key) ?? [];
            const pct = total ? Math.round((who.length / total) * 100) : 0;
            return h(
              'button',
              {
                class: `sp-poll-opt${mine === o.key ? ' sp-on' : ''}`,
                style: `--pct:${pct}%`,
                title: who.length ? who.map(x => (x === 'user' ? myName() : displayName(s, x))).join('、') : '还没人选',
                onclick: async () => {
                  if (mine === o.key) return;
                  const r = await app.groupSend(ref.id, o.key, newId('op'));
                  if (!r.ok) phone.toast(r.reason);
                },
              },
              h('span', { class: 'sp-poll-key' }, o.key),
              h('span', { class: 'sp-poll-text' }, o.text),
              h('span', { class: 'sp-poll-n' }, who.length ? `${who.length} 票` : ''),
            );
          }),
        ),
        h('div', { class: 'sp-gcard-foot' }, total ? `${total} 人投了${mine ? `，你选了 ${mine}` : ''}` : '点一项就是投它（在群里回一个字母）'),
      );
    };

    const bubble = (m: DisplayMessage, prev?: DisplayMessage, next?: DisplayMessage) => {
      const s = app.state!;
      if (m.kind === 'system') {
        const line = h('div', { class: 'sp-sysmsg' }, m.text);
        if (m.recalledText)
          line.append(
            h(
              'button',
              {
                class: 'sp-sys-link',
                onclick: () => {
                  input.value = m.recalledText ?? '';
                  autosize();
                  input.focus();
                },
              },
              '重新编辑',
            ),
          );
        return line;
      }
      const runCls = `${sameRun(prev, m) ? '' : ' sp-run-first'}${sameRun(m, next) ? '' : ' sp-run-last'}`;
      const pending = m.status === 'needs_info';
      const avatars = isGroup || phone.settings.theme.showAvatars;
      const firstOfRun = !sameRun(prev, m);
      let body: HTMLElement;
      let extra: HTMLElement | null = null;
      let flat = false;
      if (m.kind === 'transfer') {
        const t = transferCard(m);
        body = t.card;
        extra = t.extra;
        flat = true;
      } else if (m.kind === 'redpacket') {
        body = packetCard(m);
        flat = true;
      } else if (m.kind === 'sticker') {
        body = stickerEl(m);
        flat = true;
      } else if (m.kind === 'location') {
        body = locationEl(m);
        flat = true;
      } else if (m.kind === 'share' && m.share) {
        const sh = m.share;
        body = shareCard(sh, () => openShareTarget(phone, pane, sh, isGroup ? undefined : ref.id));
        flat = true;
      } else if (m.kind === 'voice') {
        body = voiceEl(m);
      } else if (isGroup && m.kind === 'text' && !m.replyTo && (groupCard(m))) {
        body = groupCard(m)!;
        flat = true;
      } else {
        body = h(
          'div',
          { class: `sp-bubble${m.kind === 'image' ? ' sp-imgmsg' : ''}`, tabindex: 0 },
          m.replyTo ? h('div', { class: 'sp-quote' }, `${displayName(s, m.replyTo.actor)}：${m.replyTo.text}`) : null,
          m.sms ? h('span', { class: 'sp-sms-label' }, '短信') : null,
          m.fromStory ? h('span', { class: 'sp-sms-label', title: '正文里写了你回的这句，手机里也记上了；不对的话长按删除，选“当没发生过”' }, '正文里发的') : null,
          m.kind === 'image' ? h('span', { class: 'sp-imgmsg-label' }, icon('photo', 13), '图片') : null,
          m.text,
        );
      }
      onLongPress(body, () => sel.press(m.eventId, () => msgMenu(m, body)));
      const node = h(
        'div',
        { class: `sp-msg ${m.mine ? 'sp-mine' : 'sp-other'}${pending ? ' sp-pending' : ''}${isGroup ? ' sp-ingroup' : ''}${flat ? ' sp-flat' : ''}${runCls}`, dataset: { id: m.eventId } },
        avatars && !m.mine ? h('div', { class: 'sp-msg-av' }, firstOfRun ? avatarBtn(s, m.actor) : null) : null,
        h('div', { class: 'sp-msg-col' }, firstOfRun && isGroup && !m.mine ? h('div', { class: 'sp-msg-name' }, displayName(s, m.actor)) : null, body, reactRow(m), extra),
        avatars && m.mine ? h('div', { class: 'sp-msg-av' }, firstOfRun ? avatarBtn(s, 'user') : null) : null,
      );
      if (m.status === 'committed') sel.mark(node, m.eventId);
      if (pending && m.kind !== 'transfer') {
        node.querySelector('.sp-msg-col')?.append(
          h(
            'div',
            { class: 'sp-pending-bar' },
            h('span', null, m.reason ?? '需要确认'),
            h('button', { onclick: () => void app.confirmPending(m.eventId).then(r => !r.ok && phone.toast(r.reason)) }, '确认发送'),
            h('button', { onclick: () => void app.discardPending(m.eventId) }, '不发'),
          ),
        );
      }
      return node;
    };

    // ---------- 表情回应（6.6） ----------
    /** 这次渲染时的回应（设置关着时是空的） */
    let reacts = new Map<string, Map<string, string>>();
    const reactRow = (m: DisplayMessage): HTMLElement | null => {
      const chips = reactionChips(reacts.get(m.eventId));
      if (!chips.length) return null;
      const s = app.state!;
      const whoText = () => chips.map(c => `${c.emoji} ${c.who.map(w => (w === 'user' ? '我' : displayName(s, w))).join('、')}`).join('\n');
      return h(
        'div',
        { class: 'sp-react-row' },
        chips.map(c =>
          h(
            'button',
            {
              class: `sp-react-chip${c.mine ? ' sp-on' : ''}`,
              title: c.who.map(w => (w === 'user' ? '我' : displayName(s, w))).join('、'),
              'aria-label': `${reactionDef(c.key)?.label ?? ''} ${c.count}`,
              onclick: (e: Event) => {
                e.stopPropagation();
                // 私聊里点自己的那个就是取消；其他时候看看谁点了什么
                if (c.mine && !isGroup) void react(m, c.key);
                else phone.toast(whoText());
              },
            },
            c.emoji,
            isGroup && c.count > 1 ? h('span', { class: 'sp-react-n' }, String(c.count)) : null,
          ),
        ),
      );
    };
    const react = async (m: DisplayMessage, key: string) => {
      const r = await app.react(m.eventId, key);
      if (!r.ok) phone.toast(r.reason);
    };
    /** 长按菜单最上面那排表情 */
    const reactPicker = (m: DisplayMessage): HTMLElement => {
      const cur = reacts.get(m.eventId)?.get('user') ?? '';
      return h(
        'div',
        { class: 'sp-react-pick', role: 'group', 'aria-label': '表情回应' },
        REACTIONS.map(r =>
          h(
            'button',
            {
              class: cur === r.key ? 'sp-on' : '',
              'aria-label': r.label,
              title: cur === r.key ? `取消${r.label}` : r.label,
              onclick: (e: Event) => {
                e.stopPropagation();
                pane.el.querySelector('.sp-pop')?.remove();
                void react(m, r.key);
              },
            },
            r.emoji,
          ),
        ),
      );
    };

    // ---------- 长按菜单 ----------
    /** 这条消息被谁看到了：记下来，TA 以后只知道这几个字 */
    const markSeen = async (m: DisplayMessage) => {
      const s0 = app.state;
      if (!s0) return;
      const others = Object.values(s0.people).filter(p => !p.status && p.id !== m.actor && (isGroup || p.id !== ref.id));
      if (!others.length) return phone.toast('还没有别的人物');
      const text = m.kind === 'image' ? `[图片] ${m.text}` : m.kind === 'voice' ? `[语音] ${m.text}` : m.text;
      const v = await sheet(phone, '谁看到了这条？', [
        { label: `看到的人（写名字：${others.slice(0, 6).map(p => p.name).join('、')}${others.length > 6 ? '……' : ''}）` },
        { label: 'TA 看到了哪几个字（只写真的看到的，可以删短）', multiline: true, value: text.slice(0, 60) },
        { label: '怎么看到的（瞄到屏幕 / 通知 / 偷看手机 / 听到）', value: '瞄到屏幕' },
      ], '记下');
      if (!v) return;
      const name = (v[0] ?? '').trim();
      const hit = findOne(s0, name);
      const who = others.find(p => p.id === hit || p.name === name || p.aliases.includes(name) || displayName(s0, p.id) === name);
      if (!who) return phone.toast(name ? `没找到「${name}」` : '写一下是谁看到的');
      const r = await app.markPeek(who.id, v[1] ?? '', m.actor, v[2] ?? '');
      phone.toast(r.ok ? `记下了：${who.name}只知道这几个字` : r.reason);
    };
    const msgMenu = (m: DisplayMessage, target: HTMLElement) => {
      const plain = isPlainMessage(m) && m.status === 'committed';
      const items: Parameters<typeof popMenu>[3] = [];
      if (plain && (m.kind === 'text' || m.kind === 'voice' || m.kind === 'location'))
        items.push({
          label: '复制',
          glyph: 'copy',
          run: () => {
            void navigator.clipboard?.writeText(m.text).then(
              () => phone.toast('已复制'),
              () => phone.toast('复制失败'),
            );
          },
        });
      if (plain) items.push({ label: '转发', glyph: 'forward', run: () => forwardOne(m) });
      if (plain) items.push({ label: '引用', glyph: 'quote', run: () => setReply(m) });
      if (plain && m.kind !== 'sticker')
        items.push({
          label: '收藏',
          glyph: 'star',
          run: () => {
            const s = app.state!;
            const who = m.mine ? '我' : displayName(s, m.actor);
            const f = m.share
              ? { kind: 'link' as const, title: m.share.title, desc: m.share.desc, from: who, ref: m.eventId }
              : { kind: (m.kind === 'image' ? 'photo' : 'msg') as 'photo' | 'msg', title: `${who}${m.kind === 'image' ? '发的图片' : m.kind === 'voice' ? '的语音' : m.kind === 'location' ? '的位置' : '的消息'}`, desc: m.text, from: who, ref: m.eventId };
            void app.addFav(f).then(r => phone.toast(r.ok ? '已收藏' : r.reason));
          },
        });
      if (m.status === 'committed') items.push(...sel.menuItems(m.eventId));
      if (plain && m.mine)
        items.push({
          label: '撤回',
          glyph: 'undo',
          run: () => void app.recall(m.eventId).then(r => !r.ok && phone.toast(r.reason)),
        });
      if (!m.mine) items.push({ label: '拍一拍', glyph: 'hand', run: () => void doPat(m.actor) });
      if (!m.mine && plain && m.kind === 'text')
        items.push({
          label: '修改',
          glyph: 'edit',
          run: async () => {
            const v = await sheet(phone, '修改这条消息', [{ label: '改成（只改手机里的记录，TA 不会知道）', multiline: true, value: m.text }], '保存');
            if (!v) return;
            const r = await app.editNpcMessage(m.eventId, v[0] ?? '');
            if (!r.ok) phone.toast(r.reason);
          },
        });
      if (!m.mine && plain)
        items.push({
          label: '重说',
          glyph: 'refresh',
          run: async () => {
            if (!(await ask('让 TA 重说？\n这条和同一次回复里后面的几条会当作没发生过，然后重新生成。'))) return;
            const r = await app.reroll(m.eventId);
            if (!r.ok) phone.toast(r.reason);
          },
        });
      if (!m.mine && m.status === 'committed')
        items.push({
          label: '不像 TA',
          glyph: 'edit',
          run: async () => {
            const v = await sheet(phone, '这条不像 TA', [{ label: '哪里不像？写一句，以后生成都会注意（例如：TA 不会撒娇 / TA 不知道这件事）', multiline: true }], '记下', { label: '同时删除这条消息', key: 'del' });
            if (!v) return;
            const r = await app.addDont(m.actor, v[0] ?? '');
            if (!r.ok) return phone.toast(r.reason);
            if (v[1] === 'del') await app.deleteMessage(m.eventId);
            phone.toast('已记下，可以在 TA 的资料卡里查看和删除');
          },
        });
      // 有人瞄到了这条（TA 只知道这几个字）
      if (plain && m.kind !== 'sticker')
        items.push({
          label: '被人看到',
          glyph: 'search',
          run: () => void markSeen(m),
        });
      items.push({
        label: '删除',
        glyph: 'trash',
        danger: true,
        run: () =>
          void deleteChooser(phone, {
            eventId: m.eventId,
            what: '这条消息',
            ...(plain && m.mine && m.status === 'committed' ? { story: { label: '撤回', run: () => app.recall(m.eventId) } } : {}),
          }),
      });
      const canReact = phone.settings.reactions === true && plain && !m.mine && (m.kind !== 'share' || !!m.share);
      popMenu(phone, pane, target, items, canReact ? { head: reactPicker(m) } : undefined);
    };

    const setReply = (m: DisplayMessage | null) => {
      replyTo = m?.eventId;
      replyBar.classList.toggle('sp-hidden', !m);
      if (m) {
        const s = app.state!;
        const t = m.kind === 'text' ? m.text : m.kind === 'image' ? '[图片]' : m.kind === 'voice' ? '[语音]' : m.kind === 'sticker' ? (m.text ? `[表情：${m.text}]` : '[表情]') : `[位置] ${m.text}`;
        replyBar.replaceChildren(h('span', null, `${displayName(s, m.actor)}：${t}`), h('button', { 'aria-label': '取消引用', onclick: () => setReply(null) }, icon('close', 14)));
        input.focus();
      }
    };

    // ---------- 右上角菜单 ----------
    const closeMenu = () => menu.classList.add('sp-hidden');
    const replyModeItem = () => {
      const cur = app.replyModeOf(scope);
      const label = { auto: '停顿后自动回复', manual: '手动（点按钮才回）', story: '跟正文一起回复' }[cur];
      return h(
        'button',
        {
          role: 'menuitem',
          onclick: async () => {
            closeMenu();
            const v = await pickPerson(phone, '这个会话的回复方式', [
              { id: 'auto', name: '停顿后自动回复' },
              { id: 'manual', name: '手动：点“让对方回复”才回（省额度）' },
              { id: 'story', name: '跟正文一起：等下一段正文后再回' },
              { id: 'default', name: '跟随消息设置里的默认方式' },
            ]);
            if (!v) return;
            app.setConvReplyMode(scope, v === 'default' ? null : (v as 'auto' | 'manual' | 'story'));
            phone.toast('已设置');
          },
        },
        `回复方式：${label}`,
      );
    };
    const bgItems = () => [
      replyModeItem(),
      h('button', { role: 'menuitem', onclick: () => (closeMenu(), pane.push(chatSettingsView)) }, '聊天背景与气泡（所有会话）'),
      h(
        'button',
        {
          role: 'menuitem',
          onclick: async () => {
            closeMenu();
            const id = await chooseImage(phone, 'chatbg', '本会话背景图', phone.settings.convBgs[bgKey]);
            if (id === null) return;
            if (id) phone.settings.convBgs[bgKey] = id;
            else delete phone.settings.convBgs[bgKey];
            saveSettings();
            void applyConvBg();
          },
        },
        '设置本会话背景图',
      ),
      phone.settings.convBgs[bgKey]
        ? h(
            'button',
            {
              role: 'menuitem',
              onclick: () => {
                closeMenu();
                delete phone.settings.convBgs[bgKey];
                saveSettings();
                void applyConvBg();
              },
            },
            '恢复默认背景',
          )
        : null,
    ];
    const deleteConv = h(
      'button',
      {
        role: 'menuitem',
        onclick: async () => {
          closeMenu();
          if ((await ask('删除这个会话？只从你的手机移除，不改变已发生的剧情。'))) void app.deleteConversation(convId).then(() => back());
        },
      },
      '删除会话',
    );
    const toggleMenu = () => {
      const s = app.state;
      if (!s) return;
      if (isGroup) {
        const g = groupStates(s, app.chat()).get(ref.id);
        menu.replaceChildren(
          ...nn(
            h('button', { role: 'menuitem', onclick: () => (closeMenu(), pane.push(groupInfoView(ref.id))) }, `群聊信息 · 成员（${(g?.members.length ?? 0) + (g?.userIn ? 1 : 0)}）`),
            h('button', { role: 'menuitem', onclick: () => (closeMenu(), searchChat()) }, '查找聊天记录'),
            h('button', { role: 'menuitem', onclick: () => (closeMenu(), downloadConvText(phone, convId)) }, '导出聊天记录'),
            ...bgItems(),
            g?.userIn
              ? h(
                  'button',
                  {
                    role: 'menuitem',
                    class: 'sp-danger',
                    onclick: async () => {
                      closeMenu();
                      if ((await ask('退出群聊？此前的聊天记录会保留，之后收不到这个群的新消息。'))) void app.leaveGroup(ref.id).then(r => phone.toast(r.ok ? '已退出群聊' : r.reason));
                    },
                  },
                  '退出群聊',
                )
              : null,
            deleteConv,
            h('button', { role: 'menuitem', onclick: () => closeMenu() }, '取消'),
          ),
        );
      } else {
        const blocked = !!s.contacts[ref.id]?.blocked;
        menu.replaceChildren(
          ...nn(
            h('button', { role: 'menuitem', onclick: () => (closeMenu(), openInfo()) }, '联系人资料'),
            h('button', { role: 'menuitem', onclick: () => (closeMenu(), searchChat()) }, '查找聊天记录'),
            h('button', { role: 'menuitem', onclick: () => (closeMenu(), downloadConvText(phone, convId)) }, '导出聊天记录'),
            ...bgItems(),
            h(
              'button',
              { role: 'menuitem', onclick: () => (closeMenu(), void app.setBlocked(ref.id, !blocked).then(r => phone.toast(r.ok ? (blocked ? '已解除拉黑' : '已拉黑（只在本 App 生效）') : r.reason))) },
              blocked ? '解除拉黑' : '拉黑（只在本 App）',
            ),
            deleteConv,
            h('button', { role: 'menuitem', onclick: () => closeMenu() }, '取消'),
          ),
        );
      }
      menu.classList.toggle('sp-hidden');
    };

    const scope = isGroup ? { groupId: ref.id } : { personId: ref.id };
    const doRefresh = () => {
      const wait = app.refreshWait(scope);
      if (wait > 0) return phone.toast(`刷新冷却中，${Math.ceil(wait / 1000)} 秒后再试`);
      void app.refresh(scope);
    };

    // ---------- 发送 ----------
    const sendRich = async (text: string, kind: MsgKind, sticker?: string, live?: number) => {
      const opId = newId('op');
      const opts = { ...(replyTo ? { replyTo } : {}), ...(sticker ? { sticker } : {}), ...(live ? { live } : {}) };
      const r = isGroup ? await app.groupSend(ref.id, text, opId, kind, opts) : await app.send(ref.id, text, opId, kind, opts);
      if (r.ok) {
        setReply(null);
        scrollBottom(true);
      } else phone.toast(r.reason);
      return r;
    };

    const send = async () => {
      const text = input.value;
      if (!text.trim()) return;
      sendBtn.toggleAttribute('disabled', true);
      const r = await sendRich(text, voiceMode ? 'voice' : 'text');
      sendBtn.toggleAttribute('disabled', false);
      if (r.ok) {
        // 只清掉刚发出的内容；发送期间玩家继续输入的保留
        if (input.value === text) input.value = '';
        saveDraft(convId, input.value);
        autosize();
      }
    };

    const sendImage = async () => {
      const v = await sheet(phone, '发送图片', [{ label: '图片内容', placeholder: '拍了什么', multiline: true }], '发送');
      const desc = v?.[0]?.trim();
      if (desc) await sendRich(desc, 'image');
    };

    const sendLocation = async () => {
      const v = await sheet(phone, '发送位置', [{ label: '地点', placeholder: '例如：学校东门的便利店' }], '发送', { label: `共享实时位置（${LIVE_MINUTES / 60} 小时内对方能看到你在哪儿，可以随时结束）`, key: 'live' });
      const place = v?.[0]?.trim();
      if (place) await sendRich(place, 'location', undefined, v?.[1] === 'live' ? LIVE_MINUTES : undefined);
    };

    const doPat = async (target: string) => {
      const r = await app.pat(where, target);
      if (!r.ok) phone.toast(r.reason);
    };

    const patSomeone = async () => {
      const s = app.state;
      if (!s) return;
      if (!isGroup) return doPat(ref.id);
      const g = groupStates(s, app.chat()).get(ref.id);
      if (!g) return;
      const v = await pickPerson(phone, '拍一拍谁？', g.members.map(id => ({ id, name: displayName(s, id) })));
      if (v) await doPat(v);
    };

    const openPacket = (packetId: string) => {
      const s = app.state;
      const p = s ? redPacketStates(s, app.chat()).get(packetId) : undefined;
      if (!s || !p) return;
      const blocked = grabBlocker(s, app.chat(), p, 'user');
      if (p.from === 'user' && (p.to || p.for)) return pane.push(redPacketDetailView(packetId));
      if (blocked) return pane.push(redPacketDetailView(packetId));
      openEnvelope(phone, pane, s, p.from, p.note, async () => {
        const r = await app.grabRedPacket(packetId);
        if (!r.ok) phone.toast(r.reason);
        pane.push(redPacketDetailView(packetId));
      });
    };

    // ---------- 分享与转发 ----------
    const shareLink = async () => {
      const v = await sheet(
        phone,
        '分享链接 / 文章',
        [
          { label: '标题', placeholder: '例如：一首歌、一篇文章、一个视频的名字' },
          { label: '内容摘要（对方“看到”的就是这些）', placeholder: '写下文章要点、歌词大意、视频讲了什么……', multiline: true },
          { label: '附言（可选）', placeholder: '你看这个！' },
        ],
        '发送',
      );
      if (!v || !(v[0]?.trim() || v[1]?.trim())) return;
      const r = await app.sendShare(where, { source: 'link', title: v[0]?.trim() || v[1]!.trim().slice(0, 20), desc: v[1]?.trim() ?? '' }, v[2] ?? '');
      if (!r.ok) phone.toast(r.reason);
      else scrollBottom(true);
    };

    const chatTitle = () => {
      const s = app.state!;
      return isGroup ? `${groupStates(s, app.chat()).get(ref.id)?.name ?? '群聊'}的聊天记录` : `我和${displayName(s, ref.id)}的聊天记录`;
    };
    const itemOf = (m: DisplayMessage) => {
      const s = app.state!;
      const t = m.kind === 'text' ? m.text : m.kind === 'image' ? `[图片：${m.text}]` : m.kind === 'voice' ? `[语音：${m.text}]` : m.kind === 'location' ? `[位置：${m.text}]` : m.kind === 'sticker' ? `[表情：${m.text}]` : `[分享：${m.share?.title ?? m.text}]`;
      return { name: m.mine ? s.me?.nickname || host.names().user : displayName(s, m.actor), text: t };
    };

    const forwardOne = (m: DisplayMessage) => {
      pane.push(
        shareTargetView('转发给', async (target, note) => {
          const opId = newId('op');
          const opts = { ...(m.sticker ? { sticker: m.sticker } : {}), ...(m.share ? { share: m.share } : {}) };
          const kind = m.kind as MsgKind;
          const r = target.group ? await app.groupSend(target.group, m.text, opId, kind, opts) : await app.send(target.dm!, m.text, opId, kind, opts);
          if (r.ok && note.trim()) await (target.group ? app.groupSend(target.group, note, newId('op')) : app.send(target.dm!, note, newId('op')));
          return r;
        }),
      );
    };

    const forwardSelected = () => {
      const s = app.state;
      if (!s || !sel.selected.size) return;
      const msgs = convMessages(s, app.chat(), convId).filter(m => sel.has(m.eventId) && isPlainMessage(m));
      if (!msgs.length) return phone.toast('选中的里面没有能转发的消息');
      const share = { source: 'chat', title: chatTitle(), desc: '', items: msgs.map(itemOf) };
      sel.exit();
      openShare(phone, share);
    };

    // ---------- 面板 ----------
    const togglePanel = (which: 'tools' | 'stickers' | null) => {
      const want = which && (which === 'tools' ? tools : stickerPanel).classList.contains('sp-hidden') ? which : null;
      tools.classList.toggle('sp-hidden', want !== 'tools');
      stickerPanel.classList.toggle('sp-hidden', want !== 'stickers');
      plusBtn.setAttribute('aria-expanded', String(want === 'tools'));
      smileBtn.setAttribute('aria-expanded', String(want === 'stickers'));
      if (want === 'stickers') void renderStickers();
    };

    let stTab: 'mine' | 'store' | 'builtin' = 'mine';
    const renderStickers = async () => {
      const mine = await myStickers(phone);
      const tile = (content: HTMLElement | string, label: string, run: () => void, onEdit?: () => void) => {
        const b = h('button', { class: 'sp-st-tile', title: onEdit ? `${label}（长按改含义）` : label, 'aria-label': `表情：${label}`, onclick: run }, content, h('span', { class: 'sp-st-label' }, label));
        if (onEdit) onLongPress(b, onEdit);
        return b;
      };
      const fromStore = new Set(Object.values(phone.settings.stickerStore ?? {}));
      const tileOf = (st: { id: string; meaning: string }) => {
        const img = h('span', { class: 'sp-st-img' });
        void imageUrl(st.id).then(u => u && (img.style.backgroundImage = `url("${u}")`));
        const edit = () => void editMeaning(phone, st.id, st.meaning).then(m => m && void renderStickers());
        return tile(img, st.meaning || '未写含义', () => {
          if (!st.meaning) return edit(); // 没写含义的表情先补含义才能发
          togglePanel(null);
          void sendRich(st.meaning, 'sticker', st.id);
        }, edit);
      };
      const add = h(
        'button',
        {
          class: 'sp-st-tile sp-st-add',
          title: '上传表情（可以一次选多张）',
          onclick: async () => {
            const n = await addStickers(phone);
            if (n) void renderStickers();
          },
        },
        h('span', { class: 'sp-st-img sp-st-plus' }, icon('plus', 22)),
        h('span', { class: 'sp-st-label' }, '添加'),
      );
      const store = h(
        'button',
        { class: 'sp-st-tile sp-st-add', title: '从开源表情库下载（自带含义）', onclick: () => (togglePanel(null), pane.push(stickerStoreView())) },
        h('span', { class: 'sp-st-img sp-st-plus' }, icon('bag', 20)),
        h('span', { class: 'sp-st-label' }, '表情商店'),
      );
      // 分页：我的（自己上传 / 导入的）、商店（表情商店下载的）、内置
      const mineOnly = mine.filter(x => !fromStore.has(x.id));
      const storeOnly = mine.filter(x => fromStore.has(x.id));
      if (stTab === 'store' && !storeOnly.length) stTab = 'mine';
      const tabs = h(
        'div',
        { class: 'sp-st-tabs' },
        ([['mine', `我的${mineOnly.length ? ` ${mineOnly.length}` : ''}`], ...(storeOnly.length ? [['store', `商店 ${storeOnly.length}`]] : []), ['builtin', '内置']] as [typeof stTab, string][]).map(([k, l]) => h('button', { class: stTab === k ? 'sp-on' : '', onclick: () => ((stTab = k), void renderStickers()) }, l)),
      );
      const grid =
        stTab === 'builtin'
          ? BUILTIN_STICKERS.map(st => tile(h('span', { class: 'sp-st-glyph' }, st.glyph), st.meaning, () => (togglePanel(null), void sendRich(st.meaning, 'sticker', st.id))))
          : stTab === 'store'
            ? storeOnly.map(tileOf)
            : [add, store, ...mineOnly.map(tileOf)];
      stickerPanel.replaceChildren(tabs, h('div', { class: 'sp-st-grid' }, ...grid), h('div', { class: 'sp-st-hint' }, '模型只看得到表情的含义。长按表情可以改含义。'));
    };

    plusBtn.addEventListener('click', () => togglePanel('tools'));
    smileBtn.addEventListener('click', () => togglePanel('stickers'));
    voiceBtn.addEventListener('click', () => {
      voiceMode = !voiceMode;
      el.classList.toggle('sp-voice-mode', voiceMode);
      voiceBtn.replaceChildren(icon(voiceMode ? 'keyboard' : 'mic', 20));
      input.placeholder = voiceMode ? '说点什么（发送后显示为语音）' : '';
      input.focus();
    });
    sendBtn.addEventListener('click', () => void send());
    input.addEventListener('focus', () => togglePanel(null));
    input.addEventListener('compositionstart', () => (composing = true));
    input.addEventListener('compositionend', () => (composing = false));
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || composing || e.isComposing || e.keyCode === 229) return;
      const sendKey = phone.settings.enterToSend ? !e.shiftKey && !e.ctrlKey : e.ctrlKey || e.metaKey;
      if (sendKey) {
        e.preventDefault();
        void send();
      }
    });
    const autosize = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
      el.classList.toggle('sp-has-text', !!input.value.trim());
    };
    input.addEventListener('input', (e: Event) => {
      saveDraft(convId, input.value);
      autosize();
      // 4.3：群里打了“@”，弹出群成员（和“所有人”）选一个，名字接在 @ 后面
      const ie = e as InputEvent;
      if (isGroup && ie.inputType === 'insertText' && (ie.data === '@' || ie.data === '＠')) void pickMention();
    });
    const pickMention = async () => {
      const s0 = app.state;
      const g = s0 ? groupStates(s0, app.chat()).get(ref.id) : undefined;
      if (!s0 || !g?.userIn) return;
      const people = [{ id: '*', name: '所有人' }, ...g.members.map(id => ({ id, name: displayName(s0, id) }))];
      const caret = input.selectionStart ?? input.value.length;
      const who = await pickPerson(phone, '选择提醒的人', people);
      if (!who) return input.focus();
      const name = who === '*' ? '所有人' : (people.find(p => p.id === who)?.name ?? '');
      const r = insertMention(input.value, caret, name);
      input.value = r.value;
      saveDraft(convId, input.value);
      autosize();
      input.focus();
      input.setSelectionRange(r.caret, r.caret);
    };

    const update = () => {
      const s = app.state;
      if (!s) return;
      let blockedText = '';
      if (isGroup) {
        const g = groupStates(s, app.chat()).get(ref.id);
        title.textContent = g ? `${g.name}（${g.members.length + 1}）` : '群聊';
        if (g && !g.userIn) blockedText = '你已退出这个群，之后收不到新消息；此前的记录仍然保留。';
        const nt = g?.userIn ? g.notice : undefined;
        const showNotice = !!nt && nt.seq > Math.max(noticeSeen(), noticeHidden);
        noticeBar.classList.toggle('sp-hidden', !showNotice);
        if (showNotice && noticeBar.dataset.seq !== String(nt!.seq)) {
          noticeBar.dataset.seq = String(nt!.seq);
          noticeBar.replaceChildren(
            h('button', { class: 'sp-notice-text', onclick: () => void ask(`群公告\n${nt!.text}`, { ok: '知道了', cancel: '关闭' }) }, h('b', null, '群公告'), h('span', null, noticeShort(nt!.text))),
            h(
              'button',
              {
                class: 'sp-notice-x',
                'aria-label': '不再显示这条公告',
                onclick: () => {
                  noticeHidden = nt!.seq;
                  try {
                    localStorage.setItem(noticeKey, String(nt!.seq));
                  } catch {
                    /* 存不了就只在这次关掉 */
                  }
                  noticeBar.classList.add('sp-hidden');
                },
              },
              icon('close', 14),
            ),
          );
        }
      } else {
        const tl = timeline(s as Archive, app.chat());
        let lastThem: number | null = null;
        for (const e of s.events) if (e.actor === ref.id && !e.payload.group && (e.type === 'dm.send' || e.type === 'dm.read')) lastThem = tl.at.get(e.id) ?? lastThem;
        const stText = s.people[ref.id]?.wall ? `公共账号 · ${WALL_LABEL[s.people[ref.id]!.wall!.kind]}` : personStatus(s as Archive, app.chat(), ref.id, tl.now.source === 'real' ? null : tl.now.minutes, lastThem);
        statusLine.textContent = stText;
        const stranger = !s.contacts[ref.id] && strangerThread(s as Archive, app.chat(), ref.id);
        title.replaceChildren(h('span', { class: 'sp-nav-name' }, stranger ? strangerTitle(s as Archive, app.chat(), ref.id) : displayName(s, ref.id)), stText ? statusLine : '');
        if (s.contacts[ref.id]?.blocked) blockedText = '你已在本 App 拉黑对方，解除后才能发消息。';
        else if (!s.contacts[ref.id] && !stranger) blockedText = 'TA 还不是你的联系人。';
        strangerBar.classList.toggle('sp-hidden', !stranger);
        if (stranger && !strangerBar.childElementCount)
          strangerBar.replaceChildren(
            h('span', null, `${s.people[ref.id]?.name && strangerTitle(s as Archive, app.chat(), ref.id) !== s.people[ref.id]!.name ? `自称「${s.people[ref.id]!.name}」· ` : ''}不在你的通讯录里`),
            h('button', { class: 'sp-mini-btn sp-btn-plain', onclick: () => void thisIs() }, '这是……'),
            h('button', { class: 'sp-mini-btn', onclick: async () => { const r = await app.addContact(ref.id); phone.toast(r.ok ? '已存进通讯录' : r.reason); strangerBar.replaceChildren(); update(); } }, '存为联系人'),
          );
      }
      note.textContent = blockedText;
      note.classList.toggle('sp-hidden', !blockedText);
      input.disabled = !!blockedText;
      for (const b of [sendBtn, plusBtn, smileBtn, voiceBtn]) b.toggleAttribute('disabled', !!blockedText);
      // 4.7：墙只收文字投稿
      const wallP = isGroup ? undefined : s.people[ref.id]?.wall;
      wallBar.classList.toggle('sp-hidden', !wallP || !!blockedText);
      if (wallP) {
        for (const b of [plusBtn, smileBtn, voiceBtn]) b.toggleAttribute('disabled', true);
        input.placeholder = wallP.kind === 'confess' ? '写下想投的稿，发出去就是投稿' : wallP.kind === 'market' ? '出什么、求什么、多少钱' : '丢了 / 捡到什么、在哪儿';
        const wait = nextWallIn(s as Archive, app.chat());
        const seg = (signed: boolean, label: string) =>
          h('button', { class: `sp-seg-btn${!!wallP.signed === signed ? ' sp-on' : ''}`, role: 'radio', 'aria-checked': String(!!wallP.signed === signed), onclick: async () => { await app.setWallSigned(ref.id, signed); update(); } }, label);
        wallBar.replaceChildren(
          h('span', null, `${WALL_LABEL[wallP.kind]} · 每天 12:00、21:00 统一发朋友圈${wait !== null ? `（你的投稿 ${wait < 60 ? `${wait} 分钟` : `${Math.round(wait / 60)} 小时`}后发）` : ''}`),
          ...(wallP.kind === 'confess' ? [h('span', { class: 'sp-seg sp-seg-mini', role: 'radiogroup', 'aria-label': '投稿方式' }, seg(false, '匿名'), seg(true, '署名'))] : []),
        );
      }
      typing.classList.toggle('sp-hidden', !app.typing.has(ref.id));
      const waiting = app.awaiting.has(ref.id);
      const later = isGroup ? undefined : s.later?.find(x => x.scope.personId === ref.id);
      askBar.classList.toggle('sp-hidden', !waiting && !later);
      if (waiting) {
        const story = app.replyModeOf(scope) === 'story';
        askBar.replaceChildren(
          h('span', null, story ? '会在下一段正文之后回复' : '想说的都说完了？'),
          h('button', { class: 'sp-mini-btn sp-solid', onclick: () => void app.replyOrWake(scope, ask) }, icon('sparkle', 14), story ? '现在就回' : '让对方回复'),
        );
      } else if (later) {
        askBar.replaceChildren(
          h('span', null, later.kind === 'wake' ? '剧情时间到了 TA 醒来会回' : later.kind === 'free' ? '剧情时间到了 TA 忙完会回' : 'TA 过一阵可能会补一句'),
          h('button', { class: 'sp-mini-btn sp-solid', onclick: () => void app.replyOrWake(scope, ask) }, icon('sparkle', 14), later.kind === 'wake' ? '叫醒 TA' : '现在就让 TA 回'),
        );
      }
      // 失败（红色，可重试）和“没回”的灰色提示
      const fail = app.replyFail.get(ref.id);
      const msgs = convMessages(s, app.chat(), convId);
      reacts = phone.settings.reactions === true ? reactionsMap(s as Archive, app.chat()) : new Map();
      const lastMsg = msgs.at(-1);
      const hintNote = s.replyNotes?.find(x => x.conv === convId);
      const answered = hintNote ? msgs.some(m => !m.mine && m.seq > hintNote.afterSeq) : true;
      if (fail && lastMsg?.mine && !app.typing.has(ref.id)) {
        replyInfo.className = 'sp-replyinfo sp-fail';
        replyInfo.replaceChildren(h('button', { onclick: async () => { if (await ask(`没收到回复\n原因：${fail}\n（不是 TA 不理你，是请求出了问题。可以在 设置 → 写法 → 最近的生成 里看详细记录。）`, { ok: '重试', danger: false })) app.replyNow(scope); } }, '⚠ 没收到回复，点这里看原因、重试'));
      } else if (hintNote && !answered && !app.typing.has(ref.id)) {
        replyInfo.className = 'sp-replyinfo';
        replyInfo.textContent = hintNote.text;
      } else replyInfo.className = 'sp-replyinfo sp-hidden';
      const packed = s.compacted?.[convId];
      const readNow = (isGroup ? '' : JSON.stringify(dmReadState(s as Archive, app.chat(), ref.id))) + (fail ? '!' : '') + (packed?.count ?? '');
      const sig = (m: DisplayMessage) => `${readNow}|${m.status}|${m.kind}|${m.text}|${m.transfer?.status ?? ''}|${m.packet?.grabs.length ?? ''}|${openVoice.has(m.eventId)}|${sel.on ? sel.has(m.eventId) : '-'}|${[...(reacts.get(m.eventId) ?? [])].join(',')}`;
      const next = new Map(msgs.map(m => [m.eventId, sig(m)]));
      const same = next.size === rendered.size && [...next].every(([k, v]) => rendered.get(k) === v);
      if (!same) {
        const hadNew = msgs.some(m => !rendered.has(m.eventId) && !m.mine);
        const wasBottom = atBottom;
        const keep = list.scrollTop;
        // 时间分隔（隔了 5 分钟以上显示一次）和私聊的已读状态
        const tl = timeline(s as Archive, app.chat());
        const readSt = isGroup ? null : dmReadState(s as Archive, app.chat(), ref.id);
        const nodes: HTMLElement[] = [];
        let lastT: number | null = null;
        msgs.forEach((m, i) => {
          const t = tl.at.get(m.eventId);
          if (t !== undefined && (lastT === null || t - lastT >= 5)) nodes.push(h('div', { class: 'sp-timesep' }, chatTimeLabel(t, tl.now.minutes)));
          if (t !== undefined) lastT = t;
          const node = bubble(m, msgs[i - 1], msgs[i + 1]);
          if (readSt?.lastMine === m.eventId && m.status === 'committed') node.querySelector('.sp-msg-col')?.append(app.replyFail.has(ref.id) && !readSt.read ? h('div', { class: 'sp-read sp-read-fail', title: '没收到回复' }, '!') : h('div', { class: `sp-read${readSt.read ? ' sp-on' : ''}` }, readSt.read ? '已读' : '送达'));
          nodes.push(node);
        });
        if (packed?.count) nodes.unshift(h('div', { class: 'sp-sysmsg sp-packed' }, `更早的 ${packed.count} 条聊天已经整理进${isGroup ? "群里每个人" : " TA "}记得的事，不再逐条保存`));
        list.replaceChildren(...(msgs.length ? nodes : [h('div', { class: 'sp-empty sp-chat-empty' }, '还没有消息，打个招呼吧')]));
        rendered = next;
        if (wasBottom) scrollBottom();
        else {
          list.scrollTop = keep; // 正在看历史：不抢滚动，只提示
          if (hadNew) newPill.classList.remove('sp-hidden');
        }
      }
      if (phone.paneVisible(pane) && atBottom) void app.markRead(convId);
    };
    update();
    requestAnimationFrame(() => {
      autosize();
      scrollBottom();
    });
    return { el, update, detail: true, personId: ref.id };
  };
}

// ---------- 分享 ----------

/** 聊天里的分享卡片 */
export function shareCard(sh: ShareContent, onOpen: () => void): HTMLElement {
  const src = SHARE_SOURCES[sh.source] ?? sh.source;
  const glyph: Parameters<typeof icon>[0] = sh.source === 'moment' ? 'moments' : sh.source === 'chat' ? 'chat' : sh.source === 'square' ? 'square' : sh.source === 'calendar' ? 'calendar' : sh.source === 'shop' ? 'bag' : sh.source === 'book' ? 'book' : sh.source === 'note' ? 'note' : sh.source === 'photo' ? 'photo' : sh.source === 'fav' ? 'star' : sh.source === 'music' ? 'music' : sh.source === 'mail' ? 'mail' : sh.source === 'weather' ? 'weather' : sh.source === 'location' ? 'location' : sh.source === 'bill' ? 'wallet' : sh.source === 'game' ? 'star' : sh.source === 'dating' ? 'heart' : 'link';
  const lines = sh.items?.length ? sh.items.slice(0, 3).map(i => `${i.name}：${i.text}`) : [sh.desc];
  return h(
    'button',
    { class: 'sp-share', onclick: onOpen, 'aria-label': `分享：${sh.title}` },
    h('div', { class: 'sp-share-title' }, sh.title),
    h('div', { class: 'sp-share-body' }, h('div', { class: 'sp-share-desc' }, lines.filter(Boolean).join('\n')), sh.items?.length ? null : h('span', { class: 'sp-share-ic' }, icon(glyph, 20))),
    h('div', { class: 'sp-share-foot' }, sh.author ? `${src} · ${sh.author}` : src),
  );
}

/** 点开分享卡片：是好物、广场、朋友圈、音乐、书里的实物就直接打开它，否则看详情 */
export function openShareTarget(phone: Phone, pane: Pane, sh: ShareContent, withId?: string): void {
  const s = phone.app.state;
  const ref = sh.ref ?? '';
  if (s && ref) {
    if (sh.source === 'shop' && shopState(s, phone.app.chat()).items.has(ref)) return void pane.push(itemView(ref));
    if (sh.source === 'square' && squareState(s, phone.app.chat()).posts.has(ref)) return void pane.push(postView(ref));
    if (sh.source === 'moment') return void pane.push(momentsView);
    if (sh.source === 'book') return void pane.push(bookView(ref.split('|')[0]!));
    if (sh.source === 'game' && ref.startsWith('invite:')) return void (withId ? startGameWith(phone, ref.slice(7) as GameKind, withId) : pane.push(gamesApp));
    if (sh.source === 'music') {
      void getTrack(ref).then(t => {
        if (!t) return pane.push(shareDetailView(sh));
        void player.play(ref, [ref]);
        phone.toast(`在放《${t.title}》`);
        pane.push(musicApp);
      });
      return;
    }
  }
  pane.push(shareDetailView(sh));
}

export function shareDetailView(sh: ShareContent) {
  return (phone: Phone): View => {
    const src = SHARE_SOURCES[sh.source] ?? sh.source;
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      nav(phone, src),
      h(
        'div',
        { class: 'sp-app-body sp-form sp-share-detail' },
        h('h2', { class: 'sp-share-h' }, sh.title),
        sh.author ? h('div', { class: 'sp-hint' }, `来自 ${sh.author}`) : null,
        sh.items?.length
          ? h('ul', { class: 'sp-list sp-rounded' }, sh.items.map(i => h('li', null, h('div', { class: 'sp-row sp-row-compact sp-row-top-align' }, avatar(i.name, 32), h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-sub' }, i.name), h('div', { class: 'sp-wrap' }, i.text))))))
          : h('p', { class: 'sp-share-text' }, sh.desc || '（没有更多内容）'),
        h('button', { class: 'sp-btn-primary', onclick: () => openShare(phone, sh) }, '转发给朋友'),
      ),
    );
    return { el };
  };
}

/** 选择分享 / 转发的去处：最近会话 + 其他联系人；选中后可以写附言 */
export function shareTargetView(title: string, send: (where: { dm?: string; group?: string }, note: string) => Promise<{ ok: boolean; reason?: string }>) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const s = app.state;
    const body = h('div', { class: 'sp-app-body' });
    const pick = async (where: { dm?: string; group?: string }, name: string) => {
      const v = await sheet(phone, `发送给 ${name}`, [{ label: '附言（可选）', placeholder: '说点什么' }], '发送');
      if (!v) return;
      const r = await send(where, v[0] ?? '');
      if (!r.ok) return phone.toast(r.reason ?? '发送失败');
      phone.toast('已发送');
      back();
    };
    if (!s) body.append(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    else {
      const convs = convList(s, app.chat()).filter(c => (c.group ? c.group.userIn : c.person && s.contacts[c.person.id] && !s.contacts[c.person.id]!.blocked));
      const inConv = new Set(convs.filter(c => !c.group).map(c => c.key));
      const others = Object.values(s.people).filter(p => s.contacts[p.id] && !s.contacts[p.id]!.blocked && !inConv.has(p.id));
      const row = (av: HTMLElement, name: string, onclick: () => void) => h('li', null, h('button', { class: 'sp-row sp-row-compact', onclick }, av, h('div', { class: 'sp-row-main' }, h('span', { class: 'sp-row-name' }, name))));
      body.append(
        ...nn(
        convs.length ? h('div', { class: 'sp-section-title sp-pad' }, '最近聊天') : null,
        convs.length ? h('ul', { class: 'sp-list' }, convs.map(c => row(c.group ? groupAvatar(c.group.members.map(m => s.people[m]?.name ?? '?'), 40) : pav(s, c.key, 40), c.title, () => void pick(c.group ? { group: c.key } : { dm: c.key }, c.title)))) : null,
        others.length ? h('div', { class: 'sp-section-title sp-pad' }, '联系人') : null,
        others.length ? h('ul', { class: 'sp-list' }, others.map(p => row(pav(s, p.id, 40), displayName(s, p.id), () => void pick({ dm: p.id }, displayName(s, p.id))))) : null,
        !convs.length && !others.length ? h('div', { class: 'sp-empty' }, '还没有可以分享的联系人') : null,
        ),
      );
    }
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, title), body);
    return { el };
  };
}

/** 任何 App 都可以调用：把内容分享到私聊或群聊（会显示选择会话的页面） */
export function openShare(phone: Phone, share: ShareContent): void {
  phone.activePane.push(shareTargetView('分享给', (where, note) => phone.app.sendShare(where, share, note)));
}

/** 选一个人（拍一拍、@ 等） */
export function pickPerson(phone: Phone, title: string, people: { id: string; name: string }[]): Promise<string | null> {
  return new Promise(resolve => {
    // 弹窗在用户操作时打开：放在当前看得见的屏上
    const pane = phone.activePane;
    const close = (v: string | null) => {
      mask.remove();
      resolve(v);
    };
    const mask = h(
      'div',
      { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && close(null) },
      h(
        'div',
        { class: 'sp-sheet sp-action-sheet', role: 'dialog', 'aria-label': title },
        h('div', { class: 'sp-sheet-title' }, title),
        h('div', { class: 'sp-action-list' }, people.map(p => h('button', { class: 'sp-action-item', onclick: () => close(p.id) }, p.name))),
        h('button', { class: 'sp-action-item sp-action-cancel', onclick: () => close(null) }, '取消'),
      ),
    );
    pane.el.append(mask);
  });
}

// ---------- 红包 ----------

/** 拆红包的信封（WeChat 式的“开”） */
function openEnvelope(phone: Phone, pane: Pane, s: Archive, from: string, note: string, onOpen: () => Promise<void>): void {
  const openBtn = h('button', { class: 'sp-env-open', 'aria-label': '开' }, '開') as HTMLButtonElement;
  const mask = h(
    'div',
    { class: 'sp-sheet-mask sp-env-mask', onclick: (e: Event) => e.target === mask && mask.remove() },
    h(
      'div',
      { class: 'sp-env', role: 'dialog', 'aria-label': '红包' },
      h('button', { class: 'sp-env-close', 'aria-label': '关闭', onclick: () => mask.remove() }, icon('close', 18)),
      h('div', { class: 'sp-env-from' }, pav(s, from, 30), h('span', null, `${displayName(s, from)}发出的红包`)),
      h('div', { class: 'sp-env-note' }, note || '恭喜发财，大吉大利'),
      openBtn,
    ),
  );
  openBtn.addEventListener('click', async () => {
    openBtn.disabled = true;
    openBtn.classList.add('sp-spin');
    await onOpen();
    mask.remove();
  });
  pane.el.append(mask);
}

function redPacketComposeView(where: { dm?: string; group?: string }) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const s = app.state;
    const w = s ? walletState(s, app.chat()) : null;
    const isGroup = !!where.group;
    const g = s && where.group ? groupStates(s, app.chat()).get(where.group) : undefined;
    let mode: 'lucky' | 'normal' | 'exclusive' = 'lucky';
    /** 专属红包给谁（4.4） */
    let forId: string | null = null;
    const amount = h('input', { class: 'sp-rp-input', inputmode: 'decimal', placeholder: '0.00', 'aria-label': '金额' }) as HTMLInputElement;
    const count = h('input', { class: 'sp-rp-input', inputmode: 'numeric', placeholder: '填写个数', value: g ? String(Math.max(1, g.members.length)) : '1', 'aria-label': '红包个数' }) as HTMLInputElement;
    const noteInput = h('input', { class: 'sp-rp-note', placeholder: '恭喜发财，大吉大利', maxlength: 30 }) as HTMLInputElement;
    const total = h('div', { class: 'sp-rp-total' });
    const modeLabel = h('span', { class: 'sp-rp-label' });
    const modeBtn = h('button', { class: 'sp-link sp-rp-mode' });
    const forBtn = h('button', { class: 'sp-link sp-rp-mode sp-rp-for' });
    const countRow = h('label', { class: 'sp-rp-row' }, h('span', { class: 'sp-rp-label' }, '红包个数'), count, h('span', { class: 'sp-rp-unit' }, '个'));
    const opId = newId('op');
    const cur = w?.currency ?? '¥';
    const calc = () => {
      const a = Number(amount.value) || 0;
      const n = isGroup && mode !== 'exclusive' ? Math.max(1, Math.floor(Number(count.value) || 1)) : 1;
      const sum = isGroup && mode === 'normal' ? a * n : a;
      total.textContent = `${cur}${sum.toFixed(2)}`;
      modeLabel.textContent = isGroup ? (mode === 'lucky' ? '总金额' : mode === 'exclusive' ? '金额' : '单个金额') : '金额';
      modeBtn.textContent = mode === 'lucky' ? '当前为拼手气红包，改为普通红包' : mode === 'normal' ? '当前为普通红包，改为拼手气红包' : '改回拼手气红包';
      forBtn.textContent = mode === 'exclusive' && forId && s ? `专属红包：给 ${displayName(s, forId)}（点这里换人）` : '发专属红包（只有一个人能领）';
      countRow.style.display = mode === 'exclusive' ? 'none' : '';
      return { sum, n };
    };
    modeBtn.addEventListener('click', () => {
      mode = mode === 'lucky' ? 'normal' : 'lucky';
      forId = null;
      calc();
    });
    forBtn.addEventListener('click', async () => {
      if (!s || !g) return;
      const v = await pickPerson(phone, '专属红包发给谁？', g.members.filter(id => id !== 'user').map(id => ({ id, name: displayName(s, id) })));
      if (!v) return;
      forId = v;
      mode = 'exclusive';
      calc();
    });
    amount.addEventListener('input', calc);
    count.addEventListener('input', calc);
    calc();
    const submit = h('button', { class: 'sp-btn-primary sp-btn-packet' }, '塞钱进红包') as HTMLButtonElement;
    submit.addEventListener('click', async () => {
      const { sum, n } = calc();
      if (!(sum > 0)) return phone.toast('请填写金额');
      if (!(await ask(`从零钱支付 ${cur}${sum.toFixed(2)}？`))) return;
      submit.disabled = true;
      if (mode === 'exclusive' && !forId) return phone.toast('先选专属红包发给谁');
      const r = await app.sendRedPacket(where, sum.toFixed(2), n, mode, noteInput.value, opId, forId ?? undefined);
      submit.disabled = false;
      if (!r.ok) return phone.toast(r.reason);
      back();
    });
    const el = h(
      'div',
      { class: 'sp-app-screen sp-rp-screen' },
      nav(phone, '发红包'),
      h(
        'div',
        { class: 'sp-app-body sp-form' },
        !w?.initialized ? h('p', { class: 'sp-hint' }, '还没有设置零钱余额，先去“我 → 钱包”设置。') : null,
        isGroup ? countRow : null,
        h('label', { class: 'sp-rp-row' }, modeLabel, h('span', { class: 'sp-rp-unit' }, cur), amount),
        isGroup ? modeBtn : null,
        isGroup ? forBtn : null,
        h('label', { class: 'sp-rp-row' }, noteInput),
        total,
        submit,
        w?.initialized ? h('p', { class: 'sp-hint sp-center' }, `零钱可用 ${formatMoney(w.available, cur)}`) : null,
        h('p', { class: 'sp-hint sp-center' }, '未被领取的部分在零钱里显示为“冻结”，超过 24 小时（剧情时间）没领完会退回零钱。'),
      ),
    );
    requestAnimationFrame(() => amount.focus());
    return { el };
  };
}

export function redPacketDetailView(packetId: string) {
  return (phone: Phone): View => {
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-rp-detail' });
    const el = h('div', { class: 'sp-app-screen sp-rp-screen-detail' }, nav(phone, ''), body);
    const render = () => {
      const s = app.state;
      const p = s ? redPacketStates(s, app.chat()).get(packetId) : undefined;
      if (!s || !p) return body.replaceChildren(h('div', { class: 'sp-empty' }, '这个红包已不存在（可能剧情已回退）'));
      const cur = walletState(s, app.chat()).currency;
      const mine = p.grabs.find(g => g.actor === 'user');
      const finished = p.grabs.length >= p.shares.length;
      const best = luckiest(p.grabs, finished, p.mode === 'lucky', p.count);
      const got = p.grabs.reduce((n, g) => n + g.amount, 0);
      body.replaceChildren(
        ...nn(
          h('div', { class: 'sp-rp-head' }),
          h('div', { class: 'sp-rp-from' }, pav(s, p.from, 44), h('div', { class: 'sp-rp-from-name' }, `${displayName(s, p.from)}发出的红包`), p.mode === 'lucky' && p.count > 1 ? h('span', { class: 'sp-rp-tag' }, '拼') : p.for ? h('span', { class: 'sp-rp-tag' }, '专属') : null),
          p.for ? h('div', { class: 'sp-rp-sub' }, `专属红包，只有${p.for === 'user' ? '你' : ` ${displayName(s, p.for)} `}能领`) : null,
          h('div', { class: 'sp-rp-note2' }, p.note),
          mine ? h('div', { class: 'sp-rp-big' }, formatMoney(mine.amount, cur)) : null,
          mine ? h('div', { class: 'sp-rp-sub' }, '已存入零钱') : !finished && p.from !== 'user' ? null : null,
          h('div', { class: 'sp-rp-summary' }, `${p.count} 个红包共 ${formatMoney(p.total, cur)}，${finished ? '已全部领完' : `已领取 ${p.grabs.length}/${p.count} 个，共 ${formatMoney(got, cur)}`}${p.expired ? `；超过 24 小时没领完，${formatMoney(p.refunded ?? 0, cur)} 已退回${p.from === 'user' ? '你的零钱' : `给${displayName(s, p.from)}`}` : ''}`),
          p.grabs.length
            ? h(
                'ul',
                { class: 'sp-list sp-rounded' },
                p.grabs.map(g =>
                  h(
                    'li',
                    null,
                    h('div', { class: 'sp-row sp-row-compact' }, pav(s, g.actor, 36), h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-name' }, displayName(s, g.actor))), h('div', { class: 'sp-rp-amt' }, formatMoney(g.amount, cur), best?.eventId === g.eventId ? h('em', null, '手气最佳') : null)),
                  ),
                ),
              )
            : h('div', { class: 'sp-empty' }, '还没有人领取'),
        ),
      );
    };
    render();
    return { el, update: render };
  };
}
