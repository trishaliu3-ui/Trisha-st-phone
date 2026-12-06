import { newId } from '../core/archive.ts';
import { formatMoney, groupStates, transferStates, visibleMoments, walletState, type Moment } from '../core/social.ts';
import { displayName } from '../core/views.ts';
import type { Archive } from '../core/types.ts';
import * as host from '../host/st.ts';
import { imageUrl } from './assets.ts';
import { avatar, avatarColor, h, icon } from './dom.ts';
import type { Phone, View } from './phone.ts';

// ---------- 小工具 ----------

export const nn = (...xs: (Node | null | undefined | false)[]): Node[] => xs.filter((x): x is Node => !!x);

export function nav(phone: Phone, title: string | HTMLElement, ...right: (HTMLElement | null)[]): HTMLElement {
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
    // 弹窗在用户操作时打开：放在当前看得见的屏上
    const pane = phone.activePane;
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

export { chatView, groupChatView } from './chat-view.ts';
import { groupChatView, openShare } from './chat-view.ts';

/** 人物（或 {{user}}）的头像：有上传图片用图片 */
export function pav(s: Readonly<Archive>, id: string, size = 40): HTMLElement {
  if (id === 'user') return avatar(s.me?.nickname || host.names().user, size, s.me?.avatar);
  const p = s.people[id];
  return avatar(p?.name ?? '?', size, p?.avatar);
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
                  pav(s!, p.id, 36),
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

export function groupInfoView(groupId: string) {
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
        h('button', { class: 'sp-member', onclick: () => (id === 'user' ? phone.meViewFactory && phone.creating.push(phone.meViewFactory) : phone.personViewFactory && phone.creating.push(phone.personViewFactory(id))) }, pav(s, id, 48), h('span', null, label), ownerTag ? h('em', { class: 'sp-owner' }, '群主') : null);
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
                pav(s, id, 36),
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
        h('div', { class: 'sp-tf-head' }, s ? pav(s, personId, 52) : avatar('?', 52), h('div', { class: 'sp-tf-to' }, `转账给 ${name}`)),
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
export function transferDetailView(transferId: string) {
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
      // 正在填写初始余额时，后台更新不重绘表单，免得冲掉输入
      if (body.querySelector('.sp-wallet-init')) return;
      const amt = h('input', { class: 'sp-field', inputmode: 'decimal', placeholder: '例如 2000 或 0' }) as HTMLInputElement;
      const cur = h('input', { class: 'sp-field', value: '¥', maxlength: 4 }) as HTMLInputElement;
      body.replaceChildren(
        h('div', { class: 'sp-section-title sp-wallet-init' }, '设置初始余额'),
        h('p', { class: 'sp-hint' }, '按角色卡或世界书的设定填写。只在这个聊天（分支）里设置一次，之后余额只会随转账和修正记录变化。'),
        h('label', { class: 'sp-label' }, '初始余额', amt),
        h('label', { class: 'sp-label' }, '货币符号', cur),
        h('button', { class: 'sp-btn-primary', onclick: async () => { const r = await app.initWallet(amt.value, cur.value); phone.toast(r.ok ? '已设置' : r.reason); render(); } }, '确定'),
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
      h('p', { class: 'sp-hint' }, '红包和转账都会记在这里。银行卡和完整账单会在后续版本加入。'),
    );
  };
  render();
  return { el, update: render };
}

// ---------- 朋友圈 ----------

export function momentsBody(phone: Phone, rootEl: HTMLElement): { el: HTMLElement; update: () => void; compose: () => void; refresh: () => void } {
  const app = phone.app;
  const feed = h('div', { class: 'sp-feed' });
  const user = app.state?.me?.nickname || host.names().user;
  const meName = h('span', { class: 'sp-moments-name' }, user);
  const meAv = h('button', { class: 'sp-moments-av', 'aria-label': '我的资料', onclick: () => phone.meViewFactory && phone.creating.push(phone.meViewFactory) });
  const cover = h('div', { class: 'sp-moments-cover', title: '更换封面：我 → 个人资料' }, h('div', { class: 'sp-moments-me' }, meName, meAv));
  const el = h('div', { class: 'sp-moments' }, cover, feed);
  const syncCover = () => {
    const s = app.state;
    if (!s) return;
    meName.textContent = s.me?.nickname || host.names().user;
    meAv.replaceChildren(pav(s, 'user', 64));
    void imageUrl(s.me?.cover).then(u => {
      if (u) cover.style.backgroundImage = `url("${u}")`;
      else cover.style.removeProperty('background-image');
    });
  };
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
    const name = (id: string) => (id === 'user' ? s.me?.nickname || host.names().user : displayName(s, id));
    const actionMenu = h('div', { class: 'sp-moment-pop sp-hidden' });
    const liked = m.likes.includes('user');
    actionMenu.append(
      h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), void app.toggleLike(m.id)) }, icon('heart2', 15), liked ? '取消' : '赞'),
      h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), openComment(m)) }, icon('comment', 15), '评论'),
      h(
        'button',
        {
          onclick: () => {
            actionMenu.classList.add('sp-hidden');
            openShare(phone, { source: 'moment', title: `${name(m.actor)}的朋友圈`, desc: [m.text, m.image ? `[图片：${m.image}]` : ''].filter(Boolean).join('\n'), author: name(m.actor), ref: m.id });
          },
        },
        icon('share', 15),
        '分享',
      ),
      h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), void app.addFav({ kind: 'moment', title: `${name(m.actor)}的朋友圈`, desc: [m.text, m.image ? `[图片：${m.image}]` : ''].filter(Boolean).join('\n'), from: name(m.actor), ref: m.id }).then(r => phone.toast(r.ok ? '已收藏' : r.reason))) }, icon('star', 15), '收藏'),
      m.actor === 'user'
        ? h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), confirm('删除这条动态？只从你的手机移除。') && void app.deleteMessage(m.id)) }, icon('close', 13), '删除')
        : '',
    );
    return h(
      'article',
      { class: 'sp-moment' },
      h('button', { class: 'sp-moment-av', 'aria-label': `${name(m.actor)}的资料`, onclick: () => (m.actor === 'user' ? phone.meViewFactory && phone.creating.push(phone.meViewFactory) : phone.personViewFactory && phone.creating.push(phone.personViewFactory(m.actor))) }, pav(s, m.actor, 42)),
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
    syncCover();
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
