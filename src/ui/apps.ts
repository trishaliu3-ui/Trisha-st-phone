import { formatMoney, friendRequests, walletState } from '../core/social.ts';
import { convList, displayName, totalUnread } from '../core/views.ts';
import * as host from '../host/st.ts';
import { avatar, h, icon } from './dom.ts';
import { WIDE, type AppMeta, type Phone, type View, type ViewFactory } from './phone.ts';
import type { Person } from '../core/types.ts';
import { settingsView } from './settings-view.ts';
import { chatView, createGroupView, groupAvatar, groupChatView, momentsView, newMomentsCount, sheet, walletView } from './social-views.ts';
export { chatView } from './social-views.ts';

// ---------- 主屏幕 ----------

type Glyph = Parameters<typeof icon>[0];

interface AppDef {
  id: string;
  name: string;
  glyph: Glyph;
  /** 图标底色渐变 */
  colors: [string, string];
  /** 已可用时的首页；未完成的 App 打开“建设中”页 */
  root?: () => ViewFactory;
  /** 未完成时：计划在哪个阶段完成、会有什么 */
  stage?: string;
  plan?: string;
  dock?: boolean;
  optional?: 'dating';
}

const APPS: AppDef[] = [
  { id: 'messages', name: '消息', glyph: 'chat', colors: ['#5ee07a', '#1fb34f'], root: () => messagesApp('chats'), dock: true },
  { id: 'square', name: '广场', glyph: 'square', colors: ['#5c6bff', '#2f2fb3'], stage: '第二阶段', plan: '公开动态平台：发帖、关注、评论、点赞、转发，陌生人也能看到和互动。', dock: true },
  { id: 'shop', name: '商店', glyph: 'bag', colors: ['#ff9a8b', '#ff5e62'], stage: '第三阶段', plan: '随剧情推荐商品、搜索、购物车、下单、配送、退款，以及买礼物送人。', dock: true },
  { id: 'settings', name: '设置', glyph: 'gear', colors: ['#c4c9d0', '#7d858f'], root: () => settingsView, dock: true },
  { id: 'wallet', name: '钱包', glyph: 'wallet', colors: ['#3a3a3c', '#111'], root: () => walletView },
  { id: 'calendar', name: '日历', glyph: 'calendar', colors: ['#ffffff', '#ececec'], stage: '第三阶段', plan: '剧情日期、生日纪念日、约定和节日，临近时提醒。' },
  { id: 'weather', name: '天气', glyph: 'weather', colors: ['#7ec8ff', '#3d8bfd'], stage: '第三阶段', plan: '剧情所在地的天气和预报，打开手机不会随机变化。' },
  { id: 'photos', name: '相册', glyph: 'photo', colors: ['#ffd36e', '#ff9f43'], stage: '第四阶段', plan: '保存聊天和动态里的图片描述，以及纪念时刻。' },
  { id: 'favorites', name: '收藏', glyph: 'star', colors: ['#ffb86c', '#f7743b'], stage: '第四阶段', plan: '收藏重要消息、礼物和纪念事件。' },
  { id: 'notes', name: '备忘录', glyph: 'note', colors: ['#fff3a0', '#ffd43b'], stage: '第四阶段', plan: '手动记录，随时查看。' },
  { id: 'diary', name: '日记', glyph: 'book', colors: ['#c3a6ff', '#8e6cf0'], stage: '第四阶段', plan: '按需生成日记并可以修改。' },
  { id: 'search', name: '搜索', glyph: 'search', colors: ['#9aa5b1', '#5f6b78'], stage: '第四阶段', plan: '一次搜索联系人、消息、动态、账单、订单和日程。' },
  { id: 'dating', name: '约会', glyph: 'heart', colors: ['#ff8fb1', '#ff4f81'], stage: '第四阶段', plan: '可选的成年人交友模块：浏览资料、匹配、应用内聊天和邀约。默认关闭。', optional: 'dating' },
];

function appIconEl(a: AppDef, size = 30): HTMLElement {
  return h('span', { class: 'sp-app-icon', style: { background: `linear-gradient(160deg, ${a.colors[0]}, ${a.colors[1]})`, color: a.id === 'calendar' ? '#ff3b30' : '#fff' } }, icon(a.glyph, size));
}

/** 应用栏需要的名称和图标 */
export function appMeta(id: string): AppMeta | undefined {
  const a = APPS.find(x => x.id === id);
  return a ? { id, name: a.name, iconEl: () => appIconEl(a, 24) } : undefined;
}

