import { menuAt } from './menu.ts';
import { ask, choose } from './confirm.ts';
import { deleteChooser, type DeleteSpec } from './delete-menu.ts';
import { createSelector } from './multi-select.ts';
import { appTitle, groupPlan, refreshAppSuggestions } from './apps.ts';
import { freshIdeas, SETTING_LABEL, sideGroup, suggestMembers } from '../core/group-plan.ts';
import { VOICE_HINT, VOICE_LABEL, VOICES, type Voice } from '../core/group-life.ts';
import { archiveGroupLife } from '../core/group-life-archive.ts';
import { newId } from '../core/archive.ts';
import { cleanScope, scopeLabel, VIS_LABEL, type MomentVis } from '../core/moment-scope.ts';
import { formatMoney, groupConvId, groupStates, momentOutOfRange, momentViewers, pendingMoments, transferStates, visibleMoments, walletState, type Moment } from '../core/social.ts';
import { pendingPays } from '../core/story-pay.ts';
import { BILL_CATS, billRows, monthKey, monthSummary } from '../core/bills.ts';
import { storyNow, timeline } from '../core/clock.ts';
import { displayName } from '../core/views.ts';
import type { Archive } from '../core/types.ts';
import * as host from '../host/st.ts';
import { imageUrl } from './assets.ts';
import { avatar, avatarColor, h, icon, onLongPress, switchEl } from './dom.ts';
import { noticeShort } from '../core/group-extra.ts';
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
  fields: { label: string; placeholder?: string; value?: string; multiline?: boolean; type?: 'number' | 'date' | 'time' }[],
  okText: string,
  check?: { label: string; key: string },
): Promise<string[] | null> {
  return new Promise(resolve => {
    // 弹窗在用户操作时打开：放在当前看得见的屏上
    const pane = phone.activePane;
    const inputs = fields.map(f =>
      f.multiline
        ? (h('textarea', { class: 'sp-field', rows: 3, placeholder: f.placeholder ?? '', value: f.value ?? '' }) as HTMLTextAreaElement)
        : (h('input', { class: 'sp-field', placeholder: f.placeholder ?? '', value: f.value ?? '', ...(f.type === 'number' ? { inputmode: 'decimal' } : f.type ? { type: f.type } : {}) }) as HTMLInputElement),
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
  return createGroupWith()(phone);
}

/**
 * 发起群聊。preset：预先填好的群名和勾好的人（“从这个群拉个小群”用）。
 * 4.1：上面有“按这个世界建议”的群（班级群、宿舍群、球队……），点一个就填好群名、勾上设定里像这个群的人，你再改。
 */
export function createGroupWith(preset?: { name: string; members: string[]; from?: string }) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const s = app.state;
    const name = h('input', { class: 'sp-field', placeholder: '群名称（可选）', maxlength: 40 }) as HTMLInputElement;
    const picks = new Set<string>();
    const people = s ? Object.values(s.people).filter(p => s.contacts[p.id] && !s.contacts[p.id]!.blocked) : [];
    const boxes = new Map<string, HTMLInputElement>();
    const setPicks = (ids: readonly string[]) => {
      picks.clear();
      for (const id of ids) if (boxes.has(id)) picks.add(id);
      for (const [id, b] of boxes) b.checked = picks.has(id);
    };
    const note = h('p', { class: 'sp-hint sp-group-idea-note', hidden: true });
    const ideaBox = h('div', { class: 'sp-group-ideas', hidden: true });
    let chosen = '';
    const renderIdeas = () => {
      const plan = groupPlan();
      if (!s || !plan || preset) return;
      const existing = [...groupStates(s, app.chat()).values()].map(g => g.name);
      const ideas = freshIdeas(plan.ideas, existing);
      if (!ideas.length) return;
      ideaBox.hidden = false;
      const chips = ideas.map(x =>
        h(
          'button',
          {
            class: `sp-chip${chosen === x.key ? ' sp-on' : ''}`,
            title: x.note,
            'data-key': x.key,
            onclick: () => {
              chosen = chosen === x.key ? '' : x.key;
              if (chosen) {
                name.value = x.name;
                setPicks(suggestMembers(x, people));
                note.hidden = false;
                note.textContent = `${x.big ? '大群' : '小群'}：${x.note}${picks.size ? `。按人物设定先勾了 ${picks.size} 位，可以改` : '。设定里没看出该拉谁，自己勾'}`;
              } else {
                name.value = '';
                setPicks([]);
                note.hidden = true;
              }
              for (const c of chips) c.classList.toggle('sp-on', c.getAttribute('data-key') === chosen);
            },
          },
          x.name,
        ),
      );
      ideaBox.replaceChildren(h('div', { class: 'sp-section-title' }, `按这个世界建议（${SETTING_LABEL[plan.setting]}）`), h('div', { class: 'sp-chips' }, ...chips), note);
    };
    if (preset) {
      name.value = preset.name;
      note.hidden = false;
      note.textContent = preset.from ? `从「${preset.from}」拉的小群：先勾了群里的同辈（老师、上司、长辈没勾），可以改` : '';
    }
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      nav(phone, '发起群聊'),
      h(
        'div',
        { class: 'sp-app-body sp-form' },
        ideaBox,
        h('div', { class: 'sp-section-title' }, '群名称'),
        name,
        preset ? note : null,
        h('div', { class: 'sp-section-title' }, '选择联系人（至少两位）'),
        people.length
          ? h(
              'ul',
              { class: 'sp-list sp-rounded' },
              people.map(p => {
                const box = h('input', { type: 'checkbox', class: 'sp-check', 'data-pid': p.id, onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? picks.add(p.id) : picks.delete(p.id)) }) as HTMLInputElement;
                boxes.set(p.id, box);
                return h('li', null, h('label', { class: 'sp-row' }, box, pav(s!, p.id, 36), h('div', { class: 'sp-row-main' }, h('span', { class: 'sp-row-name' }, displayName(s!, p.id)))));
              }),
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
    if (preset) setPicks(preset.members);
    else if (groupPlan()) renderIdeas();
    else void refreshAppSuggestions().then(() => el.isConnected !== false && renderIdeas());
    return { el };
  };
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
        // 4.3：群公告、我在本群的昵称、消息免打扰
        g.userIn
          ? h(
              'div',
              { class: 'sp-cells sp-grouped sp-mt sp-group-more' },
              h(
                'button',
                {
                  class: 'sp-cell sp-cell-row sp-notice-cell',
                  onclick: async () => {
                    const canEdit = g.owner === 'user' || g.owner === null;
                    if (!canEdit) {
                      if (g.notice) await ask(`群公告\n${g.notice.text}`, { ok: '知道了', cancel: '关闭' });
                      else phone.toast('还没有群公告；只有群主可以发');
                      return;
                    }
                    const v = await sheet(phone, '群公告', [{ label: '公告内容（留空 = 清空公告）', value: g.notice?.text ?? '', multiline: true, placeholder: '比如：周五前交班费，周六八点校门口集合' }], '发布');
                    if (!v) return;
                    const r = await app.setGroupNotice(groupId, v[0] ?? '');
                    phone.toast(r.ok ? ((v[0] ?? '').trim() ? '群公告已发布' : '群公告已清空') : r.reason);
                    render();
                  },
                },
                h('span', { class: 'sp-cell-text' }, '群公告'),
                h('span', { class: 'sp-cell-val' }, g.notice ? noticeShort(g.notice.text, 14) : '未设置'),
                h('span', { class: 'sp-chev' }, '›'),
              ),
              h(
                'button',
                {
                  class: 'sp-cell sp-cell-row sp-nick-cell',
                  onclick: async () => {
                    const v = await sheet(phone, '我在本群的昵称', [{ label: '群昵称（留空 = 用手机里的名字）', value: s.groupNicks?.[groupId] ?? '', placeholder: displayName(s, 'user') }], '保存');
                    if (!v) return;
                    await app.setGroupNick(groupId, v[0] ?? '');
                    phone.toast('已保存');
                    render();
                  },
                },
                h('span', { class: 'sp-cell-text' }, '我在本群的昵称'),
                h('span', { class: 'sp-cell-val' }, s.groupNicks?.[groupId] || '未设置'),
                h('span', { class: 'sp-chev' }, '›'),
              ),
              h(
                'label',
                { class: 'sp-cell sp-cell-row sp-inline sp-mute-cell' },
                h('span', { class: 'sp-cell-text' }, '消息免打扰'),
                switchEl(!!s.convs[groupConvId(groupId)]?.muted, v => void app.setGroupMuted(groupId, v).then(() => render())),
              ),
            )
          : null,
        g.userIn && s.convs[groupConvId(groupId)]?.muted ? h('p', { class: 'sp-hint' }, '免打扰：新消息不弹横幅、不算进未读数；有人 @ 你照样提醒。') : null,
        !isOwner && g.userIn ? h('p', { class: 'sp-hint sp-center' }, '只有群主可以移出成员和改群公告') : null,
        // 4.2：群像真的群开着时，列出每个人在这个群里的样子（按资料和最近说话自动算，点一下改）
        (() => {
          if (!g.userIn || phone.settings.groupLife !== true || !g.members.length) return null;
          const life = archiveGroupLife(s, app.chat(), groupId);
          if (!life) return null;
          const manual = s.groupVoices?.[groupId] ?? {};
          return h(
            'div',
            { class: 'sp-group-voices' },
            h('div', { class: 'sp-section-title' }, '群里每个人的样子'),
            h(
              'div',
              { class: 'sp-cells sp-grouped' },
              g.members.map(m => {
                const v = life.voices.get(m);
                return h(
                  'button',
                  {
                    class: 'sp-cell sp-cell-row sp-voice-row',
                    'data-person': m,
                    onclick: async () => {
                      const pick = await choose<Voice | 'auto'>(
                        `${displayName(s, m)}在这个群里`,
                        [...VOICES.map(x => ({ label: VOICE_LABEL[x], sub: VOICE_HINT[x], value: x })), { label: '自动', sub: '按人物资料和最近说话的多少来定', value: 'auto' as const }],
                      );
                      if (!pick) return;
                      await app.local(d => {
                        const all = (d.groupVoices ??= {});
                        const mine = (all[groupId] ??= {});
                        if (pick === 'auto') delete mine[m];
                        else mine[m] = pick;
                        if (!Object.keys(mine).length) delete all[groupId];
                      });
                      render();
                    },
                  },
                  pav(s, m, 28),
                  h('span', { class: 'sp-cell-text' }, displayName(s, m)),
                  h('span', { class: 'sp-cell-val' }, `${v ? VOICE_LABEL[v] : '—'}${manual[m] ? '' : '（自动）'}`),
                  h('span', { class: 'sp-chev' }, '›'),
                );
              }),
            ),
            h('p', { class: 'sp-hint' }, '模型照这个安排谁说话：潜水的人一次最多冒一句，你 @ 了 TA 会多说一句。'),
          );
        })(),
        // 4.1：大群旁边常有小群——从这个群拉几个人另建一个（老师、上司、长辈默认不勾）
        (() => {
          if (!g.userIn) return null;
          const side = sideGroup(g.name, g.members.filter(m => s.contacts[m] && !s.contacts[m]!.blocked).map(m => ({ id: m, name: s.people[m]?.name ?? '', summary: s.people[m]?.summary })));
          if (!side) return null;
          return h('div', { class: 'sp-cells sp-grouped sp-mt' }, h('button', { class: 'sp-cell sp-cell-row sp-side-group', onclick: () => phone.creating.push(createGroupWith({ ...side, from: g.name })) }, h('span', { class: 'sp-cell-text' }, '从这个群拉个小群'), h('span', { class: 'sp-chev' }, '›')));
        })(),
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
          h('div', { class: 'sp-paypend-amt' }, Number.isFinite(cents) ? formatMoney(cents, cur) : amount.value),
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
            : t.auto
              ? '超过 24 小时没收款，已退回'
              : incoming
                ? '已退还'
                : `${other}已退还`;
      body.replaceChildren(
        ...nn(h('div', { class: `sp-tf-state-ic${t.status === 'accepted' ? ' sp-ok' : t.status === 'returned' ? ' sp-back' : ''}` }),
        h('div', { class: 'sp-tf-state' }, state),
        h('div', { class: 'sp-tf-big' }, formatMoney(t.amount, cur)),
        t.note ? h('div', { class: 'sp-tf-note2' }, t.note) : null,
        incoming && t.status === 'pending' ? h('div', { class: 'sp-hint sp-center' }, '超过 24 小时（剧情时间）没收款，会自动退回给对方。') : null,
        incoming && t.status === 'pending'
          ? h(
              'div',
              { class: 'sp-tf-actions' },
              h('button', { class: 'sp-btn-primary sp-btn-green', onclick: async () => (phone.toast((await app.respondTransfer(t.id, 'accept')).ok ? '已收款，存入零钱' : '收款失败'), render()) }, '收款'),
              h('button', { class: 'sp-link', onclick: async () => (await ask(`把 ${formatMoney(t.amount, cur)} 退还给${other}？`)) && (phone.toast((await app.respondTransfer(t.id, 'return')).ok ? '已退还' : '退还失败'), render()) }, '退还'),
            )
          : null,
        t.status === 'accepted' && incoming ? h('div', { class: 'sp-hint sp-center' }, '已存入零钱') : null,
        !incoming && t.status === 'pending' ? h('div', { class: 'sp-hint sp-center' }, '对方收款前，这笔钱在零钱里冻结；对方退还或超过 24 小时（剧情时间）没收款，自动退回零钱。') : null),
      );
    };
    render();
    return { el, update: render };
  };
}

