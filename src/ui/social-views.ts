import { newId } from '../core/archive.ts';
import { dmConvId } from '../core/apply.ts';
import { formatMoney, groupConvId, groupStates, transferStates, visibleMoments, walletState, type Moment } from '../core/social.ts';
import { convMessages, displayName, type DisplayMessage } from '../core/views.ts';
import * as host from '../host/st.ts';
import { saveSettings } from '../host/st.ts';
import { imageUrl, pickImage } from './assets.ts';
import { avatar, avatarColor, h, icon } from './dom.ts';
import type { Phone, View } from './phone.ts';

// ---------- 小工具 ----------

const nn = (...xs: (Node | null | undefined | false)[]): Node[] => xs.filter((x): x is Node => !!x);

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

function nav(phone: Phone, title: string | HTMLElement, ...right: (HTMLElement | null)[]): HTMLElement {
  return h(
    'header',
    { class: 'sp-nav' },
    phone.backButton(phone.creating),
    typeof title === 'string' ? h('div', { class: 'sp-nav-title' }, title) : title,
    h('div', { class: 'sp-nav-right' }, right),
  );
}

/** 群头像：最多四个成员首字拼成的小方块 */
export function groupAvatar(names: string[], size = 46): HTMLElement {
  return h(
    'div',
    { class: 'sp-gavatar', style: { width: `${size}px`, height: `${size}px`, gridTemplateRows: '1fr 1fr' } },
    names.slice(0, 4).map((n, i, all) =>
      h(
        'span',
        {
          style: {
            background: avatarColor(n),
            // 两人：对角摆放；三人：上面一个居中
            ...(all.length === 1 ? { gridArea: '1 / 1 / 3 / 3', fontSize: '18px' } : all.length === 2 ? { gridArea: i === 0 ? '1 / 1' : '2 / 2' } : all.length === 3 && i === 0 ? { gridColumn: '1 / 3', width: '50%', justifySelf: 'center' } : {}),
          },
        },
        Array.from(n)[0] ?? '',
      ),
    ),
  );
}

/** 在手机里弹出的简单输入框，替代浏览器 prompt，避免挡住整个页面 */
export function sheet(
  phone: Phone,
  title: string,
  fields: { label: string; placeholder?: string; value?: string; multiline?: boolean }[],
  okText: string,
  check?: { label: string; key: string },
): Promise<string[] | null> {
  return new Promise(resolve => {
    const pane = phone.creating;
    const inputs = fields.map(f =>
      f.multiline
        ? (h('textarea', { class: 'sp-field', rows: 3, placeholder: f.placeholder ?? '', value: f.value ?? '' }) as HTMLTextAreaElement)
        : (h('input', { class: 'sp-field', placeholder: f.placeholder ?? '', value: f.value ?? '' }) as HTMLInputElement),
    );
    const checkbox = h('input', { type: 'checkbox', class: 'sp-check' }) as HTMLInputElement;
    const close = (v: string[] | null) => {
      el.remove();
      resolve(v);
    };
    const el = h(
      'div',
      { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === el && close(null) },
      h(
        'div',
        { class: 'sp-sheet', role: 'dialog', 'aria-label': title },
        h('div', { class: 'sp-sheet-title' }, title),
        fields.map((f, i) => h('label', { class: 'sp-label' }, f.label, inputs[i]!)),
        check ? h('label', { class: 'sp-check-row' }, checkbox, check.label) : null,
        h(
          'div',
          { class: 'sp-sheet-btns' },
          h('button', { class: 'sp-btn-plain', onclick: () => close(null) }, '取消'),
          h('button', { class: 'sp-btn-primary', onclick: () => close([...inputs.map(x => x.value), ...(check ? [checkbox.checked ? check.key : ''] : [])]) }, okText),
        ),
      ),
    );
    pane.el.append(el);
    inputs[0]?.focus();
  });
}

// ---------- 会话（私聊 / 群聊） ----------

export type ConvRef = { kind: 'dm'; id: string } | { kind: 'group'; id: string };

export function chatView(personId: string) {
  return convView({ kind: 'dm', id: personId });
}

export function groupChatView(groupId: string) {
  return convView({ kind: 'group', id: groupId });
}