/** App 的首页；建设中的 App 也能打开（显示建设中说明） */
export function appRoot(id: string): ViewFactory | undefined {
  const a = APPS.find(x => x.id === id);
  if (!a) return undefined;
  return a.root ? a.root() : comingSoonView(a);
}

function comingSoonView(a: AppDef) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, a.name), h('div', { class: 'sp-nav-right' })),
      h(
        'div',
        { class: 'sp-app-body sp-soon' },
        appIconEl(a, 40),
        h('div', { class: 'sp-soon-title' }, `${a.name} · 建设中`),
        h('div', { class: 'sp-soon-stage' }, `计划在${a.stage ?? '后续版本'}完成`),
        h('p', { class: 'sp-soon-plan' }, a.plan ?? ''),
      ),
    );
    return { el };
  };
}

export function homeView(phone: Phone): View {
  const pane = phone.creating;
  const badges: HTMLElement[] = [];
  const appIcon = (a: AppDef, dock: boolean) => {
    const badge = h('span', { class: 'sp-app-badge sp-hidden' });
    if (a.id === 'messages') badges.push(badge);
    const iconEl = appIconEl(a);
    iconEl.append(badge);
    if (!a.root) iconEl.append(h('span', { class: 'sp-app-wip', title: '建设中' }));
    return h(
      'button',
      { class: `sp-app${a.root ? '' : ' sp-app-soon'}`, dataset: { app: a.id }, onclick: () => phone.openApp(a.id, appRoot(a.id)!), 'aria-label': a.root ? a.name : `${a.name}（建设中）` },
      iconEl,
      dock ? null : h('span', { class: 'sp-app-name' }, a.name),
    );
  };
  const notice = h('div', { class: 'sp-home-notice' });
  const grid = h('div', { class: 'sp-grid' });
  const dock = h('div', { class: 'sp-dock' });
  let dating: boolean | null = null;
  const renderIcons = () => {
    if (dating === phone.settings.datingApp) return;
    dating = phone.settings.datingApp;
    badges.length = 0;
    const apps = APPS.filter(a => !a.optional || (a.optional === 'dating' && dating));
    grid.replaceChildren(...apps.filter(a => !a.dock).map(a => appIcon(a, false)));
    dock.replaceChildren(...apps.filter(a => a.dock).map(a => appIcon(a, true)));
  };
  const el = h('div', { class: 'sp-home' }, h('div', { class: 'sp-home-widget' }, h('div', { class: 'sp-widget-title' }, '小手机'), notice), grid, dock);
  const update = () => {
    renderIcons();
    const app = phone.app;
    const s = app.state;
    const unread = s ? totalUnread(s, app.chat()) : 0;
    for (const b of badges) {
      b.textContent = unread ? String(unread) : '';
      b.classList.toggle('sp-hidden', !unread);
    }
    notice.textContent = app.loadError ? `存档无法读取：${app.loadError}` : !s ? '先打开一个聊天' : unread ? `${unread} 条未读消息` : '没有新消息';
  };
  update();
  return { el, update, dark: true };
}

// ---------- 消息 App ----------

type Tab = 'chats' | 'contacts' | 'discover' | 'me';
const TABS: { id: Tab; name: string; glyph: Glyph }[] = [
  { id: 'chats', name: '消息', glyph: 'chat' },
  { id: 'contacts', name: '通讯录', glyph: 'person' },
  { id: 'discover', name: '发现', glyph: 'moments' },
  { id: 'me', name: '我', glyph: 'me' },
];