// ---------- 钱包 ----------

/** 正文里写到你花的钱（买东西、付款）：一条一个框，可以改金额，“记上”才扣钱 */
function payPendingEls(phone: Phone, after: () => void): HTMLElement[] {
  const app = phone.app;
  const s = app.state;
  if (!s) return [];
  const cur = walletState(s, app.chat()).currency;
  const list = pendingPays(s, app.chat());
  if (!list.length) return [];
  return [
    h('div', { class: 'sp-section-title' }, '正文里写到你花的钱（待确认）'),
    ...list.map(x => {
      const amt = h('input', { class: 'sp-field sp-paypend-amt', inputmode: 'decimal', placeholder: '正文没写，填上金额', 'aria-label': '金额' }) as HTMLInputElement;
      if (x.amount) amt.value = (x.amount / 100).toFixed(2).replace(/\.00$/, '');
      const what = x.kind === 'order' ? `买了 ${x.title}${x.to ? `（送给 ${displayName(s, x.to)}）` : ''}` : `付给 ${x.title}${x.note ? `（${x.note}）` : ''}${x.cat && x.cat !== '其他' ? ` · ${x.cat}` : ''}`;
      return h(
        'div',
        { class: 'sp-moment-pending sp-paypend' },
        h('div', { class: 'sp-moment-pending-title' }, what),
        h('label', { class: 'sp-label' }, `金额（${cur}）`, amt),
        h('p', { class: 'sp-hint' }, x.kind === 'order' ? '记上以后从钱包扣钱，订单出现在好物里，按剧情时间送到。' : '记上以后从钱包扣钱，账单里能看到。'),
        h(
          'div',
          { class: 'sp-pending-bar' },
          h('button', { onclick: () => void app.confirmPay(x.eventId, amt.value).then(r => (phone.toast(r.ok ? '已记上' : r.reason), r.ok && after())) }, '记上'),
          h('button', { onclick: () => void app.discardPending(x.eventId).then(r => (r.ok && phone.toast('好，不记'), after())) }, '不记'),
        ),
      );
    }),
  ];
}