function convView(ref: ConvRef) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const isGroup = ref.kind === 'group';
    const convId = isGroup ? groupConvId(ref.id) : dmConvId(ref.id);
    const title = h('div', { class: 'sp-nav-title' });
    const typing = h('div', { class: 'sp-typing sp-hidden' }, isGroup ? '有人正在输入…' : '对方正在输入…');
    const list = h('div', { class: 'sp-msgs', role: 'log', 'aria-live': 'polite' });
    const newPill = h('button', { class: 'sp-newpill sp-hidden', onclick: () => scrollBottom(true) }, '有新消息 ↓');
    const input = h('textarea', { class: 'sp-input', rows: 1, placeholder: '发消息', 'aria-label': '输入消息' }) as HTMLTextAreaElement;
    input.value = loadDraft(convId);
    const sendBtn = h('button', { class: 'sp-send', 'aria-label': '发送' }, icon('send', 20));
    const plusBtn = h('button', { class: 'sp-plus', 'aria-label': '更多功能', 'aria-expanded': 'false' }, icon('plus', 20));
    const note = h('div', { class: 'sp-blocked sp-hidden' });
    const menu = h('div', { class: 'sp-menu sp-hidden', role: 'menu' });
    const replyBar = h('div', { class: 'sp-replybar sp-hidden' });
    let replyTo: string | undefined;
    const tools = h(
      'div',
      { class: 'sp-tools sp-hidden' },
      h('button', { class: 'sp-tool', onclick: () => void sendImage() }, h('span', { class: 'sp-tool-ic' }, icon('photo', 24)), '图片'),
      isGroup ? null : h('button', { class: 'sp-tool', onclick: () => (toggleTools(false), pane.push(transferView(ref.id))) }, h('span', { class: 'sp-tool-ic' }, icon('wallet', 24)), '转账'),
    );
    const wrap = h('div', { class: 'sp-msgs-wrap sp-chat-bg' }, list, newPill);
    const el = h(
      'div',
      { class: 'sp-app-screen sp-chat' },
      nav(
        phone,
        title,
        h('button', { class: 'sp-nav-btn', title: '刷新这个会话（调用一次模型）', 'aria-label': '刷新', onclick: () => doRefresh() }, icon('refresh')),
        h('button', { class: 'sp-nav-btn', 'aria-label': '更多', onclick: () => toggleMenu() }, icon('more')),
      ),
      menu,
      wrap,
      typing,
      note,
      replyBar,
      h('div', { class: 'sp-composer' }, plusBtn, input, sendBtn),
      tools,
    );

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

    const transferCard = (m: DisplayMessage) => {
      const s = app.state!;
      const cur = walletState(s, app.chat()).currency;
      const t = m.transfer;
      // 卡片文字参考常见聊天软件：未处理时显示备注或“请收款”，处理后显示“已收款 / 已被接收 / 已退还”
      const line =
        m.status === 'needs_info'
          ? '待你确认'
          : !t
            ? ''
            : t.status === 'pending'
              ? m.text || (m.mine ? `你发起了一笔转账` : '请收款')
              : t.status === 'accepted'
                ? m.mine
                  ? '已被接收'
                  : '已收款'
                : m.mine
                  ? '已被退还'
                  : '已退还';
      const done = t && t.status !== 'pending';
      const card = h(
        'button',
        {
          class: `sp-transfer${done ? ' sp-done' : ''}${m.mine ? ' sp-tf-mine' : ' sp-tf-other'}`,
          'aria-label': `转账 ${formatMoney(t?.amount ?? m.amount ?? 0, cur)}，${line}`,
          onclick: () => t && pane.push(transferDetailView(t.id)),
          oncontextmenu: (e: MouseEvent) => (e.preventDefault(), msgMenu(m)),
        },
        h(
          'div',
          { class: 'sp-transfer-top' },
          h('span', { class: 'sp-transfer-ic' }, icon(done ? (t?.status === 'accepted' ? 'check' : 'undo') : 'exchange', 22)),
          h('div', { class: 'sp-transfer-txt' }, h('div', { class: 'sp-transfer-amt' }, formatMoney(t?.amount ?? m.amount ?? 0, cur)), h('div', { class: 'sp-transfer-note' }, line)),
        ),
        h('div', { class: 'sp-transfer-foot' }, '转账'),
      );
      const actions: HTMLElement[] = [];
      if (m.status === 'needs_info' && m.mine)
        actions.push(
          h('span', null, m.reason ?? '需要确认'),
          h('button', { onclick: () => void app.confirmTransfer(m.eventId).then(r => !r.ok && phone.toast(r.reason)) }, '确认转账'),
          h('button', { onclick: () => void app.discardPending(m.eventId) }, '不转'),
        );
      return h('div', null, card, actions.length ? h('div', { class: 'sp-pending-bar' }, actions) : null);
    };

    const sameRun = (x?: DisplayMessage, y?: DisplayMessage) => !!x && !!y && x.kind !== 'system' && y.kind !== 'system' && x.actor === y.actor;
    const bubble = (m: DisplayMessage, prev?: DisplayMessage, next?: DisplayMessage) => {
      const s = app.state!;
      if (m.kind === 'system') return h('div', { class: 'sp-sysmsg' }, m.text);
      // 同一个人连续发言合并成一组：组内间距更小，只有最后一条有“尾巴”圆角
      const runCls = `${sameRun(prev, m) ? '' : ' sp-run-first'}${sameRun(m, next) ? '' : ' sp-run-last'}`;
      const pending = m.status === 'needs_info';
      const avatars = isGroup || phone.settings.theme.showAvatars;
      const showHead = avatars && (isGroup ? !m.mine && prev?.actor !== m.actor : true);
      const body =
        m.kind === 'transfer'
          ? transferCard(m)
          : h(
              'div',
              { class: `sp-bubble${m.kind === 'image' ? ' sp-imgmsg' : ''}`, tabindex: 0, oncontextmenu: (e: MouseEvent) => (e.preventDefault(), msgMenu(m)) },
              m.replyTo ? h('div', { class: 'sp-quote' }, `${displayName(s, m.replyTo.actor)}：${m.replyTo.text}`) : null,
              m.kind === 'image' ? h('span', { class: 'sp-imgmsg-label' }, '图片') : null,
              m.text,
            );
      const node = h(
        'div',
        { class: `sp-msg ${m.mine ? 'sp-mine' : 'sp-other'}${pending ? ' sp-pending' : ''}${isGroup ? ' sp-ingroup' : ''}${runCls}`, dataset: { id: m.eventId } },
        avatars && !m.mine ? h('div', { class: 'sp-msg-av' }, showHead && (isGroup ? true : !sameRun(prev, m)) ? avatar(s.people[m.actor]?.name ?? '?', 36) : null) : null,
        h('div', { class: 'sp-msg-col' }, showHead && isGroup && !m.mine ? h('div', { class: 'sp-msg-name' }, displayName(s, m.actor)) : null, body),
        avatars && m.mine ? h('div', { class: 'sp-msg-av' }, !sameRun(prev, m) ? avatar(host.names().user, 36) : null) : null,
      );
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

    const closeMenu = () => menu.classList.add('sp-hidden');
    const msgMenu = (m: DisplayMessage) => {
      menu.replaceChildren(
        ...nn(isGroup ? h('button', { role: 'menuitem', onclick: () => (closeMenu(), setReply(m)) }, '引用回复') : null,
        h('button', { role: 'menuitem', onclick: () => (closeMenu(), void app.deleteMessage(m.eventId)) }, '删除（只从我的手机移除）'),
        h(
          'button',
          {
            role: 'menuitem',
            onclick: async () => {
              closeMenu();
              const r = await app.revoke(m.eventId);
              if (r.needsRollback) {
                if (confirm('这条互动已经被之后的正文计入（可能已影响好感等变量）。\n精确撤销需要回退剧情到它之前。\n\n仍然只作废手机里的这条记录吗？')) await app.revoke(m.eventId, true);
              } else if (!r.ok && r.reason) phone.toast(r.reason);
            },
          },
          '撤销这条互动（当作没发生）',
        ),
        h('button', { role: 'menuitem', onclick: () => closeMenu() }, '取消')),
      );
      menu.classList.remove('sp-hidden');
    };
    const setReply = (m: DisplayMessage | null) => {
      replyTo = m?.eventId;
      replyBar.classList.toggle('sp-hidden', !m);
      if (m) {
        const s = app.state!;
        replyBar.replaceChildren(h('span', null, `回复 ${displayName(s, m.actor)}：${m.text}`), h('button', { 'aria-label': '取消引用', onclick: () => setReply(null) }, icon('close', 14)));
        input.focus();
      }
    };

    const bgItems = () => [
      h(
        'button',
        {
          role: 'menuitem',
          onclick: async () => {
            closeMenu();
            try {
              const id = await pickImage();
              if (!id) return;
              phone.settings.convBgs[bgKey] = id;
              saveSettings();
              void applyConvBg();
            } catch (e) {
              phone.toast((e as Error).message);
            }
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

    const toggleMenu = () => {
      const s = app.state;
      if (!s) return;
      if (isGroup) {
        const g = groupStates(s, app.chat()).get(ref.id);
        menu.replaceChildren(
          ...nn(h('button', { role: 'menuitem', onclick: () => (closeMenu(), pane.push(groupInfoView(ref.id))) }, `群聊信息 · 成员（${(g?.members.length ?? 0) + (g?.userIn ? 1 : 0)}）`),
          ...bgItems(),
          g?.userIn
            ? h(
                'button',
                {
                  role: 'menuitem',
                  class: 'sp-danger',
                  onclick: () => {
                    closeMenu();
                    if (confirm('退出群聊？此前的聊天记录会保留，之后收不到这个群的新消息。')) void app.leaveGroup(ref.id).then(r => phone.toast(r.ok ? '已退出群聊' : r.reason));
                  },
                },
                '退出群聊',
              )
            : null,
          h(
            'button',
            {
              role: 'menuitem',
              onclick: () => {
                closeMenu();
                if (confirm('删除这个会话？只从你的手机移除，不改变已发生的剧情。')) void app.deleteConversation(convId).then(() => back());
              },
            },
            '删除会话',
          ),
          h('button', { role: 'menuitem', onclick: () => closeMenu() }, '取消')),
        );
      } else {
        const blocked = !!s.contacts[ref.id]?.blocked;
        menu.replaceChildren(
          ...nn(h('button', { role: 'menuitem', onclick: () => (closeMenu(), phone.openDetail(pane, phone.personViewFactory!(ref.id))) }, '联系人资料'),
          ...bgItems(),
          h(
            'button',
            { role: 'menuitem', onclick: () => (closeMenu(), void app.setBlocked(ref.id, !blocked).then(r => phone.toast(r.ok ? (blocked ? '已解除拉黑' : '已拉黑（只在本 App 生效）') : r.reason))) },
            blocked ? '解除拉黑' : '拉黑（只在本 App）',
          ),
          h(
            'button',
            {
              role: 'menuitem',
              onclick: () => {
                closeMenu();
                if (confirm('删除这个会话？只从你的手机移除，不会撤回对方收到的消息，也不改变已发生的剧情。')) void app.deleteConversation(convId).then(() => back());
              },
            },
            '删除会话',
          ),
          h('button', { role: 'menuitem', onclick: () => closeMenu() }, '取消')),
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

    const sendText = async (text: string, kind: 'text' | 'image') => {
      const opId = newId('op');
      return isGroup ? app.groupSend(ref.id, text, opId, kind, replyTo) : app.send(ref.id, text, opId, kind);
    };

    const send = async () => {
      const text = input.value;
      if (!text.trim()) return;
      sendBtn.disabled = true;
      const r = await sendText(text, 'text');
      sendBtn.disabled = false;
      if (r.ok) {
        // 只清掉刚发出的内容；发送期间玩家继续输入的保留
        if (input.value === text) input.value = '';
        saveDraft(convId, input.value);
        setReply(null);
        autosize();
        scrollBottom(true);
      } else phone.toast(r.reason);
    };

    const sendImage = async () => {
      toggleTools(false);
      const v = await sheet(phone, '发送图片', [{ label: '用一句话描述这张图片', placeholder: '例如：窗外的晚霞，橘粉色的云', multiline: true }], '发送');
      const desc = v?.[0]?.trim();
      if (!desc) return;
      const r = await sendText(desc, 'image');
      if (!r.ok) phone.toast(r.reason);
      else scrollBottom(true);
    };

    const toggleTools = (open = tools.classList.contains('sp-hidden')) => {
      tools.classList.toggle('sp-hidden', !open);
      plusBtn.setAttribute('aria-expanded', String(open));
    };
    plusBtn.addEventListener('click', () => toggleTools());
    sendBtn.addEventListener('click', () => void send());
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
    input.addEventListener('input', () => {
      saveDraft(convId, input.value);
      autosize();
    });

    const update = () => {
      const s = app.state;
      if (!s) return;
      let blockedText = '';
      if (isGroup) {
        const g = groupStates(s, app.chat()).get(ref.id);
        title.textContent = g ? `${g.name}（${g.members.length + 1}）` : '群聊';
        if (g && !g.userIn) blockedText = '你已退出这个群，之后收不到新消息；此前的记录仍然保留。';
      } else {
        title.textContent = displayName(s, ref.id);
        if (s.contacts[ref.id]?.blocked) blockedText = '你已在本 App 拉黑对方，解除后才能发消息。';
      }
      note.textContent = blockedText;
      note.classList.toggle('sp-hidden', !blockedText);
      input.disabled = !!blockedText;
      sendBtn.disabled = !!blockedText;
      plusBtn.toggleAttribute('disabled', !!blockedText);
      typing.classList.toggle('sp-hidden', !app.typing.has(ref.id));
      const msgs = convMessages(s, app.chat(), convId);
      const next = new Map(msgs.map(m => [m.eventId, `${m.status}|${m.text}|${m.transfer?.status ?? ''}`]));
      const same = next.size === rendered.size && [...next].every(([k, v]) => rendered.get(k) === v);
      if (!same) {
        const hadNew = msgs.some(m => !rendered.has(m.eventId) && !m.mine);
        const wasBottom = atBottom;
        const keep = list.scrollTop;
        list.replaceChildren(...(msgs.length ? msgs.map((m, i) => bubble(m, msgs[i - 1], msgs[i + 1])) : [h('div', { class: 'sp-empty sp-chat-empty' }, '还没有消息，打个招呼吧')]));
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

// ---------- 发起群聊 / 群信息 ----------

export function createGroupView(phone: Phone): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const s = app.state;
  const name = h('input', { class: 'sp-field', placeholder: '群名称（可选）', maxlength: 40 }) as HTMLInputElement;
  const picks = new Set<string>();
  const people = s ? Object.values(s.people).filter(p => s.contacts[p.id] && !s.contacts[p.id]!.blocked) : [];
  const el = h(
    'div',
    { class: 'sp-app-screen' },
    nav(phone, '发起群聊'),
    h(
      'div',
      { class: 'sp-app-body sp-form' },
      h('div', { class: 'sp-section-title' }, '群名称'),
      name,
      h('div', { class: 'sp-section-title' }, '选择联系人（至少两位）'),
      people.length
        ? h(
            'ul',
            { class: 'sp-list sp-rounded' },
            people.map(p =>
              h(
                'li',
                null,
                h(
                  'label',
                  { class: 'sp-row' },
                  h('input', { type: 'checkbox', class: 'sp-check', onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? picks.add(p.id) : picks.delete(p.id)) }),
                  avatar(p.name, 36),
                  h('div', { class: 'sp-row-main' }, h('span', { class: 'sp-row-name' }, displayName(s!, p.id))),
                ),
              ),
            ),
          )
        : h('div', { class: 'sp-empty' }, '先在通讯录添加联系人'),
      h(
        'button',
        {
          class: 'sp-btn-primary',
          onclick: async () => {
            const r = await app.createGroup(name.value, [...picks]);
            if (!r.ok) return phone.toast(r.reason);
            back();
            const gid = [...groupStates(app.state!, app.chat()).values()].sort((x, y) => y.createdSeq - x.createdSeq)[0]?.id;
            if (gid) phone.openDetail(phone.creating, groupChatView(gid));
          },
        },
        '创建群聊',
      ),
    ),
  );
  return { el };
}

function groupInfoView(groupId: string) {
  return (phone: Phone): View => {
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-form' });
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '群聊信息'), body);
    let mode: 'view' | 'invite' | 'kick' = 'view';
    const picks = new Set<string>();
    const render = () => {
      const s = app.state;
      const g = s ? groupStates(s, app.chat()).get(groupId) : undefined;
      if (!s || !g) return body.replaceChildren(h('div', { class: 'sp-empty' }, '群聊不存在'));
      const { user } = host.names();
      const isOwner = g.owner === 'user';
      const others = Object.values(s.people).filter(p => s.contacts[p.id] && !s.contacts[p.id]!.blocked && !g.members.includes(p.id));
      const member = (id: string, label: string, ownerTag: boolean) =>
        h('div', { class: 'sp-member' }, avatar(id === 'user' ? user : (s.people[id]?.name ?? '?'), 48), h('span', null, label), ownerTag ? h('em', { class: 'sp-owner' }, '群主') : null);
      const pickList = (ids: string[]) =>
        h(
          'ul',
          { class: 'sp-list sp-rounded' },
          ids.map(id =>
            h(
              'li',
              null,
              h(
                'label',
                { class: 'sp-row sp-row-compact' },
                h('input', { type: 'checkbox', class: 'sp-check', onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? picks.add(id) : picks.delete(id)) }),
                avatar(s.people[id]?.name ?? '?', 36),
                h('span', { class: 'sp-row-name' }, displayName(s, id)),
              ),
            ),
          ),
        );
      const parts: (Node | null)[] = [
        h(
          'div',
          { class: 'sp-members-card' },
          h('div', { class: 'sp-members' }, member('user', user, isOwner), ...g.members.map(m => member(m, displayName(s, m), g.owner === m))),
          g.userIn
            ? h(
                'div',
                { class: 'sp-member-actions' },
                h('button', { class: 'sp-mini-btn', disabled: !others.length, onclick: () => ((mode = 'invite'), picks.clear(), render()) }, '＋ 邀请'),
                isOwner ? h('button', { class: 'sp-mini-btn sp-danger', disabled: !g.members.length, onclick: () => ((mode = 'kick'), picks.clear(), render()) }, '－ 移出') : null,
              )
            : null,
        ),
      ];
      if (mode === 'invite' && g.userIn) {
        parts.push(
          h('div', { class: 'sp-section-title' }, '选择要邀请的联系人'),
          pickList(others.map(p => p.id)),
          h('div', { class: 'sp-sheet-btns' }, h('button', { class: 'sp-btn-plain', onclick: () => ((mode = 'view'), render()) }, '取消'), h('button', { class: 'sp-btn-primary', onclick: async () => { const r = await app.inviteToGroup(groupId, [...picks]); phone.toast(r.ok ? '已邀请' : r.reason); if (r.ok) { mode = 'view'; render(); } } }, '邀请')),
        );
      } else if (mode === 'kick' && isOwner) {
        parts.push(
          h('div', { class: 'sp-section-title' }, '选择要移出的成员'),
          pickList(g.members),
          h('div', { class: 'sp-sheet-btns' }, h('button', { class: 'sp-btn-plain', onclick: () => ((mode = 'view'), render()) }, '取消'), h('button', { class: 'sp-btn-primary sp-btn-danger', onclick: async () => { const r = await app.kickFromGroup(groupId, [...picks]); phone.toast(r.ok ? '已移出' : r.reason); if (r.ok) { mode = 'view'; render(); } } }, '移出')),
        );
      }
      parts.push(
        h(
          'div',
          { class: 'sp-cells sp-grouped sp-mt' },
          h(
            'button',
            {
              class: 'sp-cell sp-cell-row',
              disabled: !g.userIn,
              onclick: async () => {
                const v = await sheet(phone, '修改群名', [{ label: '群名', value: g.name }], '保存');
                if (!v) return;
                const r = await app.renameGroup(groupId, v[0] ?? '');
                phone.toast(r.ok ? '群名已修改' : r.reason);
                render();
              },
            },
            h('span', { class: 'sp-cell-text' }, '群聊名称'),
            h('span', { class: 'sp-cell-val' }, g.name),
            h('span', { class: 'sp-chev' }, '›'),
          ),
        ),
        !isOwner && g.userIn ? h('p', { class: 'sp-hint sp-center' }, '只有群主可以移出成员') : null,
      );
      body.replaceChildren(...parts.filter((x): x is Node => !!x));
    };
    render();
    return { el, update: () => mode === 'view' && render() };
  };
}

// ---------- 转账 ----------

export function transferView(personId: string) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const s = app.state;
    const w = s ? walletState(s, app.chat()) : null;
    const name = s ? displayName(s, personId) : '';
    const amount = h('input', { class: 'sp-tf-input', inputmode: 'decimal', placeholder: '', 'aria-label': '转账金额' }) as HTMLInputElement;
    let remarkText = '';
    const remarkBtn = h('button', { class: 'sp-tf-remark' }, '添加转账说明');
    remarkBtn.addEventListener('click', async () => {
      const v = await sheet(phone, '转账说明', [{ label: '说明（对方可见）', value: remarkText }], '确定');
      if (v) {
        remarkText = (v[0] ?? '').slice(0, 40);
        remarkBtn.textContent = remarkText ? `${remarkText}　修改` : '添加转账说明';
      }
    });
    const opId = newId('op'); // 同一次转账页面重复点击只提交一次
    const btn = h('button', { class: 'sp-btn-primary sp-btn-green' }, '转账') as HTMLButtonElement;
    amount.addEventListener('input', () => (btn.disabled = !amount.value.trim()));
    btn.disabled = true;

    /** 付款确认：显示金额、付款方式和可用余额，确认后才提交 */
    const confirmPay = () => {
      const cents = Math.round(Number(amount.value) * 100);
      const cur = w?.currency ?? '¥';
      const mask = h(
        'div',
        { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && mask.remove() },
        h(
          'div',
          { class: 'sp-sheet sp-pay' },
          h('button', { class: 'sp-pay-close', 'aria-label': '关闭', onclick: () => mask.remove() }, icon('close', 18)),
          h('div', { class: 'sp-pay-to' }, `向${name}转账`),
          h('div', { class: 'sp-pay-amt' }, Number.isFinite(cents) ? formatMoney(cents, cur) : amount.value),
          h('div', { class: 'sp-pay-row' }, h('span', null, '付款方式'), h('span', null, `零钱（剩余 ${formatMoney(w?.available ?? 0, cur)}）`)),
          h(
            'button',
            {
              class: 'sp-btn-primary sp-btn-green',
              onclick: async (e: Event) => {
                const b = e.currentTarget as HTMLButtonElement;
                b.disabled = true;
                const r = await app.sendTransfer(personId, amount.value, remarkText, opId);
                b.disabled = false;
                mask.remove();
                if (!r.ok) return phone.toast(r.reason);
                back();
              },
            },
            '确认付款',
          ),
        ),
      );
      pane.el.append(mask);
    };
    btn.addEventListener('click', confirmPay);

    const el = h(
      'div',
      { class: 'sp-app-screen sp-tf-screen' },
      nav(phone, ''),
      h(
        'div',
        { class: 'sp-app-body' },
        h('div', { class: 'sp-tf-head' }, avatar(s?.people[personId]?.name ?? '?', 52), h('div', { class: 'sp-tf-to' }, `转账给 ${name}`)),
        w?.initialized
          ? h(
              'div',
              { class: 'sp-tf-card' },
              h('div', { class: 'sp-tf-label' }, '转账金额'),
              h('label', { class: 'sp-tf-amount' }, h('span', { class: 'sp-tf-cur' }, w.currency), amount),
              remarkBtn,
              btn,
              h('p', { class: 'sp-hint sp-center' }, `零钱可用 ${formatMoney(w.available, w.currency)}`),
            )
          : h('div', { class: 'sp-tf-card' }, h('p', { class: 'sp-hint' }, '还没有设置零钱的初始余额。'), h('button', { class: 'sp-btn-primary sp-btn-green', onclick: () => pane.push(walletView) }, '去设置')),
      ),
    );
    requestAnimationFrame(() => amount.focus());
    return { el };
  };
}

/** 转账详情：点聊天里的转账卡片打开。收款方可以收款或退还。 */
function transferDetailView(transferId: string) {
  return (phone: Phone): View => {
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-tf-detail' });
    const el = h('div', { class: 'sp-app-screen sp-tf-screen' }, nav(phone, ''), body);
    const render = () => {
      const s = app.state;
      const t = s ? transferStates(s, app.chat()).get(transferId) : undefined;
      if (!s || !t) return body.replaceChildren(h('div', { class: 'sp-empty' }, '这笔转账已不存在（可能剧情已回退）'));
      const cur = walletState(s, app.chat()).currency;
      const incoming = t.to === 'user';
      const other = displayName(s, incoming ? t.from : t.to);
      const state =
        t.status === 'pending'
          ? incoming
            ? '待你收款'
            : `待${other}收款`
          : t.status === 'accepted'
            ? incoming
              ? '你已收款'
              : `${other}已收款`
            : incoming
              ? '已退还'
              : `${other}已退还`;
      body.replaceChildren(
        ...nn(h('div', { class: `sp-tf-state-ic${t.status === 'accepted' ? ' sp-ok' : t.status === 'returned' ? ' sp-back' : ''}` }),
        h('div', { class: 'sp-tf-state' }, state),
        h('div', { class: 'sp-tf-big' }, formatMoney(t.amount, cur)),
        t.note ? h('div', { class: 'sp-tf-note2' }, t.note) : null,
        incoming && t.status === 'pending'
          ? h(
              'div',
              { class: 'sp-tf-actions' },
              h('button', { class: 'sp-btn-primary sp-btn-green', onclick: async () => (phone.toast((await app.respondTransfer(t.id, 'accept')).ok ? '已收款，存入零钱' : '收款失败'), render()) }, '收款'),
              h('button', { class: 'sp-link', onclick: async () => confirm(`把 ${formatMoney(t.amount, cur)} 退还给${other}？`) && (phone.toast((await app.respondTransfer(t.id, 'return')).ok ? '已退还' : '退还失败'), render()) }, '退还'),
            )
          : null,
        t.status === 'accepted' && incoming ? h('div', { class: 'sp-hint sp-center' }, '已存入零钱') : null,
        !incoming && t.status === 'pending' ? h('div', { class: 'sp-hint sp-center' }, '对方收款前，这笔钱在零钱里冻结；对方退还后自动解冻。') : null),
      );
    };
    render();
    return { el, update: render };
  };
}

// ---------- 钱包 ----------

export function walletView(phone: Phone): View {
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-form' });
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, '钱包'), body);
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const w = walletState(s, app.chat());
    if (!w.initialized) {
      const amt = h('input', { class: 'sp-field', inputmode: 'decimal', placeholder: '例如 2000 或 0' }) as HTMLInputElement;
      const cur = h('input', { class: 'sp-field', value: '¥', maxlength: 4 }) as HTMLInputElement;
      body.replaceChildren(
        h('div', { class: 'sp-section-title' }, '设置初始余额'),
        h('p', { class: 'sp-hint' }, '按角色卡或世界书的设定填写。只在这个聊天（分支）里设置一次，之后余额只会随转账和修正记录变化。'),
        h('label', { class: 'sp-label' }, '初始余额', amt),
        h('label', { class: 'sp-label' }, '货币符号', cur),
        h('button', { class: 'sp-btn-primary', onclick: async () => (phone.toast((await app.initWallet(amt.value, cur.value)).ok ? '已设置' : '金额格式不对'), render()) }, '确定'),
      );
      return;
    }
    body.replaceChildren(
      h(
        'div',
        { class: 'sp-wallet-card' },
        h('div', { class: 'sp-wallet-label' }, '零钱'),
        h('div', { class: 'sp-wallet-amt' }, formatMoney(w.balance, w.currency)),
        h('div', { class: 'sp-wallet-sub' }, `可用 ${formatMoney(w.available, w.currency)}`, w.frozen ? ` · 待对方领取 ${formatMoney(w.frozen, w.currency)}` : ''),
      ),
      h('div', { class: 'sp-section-title' }, '交易记录'),
      w.ledger.length
        ? h(
            'ul',
            { class: 'sp-list sp-rounded' },
            w.ledger.map(l =>
              h('li', null, h('div', { class: 'sp-row sp-ledger' }, h('span', { class: 'sp-ledger-label' }, l.label), h('span', { class: `sp-ledger-amt${l.delta > 0 ? ' sp-income' : ''}${l.status === 'frozen' ? ' sp-frozen' : ''}` }, `${l.delta > 0 ? '+' : ''}${formatMoney(l.delta, w.currency)}`))),
            ),
          )
        : h('div', { class: 'sp-empty' }, '暂无记录'),
      h(
        'button',
        {
          class: 'sp-cell',
          onclick: async () => {
            const v = await sheet(phone, '修正余额', [{ label: '增减金额（减少写负数，如 -20）' }, { label: '修正原因' }], '记录修正');
            if (!v) return;
            const r = await app.adjustWallet(v[0] ?? '', v[1] ?? '');
            phone.toast(r.ok ? '已记录修正' : r.reason);
            render();
          },
        },
        '修正余额（留下修正记录）',
      ),
      h('p', { class: 'sp-hint' }, '银行卡、红包和完整账单会在后续版本加入。'),
    );
  };
  render();
  return { el, update: render };
}