/** 消息 App：窄屏单栏；宽屏（展开整屏）左边列表、右边聊天。 */
function messagesApp(initial: Tab) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const wide = pane.width >= WIDE;
    let tab: Tab = initial;
    let detail: View | null = null;
    const body = h('div', { class: 'sp-master-body' });
    const title = h('div', { class: 'sp-nav-title' });
    const right = h('div', { class: 'sp-nav-right' });
    const tabs = h('nav', { class: 'sp-tabbar' });
    const large = h('h1', { class: 'sp-large-title' });
    const master = h(
      'div',
      { class: 'sp-master' },
      h('header', { class: 'sp-nav sp-nav-plain' }, h('button', { class: 'sp-nav-btn', 'aria-label': '返回主屏幕', title: '回到主屏幕（App 留在后台）', onclick: () => pane.pop() }, icon('back')), title, right),
      h('div', { class: 'sp-app-body sp-master-scroll' }, large, body),
      tabs,
    );
    const detailHost = h('div', { class: 'sp-detail' }, h('div', { class: 'sp-empty' }, '选择一个会话'));
    const el = h('div', { class: `sp-app-screen${wide ? ' sp-two-col' : ''}` }, master, wide ? detailHost : null);

    const showDetail = (factory: (p: Phone) => View) => {
      detail?.destroy?.();
      phone.creating = pane;
      phone.embedding = true;
      phone.embedClose = () => {
        detail?.destroy?.();
        detail = null;
        detailHost.replaceChildren(h('div', { class: 'sp-empty' }, '选择一个会话'));
        render();
      };
      try {
        detail = factory(phone);
        detail.factory ??= factory;
      } finally {
        phone.embedding = false;
        phone.embedClose = null;
      }
      detailHost.replaceChildren(detail.el);
      render();
    };
    const open = (factory: (p: Phone) => View) => (wide ? showDetail(factory) : pane.push(factory));

    const render = () => {
      const app = phone.app;
      const s = app.state;
      const selected = detail?.personId;
      large.textContent = TABS.find(x => x.id === tab)!.name;
      title.textContent = '';
      right.replaceChildren();
      tabs.replaceChildren(
        ...TABS.map(t =>
          h(
            'button',
            { class: `sp-tab${t.id === tab ? ' sp-on' : ''}`, onclick: () => ((tab = t.id), render()) },
            icon(t.glyph, 22),
            h('span', null, t.name),
          ),
        ),
      );
      if (!s) {
        body.replaceChildren(h('div', { class: 'sp-empty' }, app.loadError ? `存档无法读取：${app.loadError}` : '先在酒馆里打开一个聊天'));
        return;
      }
      if (tab === 'chats') {
        right.append(
          h(
            'button',
            {
              class: 'sp-nav-btn',
              title: '刷新：让联系人按剧情决定是否发来新消息（会调用一次模型）',
              'aria-label': '刷新',
              onclick: () => {
                const wait = app.refreshWait();
                if (wait > 0) return phone.toast(`刷新冷却中，${Math.ceil(wait / 1000)} 秒后再试`);
                void app.refresh();
              },
            },
            icon('refresh'),
          ),
          h('button', { class: 'sp-nav-btn', title: '发起群聊', 'aria-label': '发起群聊', onclick: () => open(createGroupView) }, icon('plus')),
        );
        const list = convList(s, app.chat());
        body.replaceChildren(
          list.length
            ? h(
                'ul',
                { class: 'sp-list' },
                list.map(c =>
                  h(
                    'li',
                    null,
                    h(
                      'button',
                      { class: `sp-row${selected === c.key ? ' sp-selected' : ''}`, onclick: () => open(c.group ? groupChatView(c.key) : chatView(c.key)) },
                      c.group ? groupAvatar(c.group.members.map(m => s.people[m]?.name ?? '?')) : avatar(c.person?.name ?? '?', 46),
                      h(
                        'div',
                        { class: 'sp-row-main' },
                        h('div', { class: 'sp-row-top' }, h('span', { class: 'sp-row-name' }, c.title), c.pinned ? h('span', { class: 'sp-pin' }, '置顶') : null, c.group && !c.group.userIn ? h('span', { class: 'sp-tag-warn' }, '已退出') : null),
                        h(
                          'div',
                          { class: 'sp-row-sub' },
                          app.typing.has(c.key) ? '正在输入…' : c.last ? `${c.last.mine ? '我：' : c.group && c.last.actor !== 'user' && c.last.kind !== 'system' ? `${displayName(s, c.last.actor)}：` : ''}${c.last.text}` : '',
                        ),
                      ),
                      c.unread ? h('span', { class: 'sp-unread' }, String(c.unread)) : null,
                    ),
                  ),
                ),
              )
            : h('div', { class: 'sp-empty' }, '还没有会话。去通讯录找个人聊聊吧。'),
        );
      } else if (tab === 'contacts') {
        right.append(h('button', { class: 'sp-nav-btn', 'aria-label': '添加联系人', onclick: () => open(addContactView) }, icon('plus')));
        const contactRow = (p: Person, sub: string, extra?: HTMLElement | null) =>
          h(
            'li',
            null,
            h(
              'button',
              { class: `sp-row${selected === p.id ? ' sp-selected' : ''}`, onclick: () => open(personView(p.id)) },
              avatar(p.name, 44),
              h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-top' }, h('span', { class: 'sp-row-name' }, displayName(s, p.id)), extra ?? null), h('div', { class: 'sp-row-sub' }, sub)),
            ),
          );
        const sortByName = (a: Person, b: Person) => displayName(s, a.id).localeCompare(displayName(s, b.id), 'zh');
        const contacts = Object.values(s.people).filter(p => s.contacts[p.id]).sort(sortByName);
        const others = Object.values(s.people).filter(p => !s.contacts[p.id]).sort(sortByName);
        const incoming = friendRequests(s, app.chat()).filter(r => r.status === 'pending' && r.to === 'user').length;
        body.replaceChildren(
          ...[h(
            'div',
            { class: 'sp-cells sp-grouped' },
            h(
              'button',
              { class: 'sp-cell sp-cell-row', onclick: () => open(friendRequestsView) },
              h('span', { class: 'sp-cell-ic', style: { background: 'linear-gradient(160deg,#ffc27a,#ff8a3d)' } }, icon('person', 18)),
              h('span', { class: 'sp-cell-text' }, '新的朋友'),
              incoming ? h('span', { class: 'sp-unread' }, String(incoming)) : null,
              h('span', { class: 'sp-chev' }, '›'),
            ),
          ),
          contacts.length
            ? h('ul', { class: 'sp-list' }, contacts.map(p => contactRow(p, p.summary, s.contacts[p.id]?.blocked ? h('span', { class: 'sp-tag-warn' }, '已拉黑') : null)))
            : h('div', { class: 'sp-empty' }, '通讯录是空的。点右上角 + 添加当前角色，或创建新人物。'),
          others.length
            ? h(
                'div',
                null,
                h('div', { class: 'sp-section-title sp-pad' }, '认识的人（还不是联系人）'),
                h('ul', { class: 'sp-list' }, others.map(p => contactRow(p, p.source === 'story' || p.source === 'generated' ? `剧情中出现 · ${p.summary}` : p.summary))),
              )
            : null].filter((x): x is HTMLDivElement => !!x),
        );
      } else if (tab === 'discover') {
        const fresh = newMomentsCount(s, app.chat());
        body.replaceChildren(
          h(
            'div',
            { class: 'sp-cells sp-grouped' },
            h('button', { class: 'sp-cell sp-cell-row', onclick: () => pane.push(momentsView) }, h('span', { class: 'sp-cell-ic', style: { background: 'linear-gradient(160deg,#7be495,#2fb35a)' } }, icon('moments', 18)), h('span', { class: 'sp-cell-text' }, '朋友圈'), fresh ? h('span', { class: 'sp-dot' }) : null, h('span', { class: 'sp-chev' }, '›')),
          ),
        );
      } else {
        const { user } = host.names();
        const w = walletState(s, app.chat());
        body.replaceChildren(
          h('div', { class: 'sp-me sp-me-row' }, avatar(user, 64), h('div', null, h('div', { class: 'sp-me-name' }, user), h('div', { class: 'sp-row-sub' }, '手机主人'))),
          h(
            'div',
            { class: 'sp-cells sp-grouped' },
            h('button', { class: 'sp-cell sp-cell-row', onclick: () => open(walletView) }, h('span', { class: 'sp-cell-ic', style: { background: 'linear-gradient(160deg,#5ee07a,#1fb34f)' } }, icon('wallet', 18)), h('span', { class: 'sp-cell-text' }, '服务 · 钱包'), h('span', { class: 'sp-cell-val' }, w.initialized ? formatMoney(w.balance, w.currency) : '未设置'), h('span', { class: 'sp-chev' }, '›')),
          ),
          h(
            'div',
            { class: 'sp-cells sp-grouped' },
            h('button', { class: 'sp-cell sp-cell-row', onclick: () => open(settingsView) }, h('span', { class: 'sp-cell-ic', style: { background: 'linear-gradient(160deg,#c4c9d0,#7d858f)' } }, icon('gear', 18)), h('span', { class: 'sp-cell-text' }, '外观与设置'), h('span', { class: 'sp-chev' }, '›')),
          ),
        );
      }
    };
    render();
    return {
      el,
      update: () => {
        render();
        detail?.update?.();
      },
      destroy: () => detail?.destroy?.(),
      get personId() {
        return detail?.personId;
      },
      get detailFactory() {
        return detail?.factory;
      },
      ...(wide ? { showDetail } : {}),
    };
  };
}