export function walletView(phone: Phone): View {
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-form' });
  let tab: 'balance' | 'bills' = 'balance';
  let month = '';
  const seg = h('div', { class: 'sp-sq-seg sp-cal-seg' });
  const el = h('div', { class: 'sp-app-screen' }, nav(phone, appTitle('wallet')), seg, body);
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const w = walletState(s, app.chat());
    seg.classList.toggle('sp-hidden', !w.initialized);
    seg.replaceChildren(
      h('button', { class: tab === 'balance' ? 'sp-on' : '', onclick: () => ((tab = 'balance'), render()) }, '零钱'),
      h('button', { class: tab === 'bills' ? 'sp-on' : '', onclick: () => ((tab = 'bills'), render()) }, '账单'),
    );
    if (w.initialized && tab === 'bills') {
      // 正在记账输入时，后台更新不重画，免得冲掉输入
      const act = document.activeElement;
      if (act && body.contains(act) && act.tagName === 'INPUT') return;
      return billsBody(phone, body, w.currency, month, m => ((month = m), render()));
    }
    // 正在填初始余额、改待确认的金额时，后台更新不重画，免得冲掉输入
    const act0 = document.activeElement;
    if (act0 && body.contains(act0) && act0.tagName === 'INPUT') return;
    const pendN = String(pendingPays(s, app.chat()).length);
    if (!w.initialized) {
      // 填初始余额的表单已经在了、待确认的条数也没变：不重画，免得冲掉输入
      if (body.querySelector('.sp-wallet-init') && body.dataset.pend === pendN) return;
      body.dataset.pend = pendN;
      const amt = h('input', { class: 'sp-field', inputmode: 'decimal', placeholder: '例如 2000 或 0' }) as HTMLInputElement;
      const cur = h('input', { class: 'sp-field', value: '¥', maxlength: 4 }) as HTMLInputElement;
      body.replaceChildren(
        h('div', { class: 'sp-section-title sp-wallet-init' }, '设置初始余额'),
        h('p', { class: 'sp-hint' }, '按设定填。只需要设一次。'),
        h('label', { class: 'sp-label' }, '初始余额', amt),
        h('label', { class: 'sp-label' }, '货币符号', cur),
        h('button', { class: 'sp-btn-primary', onclick: async () => { const r = await app.initWallet(amt.value, cur.value); phone.toast(r.ok ? '已设置' : r.reason); render(); } }, '确定'),
        ...payPendingEls(phone, render),
      );
      return;
    }
    body.replaceChildren(
      ...payPendingEls(phone, render),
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
            const v = await sheet(phone, '修正余额', [{ label: '增减金额（减少写负数，如 -20）', type: 'number' }, { label: '修正原因' }], '记录修正');
            if (!v) return;
            const r = await app.adjustWallet(v[0] ?? '', v[1] ?? '');
            phone.toast(r.ok ? '已记录修正' : r.reason);
            render();
          },
        },
        '修正余额（留下修正记录）',
      ),
      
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
  // 多选删除（任务 3.4）：你发的和正文里写到的朋友圈能选
  const momentSpec = (m: Moment): DeleteSpec | null =>
    m.actor === 'user' ? { eventId: m.id, what: '这条朋友圈', story: { label: '删帖', run: () => app.storyDelete(m.id) } } : m.fromStory ? { eventId: m.id, what: '这条朋友圈（正文里写到的）' } : null;
  const deletable = (): Moment[] => (app.state ? visibleMoments(app.state, app.chat()).filter(m => momentSpec(m)) : []);
  const sel = createSelector({
    phone,
    root: rootEl,
    order: () => deletable().map(m => m.id),
    specOf: id => {
      const m = deletable().find(x => x.id === id);
      return m ? momentSpec(m) : null;
    },
    onChange: () => update(),
    float: true,
  });
  rootEl.append(sel.bar);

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
    const delComment = (id: string) => void deleteChooser(phone, { eventId: id, what: '这条评论', story: { label: '删除评论', run: () => app.storyDelete(id) } });
    // 正文里写到的人物评论：你删不了别人的评论，但可以只从手机里删，或当没发生过（正文提取错了）
    const delStoryComment = (id: string) => void deleteChooser(phone, { eventId: id, what: '这条评论（正文里写到的）' });
    const storyTag = (title: string) => h('span', { class: 'sp-story-tag', title }, '正文里');
    const actionMenu = h('div', { class: 'sp-moment-pop sp-hidden' });
    const spec = momentSpec(m);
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
      spec ? h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), void deleteChooser(phone, spec)) }, icon('close', 13), '删除') : '',
      spec ? h('button', { onclick: () => (actionMenu.classList.add('sp-hidden'), sel.start(m.id)) }, icon('check', 13), '多选') : '',
    );
    const art = h(
      'article',
      { class: 'sp-moment' },
      h('button', { class: 'sp-moment-av', 'aria-label': `${name(m.actor)}的资料`, onclick: () => (m.actor === 'user' ? phone.meViewFactory && phone.creating.push(phone.meViewFactory) : phone.personViewFactory && phone.creating.push(phone.personViewFactory(m.actor))) }, pav(s, m.actor, 42)),
      h(
        'div',
        { class: 'sp-moment-main' },
        h('div', { class: 'sp-moment-name' }, name(m.actor), m.fromStory ? storyTag('正文里写到的，手机里也记上了；不对的话点“··”→ 删除，选“当没发生过”') : null),
        m.text ? h('div', { class: 'sp-moment-text' }, m.text) : null,
        m.image ? h('div', { class: 'sp-moment-img' }, icon('photo', 22), h('span', null, m.image)) : null,
        h(
          'div',
          { class: 'sp-moment-meta' },
          h('span', { class: 'sp-moment-scope' }, m.actor === 'user' ? [scopeLabel(m.scope, name), app.state && momentOutOfRange(app.state, app.chat(), m) ? '超出朋友查看范围' : ''].filter(Boolean).join(' · ') : ''),
          h('button', { class: 'sp-moment-more', 'aria-label': '点赞或评论', onclick: () => actionMenu.classList.toggle('sp-hidden') }, '··'),
          actionMenu,
        ),
        (() => {
          // 你自己的动态：谁默默看过（只有你看得到）
          if (m.actor !== 'user') return null;
          const st0 = app.state!;
          const tl = timeline(st0, app.chat());
          const viewers = momentViewers(st0, m, tl.at.get(m.id), tl.now.source === 'real' ? null : tl.now.minutes);
          return viewers.length ? h('div', { class: 'sp-moment-viewers' }, `看过：${viewers.map(name).join('、')}`) : null;
        })(),
        m.likes.length || m.comments.length
          ? h(
              'div',
              { class: 'sp-moment-box' },
              m.likes.length ? h('div', { class: 'sp-moment-likes' }, icon('heart2', 13), h('span', null, m.likes.map(name).join('，'))) : null,
              m.comments.map(c => {
                const target = c.replyTo ? m.comments.find(x => x.eventId === c.replyTo) : undefined;
                const b = h(
                  'button',
                  { class: 'sp-moment-comment', onclick: () => (c.actor !== 'user' ? openComment(m, { id: c.eventId, name: name(c.actor) }) : delComment(c.eventId)) },
                  h('b', null, name(c.actor)),
                  target ? h('span', null, ' 回复 ', h('b', null, name(target.actor))) : null,
                  `：${c.text}`,
                  c.fromStory ? storyTag('正文里写到的；长按可以删除') : null,
                );
                if (c.actor === 'user') {
                  b.title = '点一下删除';
                  onLongPress(b, el => menuAt(phone, el, [{ label: '删除', glyph: 'trash', danger: true, run: () => delComment(c.eventId) }]));
                } else if (c.fromStory) {
                  onLongPress(b, el => menuAt(phone, el, [{ label: '删除', glyph: 'trash', danger: true, run: () => delStoryComment(c.eventId) }]));
                }
                // 评论自己的长按不再传到整条朋友圈（那边是多选）
                for (const t of ['pointerdown', 'contextmenu']) b.addEventListener(t, e => e.stopPropagation());
                return b;
              }),
            )
          : null,
      ),
    );
    // 长按（电脑右键）：多选 / 从这条往上全选 / 删除；多选时长按就是从这条往上全选
    if (spec) {
      onLongPress(art, el => sel.press(m.id, () => menuAt(phone, el, [...sel.menuItems(m.id), { label: '删除', glyph: 'trash', danger: true, run: () => void deleteChooser(phone, spec) }])));
      sel.mark(art, m.id);
    }
    return art;
  };

  const update = () => {
    const s = app.state;
    if (!s) return feed.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    syncCover();
    const list = visibleMoments(s, app.chat());
    // 正文里好像写了你发的朋友圈 / 评论，但原话对不上：放在最上面，等你确认
    const pend = pendingMoments(s, app.chat()).map(x => {
      const who = x.postBy ? (x.postBy === 'user' ? '你自己' : displayName(s, x.postBy)) : '';
      const what = x.kind === 'post' ? '正文里你好像发了条朋友圈' : `正文里你好像在${who}的朋友圈下评论了`;
      const textBox = h('textarea', { class: 'sp-input sp-pending-text', rows: '2', 'aria-label': '要记进手机的内容（可以改成正文里的原话）' }) as HTMLTextAreaElement;
      textBox.value = x.text;
      return h(
        'div',
        { class: 'sp-moment-pending' },
        h('div', { class: 'sp-moment-pending-title' }, what, '，原话对不上，记进手机吗？'),
        textBox,
        x.image ? h('div', { class: 'sp-moment-img' }, icon('photo', 18), h('span', null, x.image)) : null,
        h(
          'div',
          { class: 'sp-pending-bar' },
          h('button', { onclick: () => void app.confirmPending(x.eventId, textBox.value).then(r => phone.toast(r.ok ? '已记进朋友圈' : r.reason)) }, '记上'),
          h('button', { onclick: () => void app.discardPending(x.eventId).then(r => r.ok && phone.toast('好，不记')) }, '不记'),
        ),
      );
    });
    feed.replaceChildren(...pend, ...(list.length ? list.map(post) : [h('div', { class: 'sp-empty' }, '还没有动态。点右上角相机发一条吧。')]));
  };

  const compose = async () => {
    const v = await momentComposer(phone);
    if (!v) return;
    const r = await app.postMoment(v.text, v.image, v.vis, v.people, v.remind);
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

/**
 * 发朋友圈（4.8）：想法、配图，“谁可以看”（公开 / 私密 / 部分可见 / 不给谁看）和“提醒谁看”。
 * 人选只列能选的联系人（不含公共账号、拉黑的、已不在的）。
 */
export function momentComposer(phone: Phone): Promise<{ text: string; image: string; vis: MomentVis; people: string[]; remind: string[] } | null> {
  return new Promise(resolve => {
    const pane = phone.activePane;
    const s = phone.app.state;
    const people = s ? Object.values(s.people).filter(p => !p.status && !p.wall && s.contacts[p.id] && !s.contacts[p.id]!.blocked).map(p => p.id) : [];
    const text = h('textarea', { class: 'sp-field', rows: 3, placeholder: '' }) as HTMLTextAreaElement;
    const image = h('input', { class: 'sp-field', placeholder: '拍了什么' }) as HTMLInputElement;
    let vis: MomentVis = 'all';
    const scope = new Set<string>();
    const remind = new Set<string>();
    const seg = h('div', { class: 'sp-seg', role: 'radiogroup', 'aria-label': '谁可以看' });
    const scopeBox = h('div', { class: 'sp-mscope-list' });
    const remindBox = h('div', { class: 'sp-mscope-list sp-hidden', dataset: { hint: 'TA 们会收到“提醒你看”，很快来看' } });
    const remindBtn = h('button', { class: 'sp-cell sp-cell-row sp-mscope-toggle', onclick: () => remindBox.classList.toggle('sp-hidden') }) as HTMLButtonElement;
    const nm = (pid: string) => (s ? displayName(s, pid) : pid);
    const checks = (box: HTMLElement, set: Set<string>, ok: (pid: string) => boolean, onChange: () => void) =>
      box.replaceChildren(
        ...(people.length
          ? people.filter(ok).map(pid =>
              h(
                'label',
                { class: 'sp-check-row sp-mscope-row' },
                h('input', { type: 'checkbox', class: 'sp-check', checked: set.has(pid), onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? set.add(pid) : set.delete(pid), onChange()) }),
                s ? pav(s, pid, 24) : null,
                h('span', null, nm(pid)),
              ),
            )
          : [h('div', { class: 'sp-hint' }, '先在通讯录添加联系人')]),
      );
    const current = () => cleanScope(vis, [...scope], [...remind], pid => people.includes(pid));
    const renderRemind = () => {
      const sc = current();
      remindBtn.classList.toggle('sp-hidden', vis === 'private');
      if (vis === 'private') remindBox.classList.add('sp-hidden');
      remindBtn.replaceChildren(h('span', { class: 'sp-cell-text' }, '提醒谁看'), h('span', { class: 'sp-cell-val' }, sc.remind.length ? sc.remind.map(nm).join('、') : '不提醒'), h('span', { class: 'sp-chev' }, icon('chevron', 15)));
      const can = (pid: string) => vis === 'all' || (vis === 'only' ? scope.has(pid) : !scope.has(pid));
      for (const pid of [...remind]) if (!can(pid)) remind.delete(pid);
      checks(remindBox, remind, can, renderRemind);
    };
    const renderSeg = () => {
      seg.replaceChildren(
        ...(['all', 'private', 'only', 'except'] as MomentVis[]).map(v => h('button', { class: `sp-seg-btn${vis === v ? ' sp-on' : ''}`, role: 'radio', 'aria-checked': String(vis === v), onclick: () => ((vis = v), renderSeg()) }, VIS_LABEL[v])),
      );
      scopeBox.classList.toggle('sp-hidden', vis !== 'only' && vis !== 'except');
      scopeBox.dataset.hint = vis === 'only' ? '选中的人能看' : '选中的人看不到';
      checks(scopeBox, scope, () => true, renderRemind);
      renderRemind();
    };
    const close = (ok: boolean) => {
      mask.remove();
      if (!ok) return resolve(null);
      const sc = current();
      resolve({ text: text.value, image: image.value, vis: sc.vis, people: sc.people, remind: sc.remind });
    };
    const mask = h(
      'div',
      { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && close(false) },
      h(
        'div',
        { class: 'sp-sheet sp-mscope-sheet', role: 'dialog', 'aria-label': '发朋友圈' },
        h('div', { class: 'sp-sheet-title' }, '发朋友圈'),
        h('label', { class: 'sp-label' }, '这一刻的想法', text),
        h('label', { class: 'sp-label' }, '配图（可选，用文字描述）', image),
        h('div', { class: 'sp-label' }, '谁可以看', seg),
        scopeBox,
        h('div', { class: 'sp-cells sp-grouped sp-mscope-remind' }, remindBtn),
        remindBox,
        h('div', { class: 'sp-sheet-btns' }, h('button', { class: 'sp-btn-plain', onclick: () => close(false) }, '取消'), h('button', { class: 'sp-btn-primary', onclick: () => close(true) }, '发表')),
      ),
    );
    renderSeg();
    pane.el.append(mask);
    text.focus();
  });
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

/** 账单：按月份统计钱包流水（只读，不重复记）+ 手动记的手机外花销 */
function billsBody(phone: Phone, body: HTMLElement, currency: string, month: string, setMonth: (m: string) => void): void {
  const app = phone.app;
  const s = app.state!;
  const rows = billRows(s, app.chat());
  const months = [...new Set([monthKey(storyNow(s, app.chat()).minutes), ...rows.map(r => monthKey(r.at))])].sort().reverse();
  const m = month && months.includes(month) ? month : months[0]!;
  const sum = monthSummary(rows, m);
  const money = (c: number) => formatMoney(c, currency);
  const budget = s.bills?.budget;
  const max = Math.max(1, ...sum.cats.map(c => c[1]));
  // 手动记一笔
  let kind: 'out' | 'in' = 'out';
  let cat = BILL_CATS[0]!;
  const amt = h('input', { class: 'sp-field', inputmode: 'decimal', placeholder: '金额，例如 12.5' }) as HTMLInputElement;
  const note = h('input', { class: 'sp-field', placeholder: '备注（可选），例如 食堂午饭' }) as HTMLInputElement;
  const also = h('input', { type: 'checkbox', class: 'sp-check' }) as HTMLInputElement;
  const cats = h('div', { class: 'sp-cal-kinds' });
  const drawCats = () => cats.replaceChildren(...BILL_CATS.map(c => h('button', { class: `sp-chip${c === cat ? ' sp-on' : ''}`, onclick: () => ((cat = c), drawCats()) }, c)));
  drawCats();
  const kinds = h('div', { class: 'sp-cal-kinds' });
  const drawKinds = () => kinds.replaceChildren(h('button', { class: `sp-chip${kind === 'out' ? ' sp-on' : ''}`, onclick: () => ((kind = 'out'), drawKinds()) }, '支出'), h('button', { class: `sp-chip${kind === 'in' ? ' sp-on' : ''}`, onclick: () => ((kind = 'in'), drawKinds()) }, '收入'));
  drawKinds();
  const [y, mo] = m.split('-');
  body.replaceChildren(
    ...nn(h('div', { class: 'sp-shop-cats' }, months.map(x => h('button', { class: `sp-chip${x === m ? ' sp-on' : ''}`, onclick: () => setMonth(x) }, `${x.split('-')[0]}年${Number(x.split('-')[1])}月`))),
    h(
      'div',
      { class: 'sp-wallet-card sp-bill-card' },
      h('div', { class: 'sp-wallet-label' }, `${y}年${Number(mo)}月 支出`),
      h('div', { class: 'sp-wallet-amt' }, money(sum.out)),
      h('div', { class: 'sp-wallet-sub' }, `收入 ${money(sum.inc)}${budget ? ` · 预算 ${money(budget)}，${sum.out > budget ? `超出 ${money(sum.out - budget)}` : `还剩 ${money(budget - sum.out)}`}` : ''}`),
      budget ? h('div', { class: 'sp-w-bar' }, h('i', { style: { width: `${Math.min(100, (sum.out / budget) * 100)}%`, background: sum.out > budget ? '#e5484d' : '' } })) : null,
    ),
    sum.cats.length
      ? h(
          'div',
          { class: 'sp-bill-cats' },
          sum.cats.map(([c, v]) => h('div', { class: 'sp-bill-cat' }, h('span', null, c), h('i', null, h('b', { style: { width: `${(v / max) * 100}%` } })), h('span', null, money(v)))),
        )
      : null,
    h('div', { class: 'sp-section-title' }, '记一笔（手机外的花销，比如现金、线下吃饭）'),
    h('div', { class: 'sp-bill-form' }, kinds, cats, amt, note, h('label', { class: 'sp-check-row' }, also, '同时从钱包余额里加减（会留一条修正记录）'), h(
      'button',
      {
        class: 'sp-btn-primary',
        onclick: async () => {
          const r = await app.addBill(amt.value, kind, cat, note.value, also.checked);
          phone.toast(r.ok ? '已记下' : r.reason);
        },
      },
      '记下',
    )),
    h('div', { class: 'sp-section-title' }, '明细'),
    sum.rows.length
      ? h(
          'ul',
          { class: 'sp-list sp-rounded' },
          sum.rows.map(r =>
            h(
              'li',
              null,
              h(
                'div',
                { class: 'sp-row sp-ledger' },
                h('span', { class: 'sp-ledger-label' }, h('span', { class: 'sp-bill-tag' }, r.cat), r.label),
                h('span', { class: `sp-ledger-amt${r.amount > 0 ? ' sp-income' : ''}` }, `${r.amount > 0 ? '+' : ''}${money(r.amount)}`),
                h('button', { class: 'sp-mini-btn', 'aria-label': '分享这笔', onclick: () => openShare(phone, { source: 'bill', title: `${r.amount > 0 ? '收入' : '支出'} ${money(Math.abs(r.amount))}`, desc: `${r.cat} · ${r.label}` }) }, icon('share', 14)),
                r.manual ? h('button', { class: 'sp-mini-btn', onclick: async () => (await ask('删除这条记账？（钱包余额不会自动改回）')) && void app.removeBill(r.id) }, '删除') : null,
              ),
            ),
          ),
        )
      : h('div', { class: 'sp-empty' }, '这个月还没有记录'),
    h('button', { class: 'sp-cell', onclick: async () => { const v = await sheet(phone, '每月预算', [{ label: '金额（留空取消预算）', type: 'number', value: budget ? String(budget / 100) : '' }], '保存'); if (!v) return; const r = await app.setBudget(v[0] ?? ''); phone.toast(r.ok ? '已保存' : r.reason); } }, '设置每月预算'),
    h('p', { class: 'sp-hint' }, '手动记的默认不改余额。')),
  );
}