// ---------- 朋友圈 ----------

export function momentsBody(phone: Phone, rootEl: HTMLElement): { el: HTMLElement; update: () => void; compose: () => void; refresh: () => void } {
  const app = phone.app;
  const feed = h('div', { class: 'sp-feed' });
  const { user } = host.names();
  const cover = h(
    'div',
    { class: 'sp-moments-cover' },
    h('div', { class: 'sp-moments-me' }, h('span', { class: 'sp-moments-name' }, user), avatar(user, 64)),
  );
  const el = h('div', { class: 'sp-moments' }, cover, feed);
  let commentBar: HTMLElement | null = null;

  const openComment = (m: Moment, replyTo?: { id: string; name: string }) => {
    commentBar?.remove();
    const input = h('input', { class: 'sp-input', placeholder: replyTo ? `回复 ${replyTo.name}` : '评论', 'aria-label': '评论' }) as HTMLInputElement;
    const submit = async () => {
      const t = input.value.trim();
      if (!t) return;
      const r = await app.comment(m.id, t, replyTo?.id);
      if (!r.ok) return phone.toast(r.reason);
      commentBar?.remove();
      commentBar = null;
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        void submit();
      }
    });
    commentBar = h('div', { class: 'sp-composer sp-comment-bar' }, input, h('button', { class: 'sp-send', 'aria-label': '发送评论', onclick: () => void submit() }, icon('send', 18)));
    rootEl.append(commentBar);
    input.focus();
  };

  const post = (m: Moment) => {
    const s = app.state!;
    const name = (id: string) => (id === 'user' ? user : displayName(s, id));
    const actionMenu = h('div', { class: 'sp-moment-pop sp-hidden' });
    const liked = m.likes.includes('user');
    actionMenu.append(
      h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), void app.toggleLike(m.id)) }, icon('heart2', 15), liked ? '取消' : '赞'),
      h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), openComment(m)) }, icon('comment', 15), '评论'),
      m.actor === 'user'
        ? h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), confirm('删除这条动态？只从你的手机移除。') && void app.deleteMessage(m.id)) }, icon('close', 13), '删除')
        : '',
    );
    return h(
      'article',
      { class: 'sp-moment' },
      m.actor === 'user' ? avatar(user, 42) : avatar(s.people[m.actor]?.name ?? '?', 42),
      h(
        'div',
        { class: 'sp-moment-main' },
        h('div', { class: 'sp-moment-name' }, name(m.actor)),
        m.text ? h('div', { class: 'sp-moment-text' }, m.text) : null,
        m.image ? h('div', { class: 'sp-moment-img' }, icon('photo', 22), h('span', null, m.image)) : null,
        h(
          'div',
          { class: 'sp-moment-meta' },
          h('span', null, m.visibility === 'private' ? '仅自己可见' : ''),
          h('button', { class: 'sp-moment-more', 'aria-label': '点赞或评论', onclick: () => actionMenu.classList.toggle('sp-hidden') }, '··'),
          actionMenu,
        ),
        m.likes.length || m.comments.length
          ? h(
              'div',
              { class: 'sp-moment-box' },
              m.likes.length ? h('div', { class: 'sp-moment-likes' }, icon('heart2', 13), h('span', null, m.likes.map(name).join('，'))) : null,
              m.comments.map(c => {
                const target = c.replyTo ? m.comments.find(x => x.eventId === c.replyTo) : undefined;
                return h(
                  'button',
                  { class: 'sp-moment-comment', onclick: () => c.actor !== 'user' && openComment(m, { id: c.eventId, name: name(c.actor) }) },
                  h('b', null, name(c.actor)),
                  target ? h('span', null, ' 回复 ', h('b', null, name(target.actor))) : null,
                  `：${c.text}`,
                );
              }),
            )
          : null,
      ),
    );
  };

  const update = () => {
    const s = app.state;
    if (!s) return feed.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const list = visibleMoments(s, app.chat());
    feed.replaceChildren(...(list.length ? list.map(post) : [h('div', { class: 'sp-empty' }, '还没有动态。点右上角相机发一条吧。')]));
  };

  const compose = async () => {
    const v = await sheet(
      phone,
      '发朋友圈',
      [
        { label: '这一刻的想法', multiline: true },
        { label: '配图（可选，用文字描述）', placeholder: '例如：海边的日落' },
      ],
      '发表',
      { label: '仅自己可见', key: 'private' },
    );
    if (!v) return;
    const r = await app.postMoment(v[0] ?? '', v[1] ?? '', v[2] === 'private' ? 'private' : 'all');
    if (!r.ok) phone.toast(r.reason);
  };

  const refresh = () => {
    const wait = app.refreshWait({ moments: true });
    if (wait > 0) return phone.toast(`刷新冷却中，${Math.ceil(wait / 1000)} 秒后再试`);
    void app.refresh({ moments: true });
  };

  update();
  return { el, update, compose, refresh };
}