// ---------- 添加联系人 / 人物资料 ----------

function addContactView(phone: Phone): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const { char } = host.names();
  const name = h('input', { class: 'sp-field', placeholder: '姓名或称呼（必填）', maxlength: 40 }) as HTMLInputElement;
  const summary = h('textarea', { class: 'sp-field', rows: 3, placeholder: '一句人物设定，例如：大学室友，嘴硬心软，学医' }) as HTMLTextAreaElement;
  const style = h('textarea', { class: 'sp-field', rows: 2, placeholder: '说话习惯（可选），例如：短句、冷幽默、少表情' }) as HTMLTextAreaElement;
  const remark = h('input', { class: 'sp-field', placeholder: '备注名（可选）', maxlength: 40 }) as HTMLInputElement;
  const greeting = h('input', { class: 'sp-field', placeholder: '申请附言（可选），例如：我是今天坐你旁边的', maxlength: 60 }) as HTMLInputElement;
  let mode: 'direct' | 'request' = 'direct';
  const modeSeg = h('div', { class: 'sp-seg', role: 'radiogroup', 'aria-label': '添加方式' });
  const renderSeg = () =>
    modeSeg.replaceChildren(
      ...(
        [
          ['direct', '直接添加（已经认识）'],
          ['request', '发送好友申请'],
        ] as const
      ).map(([v, label]) =>
        h('button', { class: `sp-seg-btn${mode === v ? ' sp-on' : ''}`, role: 'radio', 'aria-checked': String(mode === v), onclick: () => ((mode = v), renderSeg(), greeting.classList.toggle('sp-hidden', mode !== 'request')) }, label),
      ),
    );
  renderSeg();
  greeting.classList.add('sp-hidden');

  const aiBtn = h('button', { class: 'sp-mini-btn', title: '根据已填的名字或一句设定，让 AI 补全人物资料（会调用一次模型）' }, '✦ AI 补全') as HTMLButtonElement;
  aiBtn.addEventListener('click', async () => {
    const seed = [name.value.trim(), summary.value.trim()].filter(Boolean).join('，');
    if (!seed) return phone.toast('先写个名字或一句设定');
    aiBtn.disabled = true;
    aiBtn.textContent = '补全中…';
    const r = await app.completePerson(seed);
    aiBtn.disabled = false;
    aiBtn.textContent = '✦ AI 补全';
    if (typeof r === 'string') return phone.toast(r);
    if (!name.value.trim()) name.value = r.name;
    summary.value = r.summary || summary.value;
    if (!style.value.trim()) style.value = r.speechStyle;
    phone.toast('已补全，可以再修改');
  });

  const submitChar = async () => {
    const r = await app.addCharacterContact(mode, greeting.value);
    phone.toast(r.ok ? (mode === 'direct' ? `已添加 ${char}` : '好友申请已发送') : r.reason);
    if (r.ok) back();
  };
  const submitNew = async () => {
    if (!name.value.trim()) return phone.toast('请填写姓名');
    const base = { name: name.value, summary: summary.value, ...(style.value.trim() ? { speechStyle: style.value } : {}), ...(remark.value.trim() ? { remark: remark.value } : {}) };
    if (mode === 'direct') {
      const r = await app.createPerson({ ...base, addContact: true });
      phone.toast(r.ok ? '已添加' : r.reason);
      if (r.ok) back();
      return;
    }
    const r = await app.createPerson({ ...base, addContact: false });
    if (!r.ok) return phone.toast(r.reason);
    const q = await app.sendFriendRequest(r.eventId, greeting.value);
    phone.toast(q.ok ? '好友申请已发送' : q.reason);
    if (q.ok) back();
  };

  const el = h(
    'div',
    { class: 'sp-app-screen' },
    h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '添加联系人'), h('div', { class: 'sp-nav-right' })),
    h(
      'div',
      { class: 'sp-app-body sp-form' },
      h('div', { class: 'sp-section-title' }, '添加方式'),
      modeSeg,
      greeting,
      char ? h('button', { class: 'sp-cell sp-cell-primary', onclick: () => void submitChar() }, `${mode === 'direct' ? '添加' : '申请添加'}当前角色：${char}`) : null,
      h('div', { class: 'sp-section-title sp-row-between' }, h('span', null, '或者创建新人物'), aiBtn),
      name,
      summary,
      style,
      remark,
      h('p', { class: 'sp-hint' }, '可以只写名字或一句设定，点“AI 补全”生成资料后再改。不清楚的关系和经历留空，插件不会自动编成既定事实。'),
      h('button', { class: 'sp-btn-primary', onclick: () => void submitNew() }, '创建'),
    ),
  );
  return { el };
}

/** 新的朋友：别人发来的申请可以接受或忽略；自己发出的显示状态 */
function friendRequestsView(phone: Phone): View {
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-form' });
  const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav' }, phone.backButton(phone.creating), h('div', { class: 'sp-nav-title' }, '新的朋友'), h('div', { class: 'sp-nav-right' })), body);
  const render = () => {
    const s = app.state;
    if (!s) return;
    const list = friendRequests(s, app.chat());
    body.replaceChildren(
      list.length
        ? h(
            'ul',
            { class: 'sp-list sp-rounded sp-mt' },
            list.map(r => {
              const other = r.from === 'user' ? r.to : r.from;
              const p = s.people[other];
              const status =
                r.status === 'accepted'
                  ? h('span', { class: 'sp-req-done' }, '已添加')
                  : r.status === 'declined'
                    ? h('span', { class: 'sp-req-done' }, r.from === 'user' ? '未通过' : '已忽略')
                    : r.from === 'user'
                      ? h('span', { class: 'sp-req-done' }, '等待验证')
                      : h(
                          'span',
                          { class: 'sp-req-actions' },
                          h('button', { class: 'sp-mini-btn', onclick: async () => (phone.toast((await app.respondFriendRequest(r.eventId, false)).ok ? '已忽略' : '操作失败'), render()) }, '忽略'),
                          h('button', { class: 'sp-mini-btn sp-solid', onclick: async () => (phone.toast((await app.respondFriendRequest(r.eventId, true)).ok ? '已添加为联系人' : '操作失败'), render()) }, '接受'),
                        );
              return h(
                'li',
                null,
                h(
                  'div',
                  { class: 'sp-row' },
                  avatar(p?.name ?? '?', 44),
                  h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-name' }, p?.name ?? '未知'), h('div', { class: 'sp-row-sub' }, r.greeting || (r.from === 'user' ? '你发出的申请' : '请求添加你为好友'))),
                  status,
                ),
              );
            }),
          )
        : h('div', { class: 'sp-empty' }, '暂时没有好友申请'),
    );
  };
  render();
  return { el, update: render };
}