const seenKey = () => `stphone:moments-seen:${host.chatKey()}`;

/** 别人发的、比上次打开朋友圈更新的动态数量 */
export function newMomentsCount(a: Parameters<typeof visibleMoments>[0], chat: Parameters<typeof visibleMoments>[1]): number {
  let seen = 0;
  try {
    seen = Number(localStorage.getItem(seenKey()) ?? 0);
  } catch {
    /* 忽略 */
  }
  return visibleMoments(a, chat).filter(m => m.actor !== 'user' && m.seq > seen).length;
}

export function momentsView(phone: Phone): View {
  const app = phone.app;
  const scroller = h('div', { class: 'sp-app-body' });
  const el = h('div', { class: 'sp-app-screen' });
  const mb = momentsBody(phone, el);
  scroller.append(mb.el);
  el.append(
    nav(
      phone,
      '朋友圈',
      h('button', { class: 'sp-nav-btn', title: '刷新朋友圈（调用一次模型）', 'aria-label': '刷新朋友圈', onclick: () => mb.refresh() }, icon('refresh')),
      h('button', { class: 'sp-nav-btn', title: '发朋友圈', 'aria-label': '发朋友圈', onclick: () => mb.compose() }, icon('photo')),
    ),
    scroller,
  );
  const markSeen = () => {
    const s = app.state;
    if (!s) return;
    const max = Math.max(0, ...visibleMoments(s, app.chat()).map(m => m.seq));
    try {
      localStorage.setItem(seenKey(), String(max));
    } catch {
      /* 忽略 */
    }
  };
  markSeen();
  return {
    el,
    update: () => {
      mb.update();
      if (phone.paneVisible(phone.creating)) markSeen();
    },
    personId: 'moments',
  };
}