export function personView(personId: string) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-form' });
    const el = h(
      'div',
      { class: 'sp-app-screen' },
      h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '联系人资料'), h('div', { class: 'sp-nav-right' })),
      body,
    );
    const render = () => {
      const s = app.state;
      const p = s?.people[personId];
      if (!s || !p) return body.replaceChildren(h('div', { class: 'sp-empty' }, '人物不存在'));
      const c = s.contacts[personId];
      const remark = h('input', { class: 'sp-field', value: c?.remark ?? '', placeholder: '备注名', maxlength: 40 }) as HTMLInputElement;
      const summary = h('textarea', { class: 'sp-field', rows: 3, value: p.summary }) as HTMLTextAreaElement;
      const style = h('textarea', { class: 'sp-field', rows: 2, value: p.speechStyle ?? '', placeholder: '说话习惯（可选）' }) as HTMLTextAreaElement;
      const sourceLabel = { manual: '手动创建', worldbook: '世界书', character: '当前角色卡', story: '剧情中出现', generated: '模型生成' }[p.source];
      body.replaceChildren(
        ...[
        h('div', { class: 'sp-me' }, avatar(p.name, 72), h('div', { class: 'sp-me-name' }, p.name), h('div', { class: 'sp-row-sub' }, `来源：${sourceLabel}`)),
        h('label', { class: 'sp-label' }, '备注名', remark),
        h('label', { class: 'sp-label' }, '人物设定', summary),
        h('label', { class: 'sp-label' }, '说话习惯', style),
        h(
          'button',
          {
            class: 'sp-btn-primary',
            onclick: async () => {
              const r = await app.updatePerson(personId, { remark: remark.value, summary: summary.value, speechStyle: style.value });
              phone.toast(r.ok ? '已保存' : r.reason);
            },
          },
          '保存',
        ),
        c
          ? h(
              'div',
              { class: 'sp-cells' },
              h('button', { class: 'sp-cell', onclick: () => phone.openDetail(pane, chatView(personId)) }, '发消息'),
              h('button', { class: 'sp-cell', onclick: async () => (await app.updatePerson(personId, { pinned: !c.pinned }), render()) }, c.pinned ? '取消置顶' : '置顶会话'),
              h('button', { class: 'sp-cell', onclick: async () => (await app.updatePerson(personId, { muted: !c.muted }), render()) }, c.muted ? '关闭免打扰' : '消息免打扰'),
              h('button', { class: 'sp-cell sp-danger', onclick: async () => (await app.setBlocked(personId, !c.blocked), render()) }, c.blocked ? '解除拉黑' : '拉黑（只在本 App）'),
            )
          : (() => {
              const pending = friendRequests(s, app.chat()).find(r => r.status === 'pending' && (r.to === personId || r.from === personId));
              if (pending)
                return h('p', { class: 'sp-hint sp-center sp-mt' }, pending.from === 'user' ? '好友申请已发送，等待对方验证' : '对方向你发了好友申请，可以在“新的朋友”里处理');
              return h(
                'div',
                { class: 'sp-cells sp-mt' },
                h('button', { class: 'sp-cell', onclick: async () => (phone.toast((await app.addContact(personId)).ok ? '已添加为联系人' : '添加失败'), render()) }, '直接加为联系人（已经认识）'),
                h(
                  'button',
                  {
                    class: 'sp-cell',
                    onclick: async () => {
                      const v = await sheet(phone, '发送好友申请', [{ label: '申请附言（可以留空）', placeholder: '例如：我是今天坐你旁边的' }], '发送');
                      if (!v) return;
                      const g = v[0] ?? '';
                      phone.toast((await app.sendFriendRequest(personId, g)).ok ? '好友申请已发送' : '发送失败');
                      render();
                    },
                  },
                  '发送好友申请',
                ),
              );
            })(),
        ].filter((x): x is NonNullable<typeof x> => !!x),
      );
    };
    render();
    // 资料页的输入框不随后台更新重绘，避免冲掉正在编辑的内容
    return { el, personId };
  };
}

// ---------- 锁屏 ----------

export function lockView(phone: Phone, unlock: () => void): HTMLElement {
  const app = phone.app;
  const s = app.state;
  const items = s
    ? convList(s, app.chat())
        .filter(c => c.unread && !(c.person && s.contacts[c.person.id]?.muted))
        .slice(0, 4)
    : [];
  const openConv = (key: string, isGroup: boolean) => {
    unlock();
    openConversation(phone, key, isGroup);
  };
  let startY: number | null = null;
  const el = h(
    'div',
    {
      class: 'sp-lock-inner',
      onpointerdown: (e: PointerEvent) => (startY = e.clientY),
      onpointerup: (e: PointerEvent) => {
        if (startY !== null && startY - e.clientY > 40) unlock();
        startY = null;
      },
    },
    h('div', { class: 'sp-lock-date' }, '剧情日期待接入'),
    h('div', { class: 'sp-lock-time' }, '9:41'),
    h(
      'div',
      { class: 'sp-lock-notes' },
      items.map(c =>
        h(
          'button',
          { class: 'sp-lock-note', onclick: () => openConv(c.key, !!c.group) },
          h('span', { class: 'sp-banner-app' }, '消息'),
          h('b', null, c.title),
          h('span', { class: 'sp-banner-text' }, c.unread > 1 ? `${c.unread} 条新消息` : (c.last?.text ?? '')),
        ),
      ),
    ),
    h('button', { class: 'sp-lock-hint', onclick: () => unlock() }, '点按或上滑解锁'),
  );
  return el;
}

/** 从通知、锁屏打开某个会话：宽屏时先进消息 App 再在右栏打开。 */
export function openConversation(phone: Phone, key: string, isGroup = false): void {
  const pane = phone.openApp('messages', messagesApp('chats'));
  pane.popToRoot();
  phone.openDetail(pane, isGroup ? groupChatView(key) : chatView(key));
}

export function openMoments(phone: Phone): void {
  const pane = phone.openApp('messages', messagesApp('chats'));
  pane.popToRoot();
  pane.push(momentsView);
}
