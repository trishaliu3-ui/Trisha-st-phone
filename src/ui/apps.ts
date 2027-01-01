import { coupleBlock } from './couple-view.ts';
import { theirPhoneBlock } from './their-phone-view.ts';
import { tierBlock } from './tier-block.ts';
import { RANGE_LABEL, readRange, type MomentRange } from '../core/moment-scope.ts';
import { ask, choose } from './confirm.ts';
import { saveImage } from './assets.ts';
import { likedSongs } from '../core/share-ref.ts';
import { MEMO_EVERY, memoBacklog, memoFor } from '../core/memo.ts';
import { formatMoney, friendRequests, pendingMoments, walletState } from '../core/social.ts';
import { convList, displayName } from '../core/views.ts';
import { pendingLine, pendingSpots, type PendingSpot } from '../core/collapsed.ts';
import * as host from '../host/st.ts';
import { DEFAULT_APP_NAMES, loreAppNames, suggestedName } from '../core/app-names.ts';
import { guessWorld, type WorldKind } from '../core/world-style.ts';
import { groupIdeas, guessSetting, type GroupIdea, type GroupSetting } from '../core/group-plan.ts';
import { wallIdeas, wallSummary, WALL_LABEL, type WallIdea, type WallKind } from '../core/wall.ts';
import type { PersonDraft } from '../app.ts';
import { imageUrl } from './assets.ts';
import { chooseImage } from './library.ts';
import { avatar, h, icon, onLongPress, switchEl } from './dom.ts';
import { INITIATIVE_LABEL, POSTS_LABEL, SOCIAL_LABEL, SPEED_LABEL, TALK_LABEL, type OnlineStyle } from '../core/online.ts';
import { WIDE, type AppMeta, type Phone, type View, type ViewFactory } from './phone.ts';
import type { Archive, Person } from '../core/types.ts';
import type { AppCustom, HomeLayout } from '../settings.ts';
import { ICONS } from './dom.ts';
import { saveSettings } from '../host/st.ts';
import { personaHistory } from '../core/persona.ts';
import { parts, realMinutes, storyNow, timeStr, WEEKDAYS } from '../core/clock.ts';
import { lunarOf, upcoming } from '../core/calendar.ts';
import { weatherGlyph, weatherHere } from '../core/weather.ts';
import { calendarView, weatherView } from './time-views.ts';
import { chatSettingsView, settingsView } from './settings-view.ts';
import { popMenu } from './chat-view.ts';
import { chatView, createGroupView, groupAvatar, groupChatView, momentsView, nav, newMomentsCount, nn, pav, sheet, transferView, walletView } from './social-views.ts';
import { squareApp } from './square-app.ts';
import { shopApp } from './shop-app.ts';
import { readerApp } from './reader-app.ts';
import { mailApp } from './mail-app.ts';
import { callsApp } from './calls-app.ts';
import { musicApp } from './music-app.ts';
import { datingApp } from './dating-app.ts';
import { gamesApp } from './games-app.ts';
import { favsApp, notesApp, photosApp, searchApp } from './tools-apps.ts';
export { chatView } from './social-views.ts';

// ---------- 主屏幕 ----------

type Glyph = Parameters<typeof icon>[0];

export interface AppDef {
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

export const APPS: AppDef[] = [
  { id: 'phone', name: DEFAULT_APP_NAMES.phone!, glyph: 'phone', colors: ['#6cf08a', '#22b84f'], root: () => callsApp, dock: true },
  { id: 'messages', name: DEFAULT_APP_NAMES.messages!, glyph: 'chat', colors: ['#5ee07a', '#1fb34f'], root: () => messagesApp('chats'), dock: true },
  { id: 'square', name: DEFAULT_APP_NAMES.square!, glyph: 'square', colors: ['#5c6bff', '#2f2fb3'], root: () => squareApp, dock: true },
  { id: 'shop', name: DEFAULT_APP_NAMES.shop!, glyph: 'bag', colors: ['#ff9a8b', '#ff5e62'], root: () => shopApp, dock: true },
  { id: 'settings', name: DEFAULT_APP_NAMES.settings!, glyph: 'gear', colors: ['#c4c9d0', '#7d858f'], root: () => settingsView, dock: true },
  { id: 'wallet', name: DEFAULT_APP_NAMES.wallet!, glyph: 'wallet', colors: ['#3a3a3c', '#111'], root: () => walletView },
  { id: 'calendar', name: DEFAULT_APP_NAMES.calendar!, glyph: 'calendar', colors: ['#ffffff', '#ececec'], root: () => calendarView },
  { id: 'weather', name: DEFAULT_APP_NAMES.weather!, glyph: 'weather', colors: ['#7ec8ff', '#3d8bfd'], root: () => weatherView },
  { id: 'reader', name: DEFAULT_APP_NAMES.reader!, glyph: 'book', colors: ['#f6d7a7', '#c98b4b'], root: () => readerApp },
  { id: 'photos', name: DEFAULT_APP_NAMES.photos!, glyph: 'photo', colors: ['#ffd36e', '#ff9f43'], root: () => photosApp },
  { id: 'favorites', name: DEFAULT_APP_NAMES.favorites!, glyph: 'star', colors: ['#ffb86c', '#f7743b'], root: () => favsApp },
  { id: 'notes', name: DEFAULT_APP_NAMES.notes!, glyph: 'note', colors: ['#fff3a0', '#ffd43b'], root: () => notesApp },
  { id: 'search', name: DEFAULT_APP_NAMES.search!, glyph: 'search', colors: ['#9aa5b1', '#5f6b78'], root: () => searchApp },
  { id: 'mail', name: DEFAULT_APP_NAMES.mail!, glyph: 'mail', colors: ['#8ec5ff', '#4a8fe7'], root: () => mailApp },
  { id: 'games', name: DEFAULT_APP_NAMES.games!, glyph: 'smile', colors: ['#b18cff', '#7a5cff'], root: () => gamesApp },
  { id: 'music', name: DEFAULT_APP_NAMES.music!, glyph: 'music', colors: ['#ff6b81', '#e8364f'], root: () => musicApp },
  { id: 'dating', name: DEFAULT_APP_NAMES.dating!, glyph: 'flame', colors: ['#ff8a5c', '#ff3d6e'], root: () => datingApp, optional: 'dating' },
];

/** 主屏幕布局和自定义（名字、图标、颜色）；启动时由 index 传入设置 */
let homeCfg: () => HomeLayout | undefined = () => undefined;
export function useHomeSettings(get: () => HomeLayout): void {
  homeCfg = get;
}
const customOf = (id: string): AppCustom => homeCfg()?.custom?.[id] ?? {};
export const appName = (a: AppDef): string => customOf(a.id).name || a.name;

/** App 现在叫什么（你改过名字就用你改的），给各个 App 的标题用 */
export function appTitle(id: string): string {
  const a = APPS.find(x => x.id === id);
  return a ? appName(a) : id;
}

/** App 图标：底色和线条颜色由主题决定；自己改过的用自己的图标、图片和颜色 */
export function appIconEl(a: AppDef, size = 28): HTMLElement {
  const c = customOf(a.id);
  const glyph = (c.glyph && c.glyph in ICONS ? c.glyph : a.glyph) as Glyph;
  const svg = icon(glyph, size);
  svg.setAttribute('stroke-width', '1.5');
  const el = h('span', { class: `sp-app-icon${c.c1 || c.image ? ' sp-app-custom' : ''}`, dataset: { app: a.id }, style: { '--ic-a': c.c1 || a.colors[0], '--ic-b': c.c2 || c.c1 || a.colors[1], ...(c.c1 ? { '--ic-fg': c.fg || '#ffffff' } : {}) } as Record<string, string> }, svg);
  if (c.image)
    void imageUrl(c.image).then(u => {
      if (!u) return;
      el.style.backgroundImage = `url("${u}")`;
      el.classList.add('sp-app-img');
    });
  return el;
}

/** 应用栏需要的名称和图标 */
export function appMeta(id: string): AppMeta | undefined {
  const a = APPS.find(x => x.id === id);
  return a ? { id, name: appName(a), iconEl: () => appIconEl(a, 24) } : undefined;
}

export interface FolderDef {
  folder: true;
  id: string;
  name: string;
  apps: AppDef[];
}

/** 按设置排好的主屏幕：Dock 和图标格子（格子里可以有文件夹） */
export function homeLayout(dating: boolean): { grid: (AppDef | FolderDef)[]; dock: AppDef[] } {
  const cfg = homeCfg();
  const hidden = new Set(cfg?.hidden ?? []);
  const apps = APPS.filter(a => (!a.optional || (a.optional === 'dating' && dating)) && !hidden.has(a.id));
  const byId = new Map(apps.map(a => [a.id, a]));
  const dockIds = cfg?.dock?.length ? cfg.dock.filter(id => byId.has(id)).slice(0, 5) : apps.filter(a => a.dock).map(a => a.id);
  const inFolder = new Set<string>();
  const folders: FolderDef[] = [];
  for (const [id, f] of Object.entries(cfg?.folders ?? {})) {
    const list = f.apps.filter(x => byId.has(x) && !dockIds.includes(x) && !inFolder.has(x));
    if (!list.length) continue;
    list.forEach(x => inFolder.add(x));
    folders.push({ folder: true, id, name: f.name, apps: list.map(x => byId.get(x)!) });
  }
  const rest: (AppDef | FolderDef)[] = [...apps.filter(a => !dockIds.includes(a.id) && !inFolder.has(a.id)), ...folders];
  const order = cfg?.grid ?? [];
  rest.sort((x, y) => (order.indexOf(x.id) + 1 || 999) - (order.indexOf(y.id) + 1 || 999));
  return { dock: dockIds.map(id => byId.get(id)!), grid: rest };
}

export const isFolder = (x: AppDef | FolderDef): x is FolderDef => 'folder' in x;

// ---------- App 叫法（0.50，任务 3.3） ----------
/** 这个聊天的世界书里写到的 App 名字、世界观；换聊天后重新读 */
let named: { key: string; lore: Record<string, string>; world: WorldKind; setting: GroupSetting; ideas: GroupIdea[]; walls: WallIdea[] } | null = null;
let naming: Promise<void> | null = null;
/** 读世界书（异步），算出每个 App 的建议名字；同一个聊天只读一次 */
export function refreshAppSuggestions(force = false): Promise<void> {
  const key = host.chatKey();
  if (!force && named?.key === key) return Promise.resolve();
  naming ??= (async () => {
    let lore = '';
    try {
      lore = (await host.loreEntries()).filter(e => !host.isFormatEntry(e) && !host.isMemoryEntry(e)).map(e => e.content).join('\n').slice(0, 60_000);
    } catch {
      lore = '';
    }
    const cards = `${host.loreExcerpt(4000)}\n${host.characterCards(4000).map(c => c.text).join('\n')}`;
    const world = guessWorld(`${cards}\n${lore.slice(0, 8000)}`);
    // 4.1：按世界观建议的群（设定、世界书里认出的班级宿舍球队……）
    const setText = `${host.personaText()}\n${cards}\n${lore.slice(0, 30_000)}`;
    const setting = guessSetting(setText, world);
    named = { key, lore: loreAppNames(`${lore}\n${cards}`), world, setting, ideas: groupIdeas(setting, setText), walls: wallIdeas(setting, setText) };
  })().finally(() => (naming = null));
  return naming;
}
/** 这个聊天的世界书读过了没有 */
export const appSuggestionsReady = (): boolean => named?.key === host.chatKey();
/** 按世界观建议的群（还没读过世界书就是空的；先 await refreshAppSuggestions()） */
export const groupPlan = (): { setting: GroupSetting; ideas: GroupIdea[] } | null => (named && named.key === host.chatKey() ? { setting: named.setting, ideas: named.ideas } : null);
/** 按世界观建议的墙（4.7：表白墙、二手墙、失物招领） */
export const wallPlan = (): WallIdea[] => (named && named.key === host.chatKey() ? named.walls : []);
/** 读过的世界观（还没读过当作现代中文） */
export const appWorld = (): WorldKind => named?.world ?? 'modern';
/** 某个 App 的建议名字（世界书里写的优先，其次按世界观）；没有就是 null */
export function appSuggestion(id: string): { name: string; from: 'lore' | 'world' } | null {
  const a = APPS.find(x => x.id === id);
  if (!a || !named || id === 'settings') return null;
  return suggestedName(id, a.name, named.lore, named.world);
}
/** 改名：空串 = 恢复默认名字。图标、标题、通知、设置、交给正文的内容都跟着换（都是现读 appName） */
export function renameApp(settings: { home: HomeLayout }, id: string, name: string): void {
  const a = APPS.find(x => x.id === id);
  if (!a) return;
  const c = { ...(settings.home.custom[id] ?? {}) };
  const n = name.trim().slice(0, 8);
  if (n && n !== a.name) c.name = n;
  else delete c.name;
  if (Object.keys(c).length) settings.home.custom[id] = c;
  else delete settings.home.custom[id];
}

export function allApps(): { id: string; name: string; defaultName: string; glyph: string }[] {
  return APPS.map(a => ({ id: a.id, name: appName(a), defaultName: a.name, glyph: a.glyph }));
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

export { homeView } from './home.ts';

// ---------- 消息 App ----------

type Tab = 'chats' | 'contacts' | 'discover' | 'me';

/** 分组列表里的一行：左侧线条图标、文字、右侧附加内容和箭头 */
function cellRow(glyph: Glyph, text: string, onclick: () => void, extra?: Node | null): HTMLElement {
  return h('button', { class: 'sp-cell sp-cell-row', onclick }, h('span', { class: 'sp-cell-ic' }, icon(glyph, 18)), h('span', { class: 'sp-cell-text' }, text), extra ?? null, h('span', { class: 'sp-chev' }, icon('chevron', 15)));
}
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
                      c.group ? groupAvatar(c.group.members.map(m => s.people[m]?.name ?? '?')) : pav(s, c.key, 46),
                      h(
                        'div',
                        { class: 'sp-row-main' },
                        h('div', { class: 'sp-row-top' }, h('span', { class: 'sp-row-name' }, c.title), c.pinned ? h('span', { class: 'sp-pin' }, '置顶') : null, c.stranger ? h('span', { class: 'sp-tag-soft', title: 'TA 不在你的通讯录里' }, '陌生人') : null, c.pending ? h('span', { class: 'sp-tag-warn', title: '正文里你好像回了这个人，点进去确认要不要记进手机' }, `${c.pending} 条待确认`) : null, c.last?.sms ? h('span', { class: 'sp-tag-soft' }, '短信') : null, c.group && !c.group.userIn ? h('span', { class: 'sp-tag-warn' }, '已退出') : null),
                        h(
                          'div',
                          { class: 'sp-row-sub' },
                          c.atMe && !app.typing.has(c.key) ? h('em', { class: 'sp-atme' }, '[有人@我] ') : null,
                          app.typing.has(c.key) ? '正在输入…' : c.last ? `${c.muted && c.unread > 1 ? `[${c.unread}条] ` : ''}${c.last.mine ? '我：' : c.group && c.last.actor !== 'user' && c.last.kind !== 'system' ? `${displayName(s, c.last.actor)}：` : ''}${c.last.text}` : '',
                        ),
                      ),
                      c.muted ? h('span', { class: 'sp-row-mute', title: '消息免打扰', 'aria-label': '消息免打扰' }, icon('belloff', 13)) : null,
                      c.unread ? (c.muted && !c.atMe ? h('span', { class: 'sp-unread sp-unread-dot', 'aria-label': `${c.unread} 条未读` }) : h('span', { class: 'sp-unread' }, String(c.muted ? 1 : c.unread))) : null,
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
            (() => {
              const row: HTMLElement = h(
              'button',
              {
                class: `sp-row${selected === p.id ? ' sp-selected' : ''}`,
                onclick: () => open(personView(p.id)),
              },
              pav(s, p.id, 44),
              h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-top' }, h('span', { class: 'sp-row-name' }, displayName(s, p.id)), extra ?? null), h('div', { class: 'sp-row-sub' }, sub)),
                          );
              onLongPress(row, () =>
                popMenu(phone, pane, row, [
                  { label: '资料', glyph: 'person', run: () => open(personView(p.id)) },
                  ...(s.contacts[p.id] ? [{ label: '删联系人', glyph: 'minus' as const, run: () => void removePerson(phone, p.id, 'contact') }] : []),
                  { label: '彻底删除', glyph: 'trash', danger: true, run: () => void removePerson(phone, p.id, 'all') },
                ]),
              );
              return row;
            })(),
          );
        const sortByName = (a: Person, b: Person) => displayName(s, a.id).localeCompare(displayName(s, b.id), 'zh');
        const contacts = Object.values(s.people).filter(p => s.contacts[p.id]).sort(sortByName);
        const others = Object.values(s.people).filter(p => !s.contacts[p.id]).sort(sortByName);
        const incoming = friendRequests(s, app.chat()).filter(r => r.status === 'pending' && r.to === 'user').length + convList(s, app.chat()).filter(c => c.stranger && c.unread).length;
        body.replaceChildren(
          ...nn(
            h(
              'div',
              { class: 'sp-cells sp-grouped' },
              cellRow('userplus', '新的朋友', () => open(friendRequestsView), incoming ? h('span', { class: 'sp-unread' }, String(incoming)) : null),
              cellRow('import', '从角色卡和世界书导入', () => open(importView)),
              cellRow('sparkle', '生成新人物', () => open(generateView)),
            ),
            contacts.length
              ? h('ul', { class: 'sp-list' }, contacts.map(p => contactRow(p, p.signature || p.summary, s.contacts[p.id]?.blocked ? h('span', { class: 'sp-tag-warn' }, '已拉黑') : null)))
              : h('div', { class: 'sp-empty' }, '通讯录是空的。可以从角色卡和世界书导入人物，或生成新人物。'),
            others.length
              ? h(
                  'div',
                  null,
                  h('div', { class: 'sp-section-title sp-pad' }, '其他人物（还不是联系人）'),
                  h('ul', { class: 'sp-list' }, others.map(p => contactRow(p, p.status ? `${p.status === 'dead' ? '已故' : '失踪'} · ${p.summary}` : p.source === 'story' ? `剧情中出现 · ${p.summary}` : p.summary))),
                )
              : null,
          ),
        );
      } else if (tab === 'discover') {
        const fresh = newMomentsCount(s, app.chat()) + pendingMoments(s, app.chat()).length;
        body.replaceChildren(
          h('div', { class: 'sp-cells sp-grouped' }, cellRow('moments', '朋友圈', () => pane.push(momentsView), fresh ? h('span', { class: 'sp-dot' }) : null)),
          h('div', { class: 'sp-cells sp-grouped' }, cellRow('shake', '摇一摇', () => open(shakeView))),
        );
      } else {
        const w = walletState(s, app.chat());
        const me = s.me ?? {};
        body.replaceChildren(
          h(
            'button',
            { class: 'sp-me sp-me-row', onclick: () => open(meView) },
            pav(s, 'user', 64),
            h('div', { class: 'sp-me-text' }, h('div', { class: 'sp-me-name' }, me.nickname || host.names().user), h('div', { class: 'sp-row-sub' }, me.signature || '设置头像、签名和朋友圈封面')),
            h('span', { class: 'sp-chev' }, icon('chevron', 16)),
          ),
          h('div', { class: 'sp-cells sp-grouped' }, cellRow('wallet', '服务 · 钱包', () => void phone.openApp('wallet', walletView), h('span', { class: 'sp-cell-val' }, w.initialized ? formatMoney(w.balance, w.currency) : '未设置'))),
          h('div', { class: 'sp-cells sp-grouped' }, cellRow('palette', '消息设置', () => open(chatSettingsView), h('span', { class: 'sp-cell-val' }, '背景 · 气泡 · 表情'))),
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

// ---------- 添加联系人 / 导入 / 生成 / 摇一摇 ----------

/** 选择“加为联系人 / 只记为认识的人”的分段控件 */
function addModeSeg(init: 'contact' | 'known', onChange: (v: 'contact' | 'known') => void): HTMLElement {
  let mode = init;
  const seg = h('div', { class: 'sp-seg', role: 'radiogroup' });
  const render = () =>
    seg.replaceChildren(
      ...(
        [
          ['contact', '加为联系人'],
          ['known', '只存资料'],
        ] as const
      ).map(([v, label]) => h('button', { class: `sp-seg-btn${mode === v ? ' sp-on' : ''}`, role: 'radio', 'aria-checked': String(mode === v), onclick: () => ((mode = v), onChange(v), render()) }, label)),
    );
  render();
  return seg;
}

/** 可勾选的人物草稿列表（导入和生成共用）；editable 时可以直接改名字和设定 */
function draftList(drafts: PersonDraft[], picks: Set<number>, editable: boolean, only?: number[]): HTMLElement {
  return h(
    'ul',
    { class: 'sp-list sp-rounded sp-drafts' },
    (only ?? drafts.map((_, i) => i)).map(i => {
      const d = drafts[i]!;
      const check = h('input', { type: 'checkbox', class: 'sp-check', checked: picks.has(i), 'aria-label': `选择 ${d.name}` }) as HTMLInputElement;
      check.addEventListener('change', () => (check.checked ? picks.add(i) : picks.delete(i)));
      const main = editable
        ? h(
            'div',
            { class: 'sp-row-main sp-draft-edit' },
            h('input', { class: 'sp-field sp-field-sm', value: d.name, 'aria-label': '名字', oninput: (e: Event) => (d.name = (e.target as HTMLInputElement).value) }),
            h('textarea', { class: 'sp-field sp-field-sm', rows: 2, value: d.summary, 'aria-label': '人物设定', oninput: (e: Event) => (d.summary = (e.target as HTMLTextAreaElement).value) }),
            h('input', { class: 'sp-field sp-field-sm', value: d.speechStyle, placeholder: '说话习惯', 'aria-label': '说话习惯', oninput: (e: Event) => (d.speechStyle = (e.target as HTMLInputElement).value) }),
          )
        : h(
            'div',
            { class: 'sp-row-main' },
            h('div', { class: 'sp-row-name' }, d.name),
            h('div', { class: 'sp-row-sub sp-wrap' }, d.summary || '（资料里没有更多介绍）'),
            d.relation ? h('div', { class: 'sp-draft-rel' }, `与你：${d.relation}`) : null,
            d.note ? h('div', { class: 'sp-draft-note' }, d.note) : null,
            d.avatarUrl
              ? h('label', { class: 'sp-check-row sp-draft-avatar', onclick: (e: Event) => e.stopPropagation() }, h('input', { type: 'checkbox', class: 'sp-check', checked: d.useAvatar !== false, onchange: (e: Event) => (d.useAvatar = (e.target as HTMLInputElement).checked) }), '用世界书里写的头像（导入时下载到这个浏览器）')
              : null,
          );
      return h('li', null, h('label', { class: 'sp-row sp-row-top-align' }, check, avatar(d.name || '?', 40), main));
    }),
  );
}

function importControls(phone: Phone, getDrafts: () => PersonDraft[], picks: Set<number>, source: 'worldbook' | 'generated', done: () => void): HTMLElement[] {
  let mode: 'contact' | 'known' = 'contact';
  const btn = h('button', { class: 'sp-btn-primary' }, '添加所选') as HTMLButtonElement;
  btn.addEventListener('click', async () => {
    const list = getDrafts().filter((_, i) => picks.has(i)).filter(d => d.name.trim());
    if (!list.length) return phone.toast('先勾选要添加的人');
    btn.disabled = true;
    const r = await phone.app.importPeople(list, source, mode === 'contact');
    let failed: string[] = [];
    if (r.ok && list.some(d => d.avatarUrl && d.useAvatar !== false)) {
      btn.textContent = '下载头像…';
      failed = await phone.app.importAvatars(list, (blob, name) => saveImage(new File([blob], `${name}.${(blob.type.split('/')[1] ?? 'jpg').replace('jpeg', 'jpg')}`, { type: blob.type }), 'avatar', name));
      btn.textContent = '添加所选';
    }
    btn.disabled = false;
    phone.toast(r.ok ? `已添加 ${list.length} 人${failed.length ? `；${failed.join('、')} 的头像下载不了（图床不让读），可以在资料里手动换` : ''}` : r.reason, failed.length ? 4000 : 2200);
    if (r.ok) done();
  });
  return [h('div', { class: 'sp-section-title' }, '添加方式'), addModeSeg(mode, v => (mode = v)), btn];
}

export function importView(phone: Phone): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-form' });
  const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '导入人物'), h('div', { class: 'sp-nav-right' })), body);
  let drafts: PersonDraft[] = [];
  const picks = new Set<number>();
  const run = async () => {
    body.replaceChildren(h('div', { class: 'sp-loading' }, h('span', { class: 'sp-spinner' }), '正在阅读角色卡和世界书…'));
    const r = await app.extractCharacters();
    if (typeof r === 'string') {
      body.replaceChildren(h('div', { class: 'sp-empty' }, r), h('button', { class: 'sp-btn-primary', onclick: () => void run() }, '重试'));
      return;
    }
    drafts = r.list;
    picks.clear();
    const idx = drafts.map((_, i) => i);
    const known = idx.filter(i => !drafts[i]!.status && drafts[i]!.knows !== 'no' && drafts[i]!.knows !== 'unclear');
    const strangers = idx.filter(i => !drafts[i]!.status && (drafts[i]!.knows === 'no' || drafts[i]!.knows === 'unclear'));
    const gone = idx.filter(i => !!drafts[i]!.status);
    for (const i of known) picks.add(i);
    const goneBox = h('div', { class: 'sp-hidden' }, gone.length ? draftList(drafts, picks, false, gone) : null);
    body.replaceChildren(
      ...nn(
        h('p', { class: 'sp-hint' }, `从角色卡${r.books ? `和 ${r.books} 本世界书` : ''}里找到 ${drafts.length} 位人物。已经在通讯录里的不会重复列出。`),
        !drafts.length ? h('div', { class: 'sp-empty' }, '没有找到新的具体人物。可以手动创建，或用“生成新人物”。') : null,
        known.length ? h('div', { class: 'sp-section-title' }, `你认识的人（${known.length}）`) : null,
        known.length ? draftList(drafts, picks, false, known) : null,
        strangers.length ? h('div', { class: 'sp-section-title' }, `可能还不认识你（${strangers.length}）`) : null,
        strangers.length ? h('p', { class: 'sp-hint' }, '只存资料，不进通讯录。想认识可以之后加好友。') : null,
        strangers.length ? draftList(drafts, picks, false, strangers) : null,
        gone.length
          ? h(
              'button',
              {
                class: 'sp-btn-plain sp-block',
                onclick: (e: Event) => {
                  goneBox.classList.toggle('sp-hidden');
                  (e.currentTarget as HTMLElement).textContent = goneBox.classList.contains('sp-hidden') ? `显示已故 / 失踪的人物（${gone.length}）` : '隐藏已故 / 失踪的人物';
                },
              },
              `显示已故 / 失踪的人物（${gone.length}）`,
            )
          : null,
        gone.length ? goneBox : null,
        gone.length ? h('p', { class: 'sp-hint' }, '只存资料。') : null,
        ...(drafts.length ? importControls(phone, () => drafts, picks, 'worldbook', back) : []),
        h('button', { class: 'sp-btn-plain sp-block', onclick: () => void run() }, '重新读取'),
      ),
    );
  };
  body.replaceChildren(
    h('p', { class: 'sp-hint' }, '从角色卡和世界书里找人，找到后你勾选再添加。'),
    h('button', { class: 'sp-btn-primary', onclick: () => void run() }, '开始读取'),
  );
  return { el };
}

function generateView(phone: Phone): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
  const hint = h('textarea', { class: 'sp-field', rows: 3, placeholder: '想要什么样的人？例如：同社团的学妹，活泼，有点粘人；或者：楼下便利店的夜班店员' }) as HTMLTextAreaElement;
  let count = 1;
  const seg = h('div', { class: 'sp-seg' });
  const renderSeg = () => seg.replaceChildren(...[1, 3, 5].map(n => h('button', { class: `sp-seg-btn${count === n ? ' sp-on' : ''}`, onclick: () => ((count = n), renderSeg()) }, `${n} 人`)));
  renderSeg();
  const results = h('div');
  let drafts: PersonDraft[] = [];
  const picks = new Set<number>();
  const gen = h('button', { class: 'sp-btn-primary' }, '生成') as HTMLButtonElement;
  gen.addEventListener('click', async () => {
    gen.disabled = true;
    gen.textContent = '生成中…';
    const r = await app.generatePeople(hint.value, count);
    gen.disabled = false;
    gen.textContent = '重新生成';
    if (typeof r === 'string') return phone.toast(r);
    drafts = r;
    picks.clear();
    drafts.forEach((_, i) => picks.add(i));
    results.replaceChildren(h('div', { class: 'sp-section-title' }, '生成结果（可以直接修改）'), draftList(drafts, picks, true), ...importControls(phone, () => drafts, picks, 'generated', back));
  });
  const el = h(
    'div',
    { class: 'sp-app-screen' },
    h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '生成新人物'), h('div', { class: 'sp-nav-right' })),
    h(
      'div',
      { class: 'sp-app-body sp-form' },
      h('div', { class: 'sp-section-title' }, '描述'),
      hint,
      h('div', { class: 'sp-section-title' }, '数量'),
      seg,
      gen,
      
      results,
    ),
  );
  return { el };
}

function shakeView(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const result = h('div', { class: 'sp-shake-result' });
  const phoneIc = h('div', { class: 'sp-shake-ic' }, icon('shake', 64));
  const btn = h('button', { class: 'sp-btn-primary sp-shake-btn' }, '摇一摇') as HTMLButtonElement;
  let found: PersonDraft | null = null;
  const shake = async () => {
    btn.disabled = true;
    result.replaceChildren(h('div', { class: 'sp-loading' }, h('span', { class: 'sp-spinner' }), '正在搜寻同一时刻摇晃手机的人…'));
    phoneIc.classList.remove('sp-shaking');
    void phoneIc.offsetWidth;
    phoneIc.classList.add('sp-shaking');
    const r = await app.shake();
    btn.disabled = false;
    btn.textContent = '再摇一次';
    if (typeof r === 'string') return result.replaceChildren(h('div', { class: 'sp-empty' }, r));
    found = r;
    result.replaceChildren(
      h(
        'div',
        { class: 'sp-shake-card' },
        avatar(r.name, 52),
        h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-top' }, h('span', { class: 'sp-row-name' }, r.name), r.distance ? h('span', { class: 'sp-shake-dist' }, r.distance) : null), h('div', { class: 'sp-row-sub sp-wrap' }, r.signature || r.summary)),
      ),
      h('p', { class: 'sp-hint' }, r.summary),
      h(
        'button',
        {
          class: 'sp-btn-primary',
          onclick: async () => {
            if (!found) return;
            const v = await sheet(phone, `向 ${found.name} 打招呼`, [{ label: '打招呼的话', placeholder: '你好，刚刚也在摇手机吗？' }], '发送');
            if (!v) return;
            const c = await app.createPerson({ name: found.name, summary: found.summary, speechStyle: found.speechStyle, signature: found.signature, source: 'generated', addContact: false });
            if (!c.ok) return phone.toast(c.reason);
            const q = await app.sendFriendRequest(c.eventId, v[0] || '你好');
            phone.toast(q.ok ? '已打招呼，等对方通过' : q.reason);
            found = null;
            result.replaceChildren();
          },
        },
        '打招呼',
      ),
    );
  };
  btn.addEventListener('click', () => void shake());
  const el = h(
    'div',
    { class: 'sp-app-screen sp-shake' },
    h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '摇一摇'), h('div', { class: 'sp-nav-right' })),
    h('div', { class: 'sp-app-body sp-form sp-shake-body' }, phoneIc, btn, result, h('p', { class: 'sp-hint sp-center' }, '会按当前场景找一个附近的陌生人，调用一次模型。打招呼后对方会按人设决定是否通过。')),
  );
  return { el };
}

/** 4.7：加表白墙这类公共账号（按世界观给建议的名字，可以改） */
function wallAddView(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-form' });
  const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '表白墙和二手墙'), h('div', { class: 'sp-nav-right' })), body);
  const row = (kind: WallKind, name0: string, note: string) => {
    const name = h('input', { class: 'sp-field', value: name0, maxlength: 40, 'aria-label': `${WALL_LABEL[kind]}的名字` }) as HTMLInputElement;
    const have = () => Object.values(app.state?.people ?? {}).some(p => p.wall && p.name === name.value.trim());
    const btn = h('button', { class: 'sp-mini-btn sp-solid' }, have() ? '已加' : '加上') as HTMLButtonElement;
    btn.disabled = have();
    btn.addEventListener('click', async () => {
      const n = name.value.trim();
      if (!n) return phone.toast('写个名字');
      if (have()) return phone.toast('已经加过了');
      const place = n.replace(/\s*(表白墙|二手墙|失物招领|Confessions|Buy & Sell|Lost & Found)$/i, '').trim();
      const r = await app.addWall({ kind, name: n, summary: wallSummary(kind, place) });
      phone.toast(r.ok ? `已加「${n}」，私聊它就是投稿` : r.reason);
      if (r.ok) ((btn.textContent = '已加'), (btn.disabled = true));
    });
    return h('div', { class: 'sp-cells sp-grouped' }, h('div', { class: 'sp-section-title' }, WALL_LABEL[kind]), h('div', { class: 'sp-row sp-wall-add' }, name, btn), h('p', { class: 'sp-hint' }, note));
  };
  void refreshAppSuggestions().then(() => {
    const ideas = wallPlan();
    const fallback: WallIdea[] = (['confess', 'market', 'lost'] as const).map(k => ({ kind: k, name: `同城${WALL_LABEL[k]}`, summary: wallSummary(k, '同城'), note: '' }));
    body.replaceChildren(
      h('p', { class: 'sp-hint' }, '真的手机里，表白墙、二手墙是通讯录里的一个账号：私聊它就是投稿（表白墙可以选匿名或署名），每天中午 12 点、晚上 9 点统一发朋友圈，认识的人会在下面起哄、猜是谁。投稿是谁写的，只有你自己知道。'),
      ...(ideas.length ? ideas : appWorld() === 'ancient' ? [] : fallback).map(x => row(x.kind, x.name, x.note)),
      ...(appWorld() === 'ancient' ? [h('p', { class: 'sp-empty' }, '古代 / 架空的世界里没有这种账号。')] : []),
    );
  });
  body.append(h('div', { class: 'sp-loading' }, h('span', { class: 'sp-spinner' }), '正在看这个世界里有什么墙…'));
  return { el };
}

function addContactView(phone: Phone): View {
  const pane = phone.creating;
  const back = phone.backFn(pane);
  const app = phone.app;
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

  const aiBtn = h('button', { class: 'sp-mini-btn', title: '根据已填的名字或一句设定，让 AI 补全人物资料（会调用一次模型）' }, 'AI 补全') as HTMLButtonElement;
  aiBtn.addEventListener('click', async () => {
    const seed = [name.value.trim(), summary.value.trim()].filter(Boolean).join('，');
    if (!seed) return phone.toast('先写个名字或一句设定');
    aiBtn.disabled = true;
    aiBtn.textContent = '补全中…';
    const r = await app.completePerson(seed);
    aiBtn.disabled = false;
    aiBtn.textContent = 'AI 补全';
    if (typeof r === 'string') return phone.toast(r);
    if (!name.value.trim()) name.value = r.name;
    summary.value = r.summary || summary.value;
    if (!style.value.trim()) style.value = r.speechStyle;
    phone.toast('已补全，可以再修改');
  });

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
    h('header', { class: 'sp-nav' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '创建人物'), h('div', { class: 'sp-nav-right' })),
    h(
      'div',
      { class: 'sp-app-body sp-form' },
      h('div', { class: 'sp-cells sp-grouped sp-flush' }, cellRow('import', '从角色卡和世界书导入', () => pane.push(importView)), cellRow('sparkle', '生成新人物', () => pane.push(generateView)), cellRow('heart', '加表白墙、二手墙、失物招领', () => pane.push(wallAddView))),
      h('div', { class: 'sp-section-title sp-row-between' }, h('span', null, '手动创建'), aiBtn),
      name,
      summary,
      style,
      remark,
      h('div', { class: 'sp-section-title' }, '添加方式'),
      modeSeg,
      greeting,
      h('p', { class: 'sp-hint' }, '可以只写名字或一句设定，点“AI 补全”后再改。'),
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
    // 不在通讯录里、却在正文里给你发过消息的人（没存的号码、刚认识的人）
    const strangers = convList(s, app.chat()).filter(c => c.stranger && c.person);
    body.replaceChildren(...nn(
      strangers.length
        ? h(
            'div',
            null,
            h('div', { class: 'sp-section-title sp-pad' }, '发来消息的陌生人'),
            h(
              'ul',
              { class: 'sp-list sp-rounded' },
              strangers.map(c =>
                h(
                  'li',
                  null,
                  h(
                    'div',
                    { class: 'sp-row' },
                    h('button', { class: 'sp-avbtn', 'aria-label': '查看资料', onclick: () => phone.creating.push(personView(c.key)) }, pav(s, c.key, 44)),
                    h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-name' }, c.title), h('div', { class: 'sp-row-sub' }, `${c.last?.sms ? '短信：' : ''}${c.last?.text ?? ''}`)),
                    h(
                      'span',
                      { class: 'sp-req-actions' },
                      h('button', { class: 'sp-mini-btn', onclick: () => phone.creating.push(chatView(c.key)) }, '查看'),
                      h('button', { class: 'sp-mini-btn sp-solid', onclick: async () => { const r = await app.addContact(c.key); phone.toast(r.ok ? '已存进通讯录' : r.reason); render(); } }, '存为联系人'),
                    ),
                  ),
                ),
              ),
            ),
          )
        : null,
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
                  h('button', { class: 'sp-avbtn', 'aria-label': '查看资料', onclick: () => phone.creating.push(personView(other)) }, pav(s, other, 44)),
                  h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-name' }, p?.name ?? '未知'), h('div', { class: 'sp-row-sub' }, r.greeting || (r.from === 'user' ? '你发出的申请' : '请求添加你为好友'))),
                  status,
                ),
              );
            }),
          )
        : strangers.length
          ? null
          : h('div', { class: 'sp-empty' }, '暂时没有好友申请'),
    ));
  };
  render();
  return { el, update: render };
}

// ---------- 资料卡 ----------

/** 头像按钮：点开选择上传 / 更换 / 移除 */
function avatarEditor(phone: Phone, current: () => HTMLElement, currentId: () => string | null | undefined, set: (id: string | null) => Promise<unknown>): HTMLElement {
  const box = h('button', { class: 'sp-prof-av', 'aria-label': '更换头像', title: '从素材库选头像，或上传新的' });
  const render = () => box.replaceChildren(current(), h('span', { class: 'sp-prof-cam' }, icon('camera', 14)));
  box.addEventListener('click', async () => {
    const id = await chooseImage(phone, 'avatar', '选择头像', currentId());
    if (id === null) return;
    await set(id || null);
    render();
  });
  render();
  return box;
}

/** {{user}} 记下的“不像 TA”：以后生成时都会带上；可以补充和删除 */
/** 手机上的样子：话多话少、回复速度、打字习惯、线上线下差别、作息；推测的项标出来 */
function onlineBlock(phone: Phone, personId: string, rerender: () => void): HTMLElement {
  const app = phone.app;
  const p = app.state?.people[personId];
  const o: OnlineStyle = p?.online ?? {};
  const guessed = new Set(o.guessed ?? []);
  const tag = (k: keyof OnlineStyle) => (guessed.has(k) ? h('span', { class: 'sp-guess', title: '资料里没写，是按性格推测的，确认一下' }, '推测') : null);
  const save = (patch: Partial<OnlineStyle>) => void app.setOnline(personId, patch).then(() => rerender());
  const sel = <T extends string>(k: 'talk' | 'speed' | 'initiative' | 'posts' | 'social', labels: Record<T, string>) => {
    const el = h('select', { class: 'sp-set-select', onchange: (e: Event) => save({ [k]: (e.target as HTMLSelectElement).value || undefined } as Partial<OnlineStyle>) }, h('option', { value: '' }, '没设置'), ...(Object.keys(labels) as T[]).map(v => h('option', { value: v, selected: o[k] === v }, labels[v]))) as HTMLSelectElement;
    return el;
  };
  const text = (k: 'typing' | 'diff' | 'sleep' | 'busy' | 'city' | 'postStyle' | 'avatar', ph: string) => {
    const el = h('input', { class: 'sp-field sp-online-in', placeholder: ph, value: o[k] ?? '' }) as HTMLInputElement;
    el.addEventListener('change', () => {
      if (k === 'sleep' && el.value.trim() && !/^\d{1,2}:\d{2}\s*[-~～到至]\s*\d{1,2}:\d{2}$/.test(el.value.trim())) return phone.toast('睡觉时间写成 23:30-07:30 这样');
      save({ [k]: el.value.trim().replace(/\s+/g, '') ? el.value.trim() : undefined } as Partial<OnlineStyle>);
    });
    return el;
  };
  const row = (k: keyof OnlineStyle, label: string, control: HTMLElement) => h('div', { class: 'sp-row sp-row-compact sp-online-row' }, h('div', { class: 'sp-row-main' }, label, tag(k)), control);
  return h(
    'div',
    null,
    h('div', { class: 'sp-section-title sp-pad' }, '手机上的样子'),
    h(
      'div',
      { class: 'sp-list sp-rounded sp-online' },
      row('talk', '话多话少', sel('talk', TALK_LABEL)),
      row('speed', '回复速度', sel('speed', SPEED_LABEL)),
      row('typing', '打字习惯', text('typing', '例如：不加标点，爱发语音')),
      row('diff', '线上和线下', text('diff', '例如：现实里冷淡，网上很能聊')),
      row('sleep', '睡觉时间', text('sleep', '例如 23:30-07:30')),
      row('busy', '平时什么时候忙', text('busy', '例如：工作日白天上班')),
      row('city', '在哪个城市', text('city', '和你不在一个城市时填，例如：上海')),
      row('initiative', '会不会主动找你', sel('initiative', INITIATIVE_LABEL)),
      row('posts', '发动态', sel('posts', POSTS_LABEL)),
      row('postStyle', '动态里发什么', text('postStyle', '例如：书页配一个句号；健身照')),
      row('social', '在别人动态下', sel('social', SOCIAL_LABEL)),
      row('calls', '爱打电话', h('input', { type: 'checkbox', class: 'sp-check', checked: !!o.calls, onchange: (e: Event) => save({ calls: (e.target as HTMLInputElement).checked || undefined }) })),
      row('avatar', '头像', text('avatar', '例如：结霜的蕨叶，没有自拍')),
      h(
        'div',
        { class: 'sp-row sp-row-compact sp-online-row' },
        h('div', { class: 'sp-row-main' }, '约会软件'),
        h('select', { class: 'sp-set-select', onchange: (e: Event) => save({ dating: ((e.target as HTMLSelectElement).value || undefined) as OnlineStyle['dating'] }) }, h('option', { value: '' }, '按人设和剧情判断'), h('option', { value: 'yes', selected: o.dating === 'yes' }, '会用（心动里可能遇到）'), h('option', { value: 'no', selected: o.dating === 'no' }, '不会出现')),
      ),
    ),
    h(
      'div',
      { class: 'sp-api-row sp-pad' },
      guessed.size ? h('button', { class: 'sp-mini-btn', onclick: () => void app.setOnline(personId, {}, [...guessed]).then(() => (phone.toast('确认了'), rerender())) }, `推测的 ${guessed.size} 项都没问题`) : null,
      h('button', { class: 'sp-mini-btn', onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = '读取中…'; const err = await app.rereadOnline(personId); b.disabled = false; b.textContent = '从资料重新读取'; phone.toast(err ?? '读好了，推测的项标出来了'); rerender(); } }, '从资料重新读取'),
    ),
    h('p', { class: 'sp-hint sp-pad' }, guessed.size ? '标着“推测”的是资料里没写、按性格猜的，看一眼不对就改。' : '会影响 TA 一次发几条、每条多长、多久回、什么时候在睡觉。'),
  );
}

/** TA 记得的事：程序攒够新记录自动整理，也可以手动更新、手动改 */
function memoBlock(phone: Phone, personId: string, rerender: () => void): HTMLElement {
  const app = phone.app;
  const s = app.state;
  const m = s ? memoFor(s, app.chat(), personId) : undefined;
  const lost = !!s?.memos?.[personId] && !m;
  const backlog = s ? memoBacklog(s, app.chat(), personId) : 0;
  const running = app.memoRunning.has(personId);
  const area = h('textarea', { class: 'sp-field sp-memo-text', rows: 5, placeholder: '还没有。聊得多了会自动整理，也可以点“现在整理”。' }) as HTMLTextAreaElement;
  area.value = m?.text ?? '';
  const saveBtn = h('button', { class: 'sp-mini-btn sp-hidden', onclick: async () => { await app.setMemo(personId, area.value); phone.toast('改好了'); rerender(); } }, '保存修改');
  area.addEventListener('input', () => saveBtn.classList.toggle('sp-hidden', area.value === (m?.text ?? '')));
  return h(
    'div',
    null,
    h('div', { class: 'sp-section-title sp-pad' }, 'TA 记得的事'),
    h('div', { class: 'sp-list sp-rounded sp-memo' }, area),
    h(
      'div',
      { class: 'sp-api-row sp-pad' },
      saveBtn,
      h('button', { class: 'sp-mini-btn', disabled: running || !backlog, onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = '整理中…'; const err = await app.updateMemo(personId); phone.toast(err ?? '整理好了'); rerender(); } }, running ? '整理中…' : backlog ? `现在整理（${backlog} 条新记录）` : '没有新记录'),
    ),
    h('p', { class: 'sp-hint sp-pad' }, `只记 TA 本来知道的：和你的私聊、通话、转账、信件，TA 在的群，朋友圈。每攒够 ${MEMO_EVERY} 条自动整理一次（设置 → 正文联动 里可以关）。${m?.edited ? '你改过，下次整理会在你改的基础上合并。' : ''}${m?.rolledBack ? '剧情回退过：最新一版里有已经不算数的事，先退回到之前的版本，马上会重新整理。' : ''}${lost ? '剧情回退过：之前整理的都不算数了，会从头重新整理。' : ''}`),
  );
}

function dontsBlock(phone: Phone, personId: string, rerender: () => void): HTMLElement {
  const app = phone.app;
  const p = app.state?.people[personId];
  const list = p?.donts ?? [];
  return h(
    'div',
    null,
    h('div', { class: 'sp-section-title sp-pad' }, `注意事项（${list.length}）`),
    h(
      'ul',
      { class: 'sp-list sp-rounded' },
      ...list.map(t => h('li', null, h('div', { class: 'sp-row sp-row-compact' }, h('div', { class: 'sp-row-main sp-wrap' }, t), h('button', { class: 'sp-mini-btn', onclick: async () => (await app.removeDont(personId, t), rerender()) }, '删除')))),
      h('li', null, h('button', { class: 'sp-row sp-row-compact sp-set-add', onclick: async () => { const v = await sheet(phone, '加一条注意事项', [{ label: '例如：TA 不会撒娇 / TA 说话不带语气词 / TA 不知道我在学画画', multiline: true }], '记下'); if (!v) return; const r = await app.addDont(personId, v[0] ?? ''); if (!r.ok) phone.toast(r.reason); rerender(); } }, h('span', { class: 'sp-row-main' }, '＋ 加一条'))),
    ),
    h('p', { class: 'sp-hint sp-pad' }, '聊天里长按 TA 的消息选“不像 TA”也会记到这里。'),
  );
}

/** 人设变化记录：随剧情的自动变化和手动修改，可以单独撤销 */
function historyBlock(phone: Phone, personId: string, rerender: () => void): HTMLElement | null {
  const app = phone.app;
  const s = app.state;
  if (!s) return null;
  const list = personaHistory(s as Archive, app.chat(), personId);
  if (!list.length) return null;
  const diff = (a: string, b: string) => (a === b ? null : h('div', { class: 'sp-hist-diff' }, h('del', null, a || '（空）'), h('span', null, '→'), h('ins', null, b || '（空）')));
  return h(
    'div',
    null,
    h('div', { class: 'sp-section-title sp-pad' }, `人设变化记录（${list.length}）`),
    h(
      'ul',
      { class: 'sp-list sp-rounded sp-hist' },
      list.map(c =>
        h(
          'li',
          null,
          h(
            'div',
            { class: 'sp-hist-item' },
            h('div', { class: 'sp-hist-head' }, h('span', { class: 'sp-prof-tag' }, c.origin === 'user' ? '手动修改' : '随剧情变化'), h('span', { class: 'sp-hist-basis' }, c.basis), h('button', { class: 'sp-mini-btn', onclick: async () => { if (!(await ask('撤销这次人设变化？会恢复到变化之前的人设。'))) return; const r = await app.revoke(c.eventId, true); phone.toast(r.ok ? '已撤销' : (r.reason ?? '撤销失败')); rerender(); } }, '撤销')),
            diff(c.before.summary, c.after.summary),
            diff(c.before.speechStyle, c.after.speechStyle),
          ),
        ),
      ),
    ),
    h('p', { class: 'sp-hint sp-pad' }, '随剧情的变化跟着楼层走：重新生成或回退到变化之前，人设会自动恢复。'),
  );
}

const SOURCE_LABEL: Record<Person['source'], string> = { manual: '手动创建', worldbook: '世界书', character: '角色卡', story: '剧情中出现', generated: '模型生成' };

/** 删除人物：只删联系人，或连资料一起删 */
async function removePerson(phone: Phone, personId: string, mode: 'contact' | 'all', after?: () => void): Promise<void> {
  const s = phone.app.state;
  const name = s ? displayName(s, personId) : '这个人';
  const msg =
    mode === 'contact'
      ? `从通讯录删除「${name}」？\n会话也会从列表里移除，资料保留在“其他人物”里，之后可以重新添加。`
      : `彻底删除「${name}」？\n资料、联系人和会话都会移除，之后的手机更新里也不会再出现这个人（已经写进正文的剧情不受影响）。\n适合删除读取错误的人物。`;
  if (!(await ask(msg))) return;
  const r = await phone.app.deletePerson(personId, mode);
  phone.toast(r.ok ? '已删除' : r.reason);
  if (r.ok) after?.();
}

export function personView(personId: string) {
  return (phone: Phone): View => {
    const pane = phone.creating;
    const back = phone.backFn(pane);
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-profile' });
    const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav sp-nav-plain' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }), h('div', { class: 'sp-nav-right' })), body);
    const render = () => {
      const s = app.state;
      const p = s?.people[personId];
      if (!s || !p) return body.replaceChildren(h('div', { class: 'sp-empty' }, '人物不存在'));
      const c = s.contacts[personId];
      const nameIn = h('input', { class: 'sp-inline-field', value: p.name, maxlength: 40, 'aria-label': '名字' }) as HTMLInputElement;
      const remark = h('input', { class: 'sp-inline-field', value: c?.remark ?? '', placeholder: '未设置', maxlength: 40, 'aria-label': '备注名' }) as HTMLInputElement;
      const sign = h('input', { class: 'sp-inline-field', value: p.signature ?? '', placeholder: '未设置', maxlength: 60, 'aria-label': '个性签名' }) as HTMLInputElement;
      const bday = h('input', { class: 'sp-inline-field', value: p.birthday ?? '', placeholder: '月-日，例如 03-21', maxlength: 5, 'aria-label': '生日' }) as HTMLInputElement;
      const summary = h('textarea', { class: 'sp-field', rows: 3, value: p.summary, placeholder: '身份、性格、和你的关系（只写确定的）' }) as HTMLTextAreaElement;
      const style = h('textarea', { class: 'sp-field', rows: 2, value: p.speechStyle ?? '', placeholder: '说话习惯（可选）' }) as HTMLTextAreaElement;
      const save = async () => {
        if (bday.value.trim() && !/^\d{2}-\d{2}$/.test(bday.value.trim())) return phone.toast('生日格式：月-日，例如 03-21');
        const r = await app.updatePerson(personId, { name: nameIn.value, remark: remark.value, signature: sign.value, summary: summary.value, speechStyle: style.value, birthday: bday.value });
        phone.toast(r.ok ? '已保存' : r.reason);
        render();
      };
      const inline = (label: string, input: HTMLElement) => h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, label), input);
      const pending = c ? undefined : friendRequests(s, app.chat()).find(r => r.status === 'pending' && (r.to === personId || r.from === personId));
      body.replaceChildren(
        ...nn(
          h(
            'div',
            { class: 'sp-prof-head' },
            avatarEditor(
              phone,
              () => pav(app.state ?? s, personId, 72),
              () => app.state?.people[personId]?.avatar,
              id => app.updatePerson(personId, { avatar: id }),
            ),
            h(
              'div',
              { class: 'sp-prof-text' },
              h('div', { class: 'sp-prof-name' }, displayName(s, personId)),
              c?.remark ? h('div', { class: 'sp-prof-sub' }, `名字：${p.name}`) : null,
              h('div', { class: 'sp-prof-sub' }, p.signature || '这个人很懒，什么都没写'),
              h('span', { class: 'sp-prof-tag' }, SOURCE_LABEL[p.source] ?? ''),
            ),
          ),
          c
            ? h(
                'div',
                { class: 'sp-prof-actions' },
                h('button', { class: 'sp-prof-act', onclick: () => phone.openDetail(pane, chatView(personId)) }, icon('chat', 20), '发消息'),
                h('button', { class: 'sp-prof-act', onclick: async () => phone.toast((await app.pat({ dm: personId }, personId)).ok ? `你拍了拍「${displayName(s, personId)}」` : '对方不是可聊天的联系人') }, icon('hand', 20), '拍一拍'),
                h('button', { class: 'sp-prof-act', onclick: () => pane.push(transferView(personId)) }, icon('wallet', 20), '转账'),
              )
            : null,
          h('div', { class: 'sp-section-title sp-pad' }, '资料'),
          h('div', { class: 'sp-cells sp-grouped' }, inline('名字', nameIn), c ? inline('备注', remark) : null, inline('签名', sign), inline('生日', bday)),
          h('div', { class: 'sp-section-title sp-pad' }, '人设（会提供给模型）'),
          h('div', { class: 'sp-pad' }, summary, style),
          h('div', { class: 'sp-pad' }, h('button', { class: 'sp-btn-primary', onclick: () => void save() }, '保存资料')),
          coupleBlock(phone, personId, render),
          theirPhoneBlock(phone, personId),
          tierBlock(phone, personId, render),
          onlineBlock(phone, personId, render),
          memoBlock(phone, personId, render),
          (() => {
            const st = app.state;
            const songs = st ? likedSongs(st, app.chat(), personId) : [];
            return songs.length ? h('div', null, h('div', { class: 'sp-section-title sp-pad' }, `TA 收藏的歌（${songs.length}）`), h('ul', { class: 'sp-list sp-rounded' }, songs.map(x => h('li', null, h('div', { class: 'sp-row sp-row-compact' }, icon('music', 16), h('div', { class: 'sp-row-main' }, x.title))))), h('p', { class: 'sp-hint sp-pad' }, '你分享给 TA、TA 喜欢的歌。')) : null;
          })(),
          dontsBlock(phone, personId, render),
          historyBlock(phone, personId, render),
          h(
            'div',
            { class: 'sp-cells sp-grouped sp-mt' },
            c ? h('button', { class: 'sp-cell sp-cell-row sp-danger', onclick: () => void removePerson(phone, personId, 'contact', back) }, h('span', { class: 'sp-cell-text' }, '删除联系人（保留资料）')) : null,
            h('button', { class: 'sp-cell sp-cell-row sp-danger', onclick: () => void removePerson(phone, personId, 'all', back) }, h('span', { class: 'sp-cell-text' }, '删除这个人物（连资料一起）')),
          ),
          c
            ? h(
                'div',
                { class: 'sp-cells sp-grouped sp-mt' },
                h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '置顶聊天'), switchEl(c.pinned, v => void app.updatePerson(personId, { pinned: v }))),
                h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '消息免打扰'), switchEl(c.muted, v => void app.updatePerson(personId, { muted: v }))),
                h('button', { class: 'sp-cell sp-cell-row sp-danger', onclick: async () => (await app.setBlocked(personId, !c.blocked), render()) }, h('span', { class: 'sp-cell-text' }, c.blocked ? '解除拉黑' : '拉黑（只在本 App）')),
              )
            : p.status
              ? h(
                  'div',
                  { class: 'sp-cells sp-grouped sp-mt' },
                  h('div', { class: 'sp-cell sp-cell-row' }, h('span', { class: 'sp-cell-text' }, p.status === 'dead' ? '这个人已经不在了，不会出现在通讯录里' : '这个人现在联系不上（失踪 / 下落不明）')),
                  h('button', { class: 'sp-cell sp-cell-row', onclick: async () => (await app.updatePerson(personId, { status: null }), render()) }, h('span', { class: 'sp-cell-text sp-accent' }, p.status === 'dead' ? '设定有误：其实还在世' : '已经找到 / 恢复联系')),
                )
            : pending
              ? h('p', { class: 'sp-hint sp-center sp-mt' }, pending.from === 'user' ? '好友申请已发送，等待对方验证' : '对方向你发了好友申请，可以在“新的朋友”里处理')
              : h(
                  'div',
                  { class: 'sp-cells sp-grouped sp-mt' },
                  h('button', { class: 'sp-cell sp-cell-row', onclick: async () => (phone.toast((await app.addContact(personId)).ok ? '已添加为联系人' : '添加失败'), render()) }, h('span', { class: 'sp-cell-text sp-accent' }, '直接加为联系人（已经认识）')),
                  h(
                    'button',
                    {
                      class: 'sp-cell sp-cell-row',
                      onclick: async () => {
                        const v = await sheet(phone, '发送好友申请', [{ label: '申请附言（可以留空）', placeholder: '例如：我是今天坐你旁边的' }], '发送');
                        if (!v) return;
                        phone.toast((await app.sendFriendRequest(personId, v[0] ?? '')).ok ? '好友申请已发送' : '发送失败');
                        render();
                      },
                    },
                    h('span', { class: 'sp-cell-text sp-accent' }, '发送好友申请'),
                  ),
                ),
        ),
      );
    };
    render();
    // 资料页的输入框不随后台更新重绘，避免冲掉正在编辑的内容
    return { el, personId };
  };
}

/** 我的资料：头像、昵称、签名、朋友圈封面（存在这个聊天里） */
function meView(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-profile' });
  const el = h('div', { class: 'sp-app-screen' }, h('header', { class: 'sp-nav sp-nav-plain' }, phone.backButton(pane), h('div', { class: 'sp-nav-title' }, '个人资料'), h('div', { class: 'sp-nav-right' })), body);
  const render = () => {
    const s = app.state;
    if (!s) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const me = s.me ?? {};
    const nick = h('input', { class: 'sp-inline-field', value: me.nickname ?? '', placeholder: host.names().user, maxlength: 40, 'aria-label': '昵称' }) as HTMLInputElement;
    const sign = h('input', { class: 'sp-inline-field', value: me.signature ?? '', placeholder: '未设置', maxlength: 60, 'aria-label': '个性签名' }) as HTMLInputElement;
    const bday = h('input', { class: 'sp-inline-field', value: me.birthday ?? '', placeholder: '月-日，例如 03-21', maxlength: 5, 'aria-label': '生日' }) as HTMLInputElement;
    const cover = h('span', { class: 'sp-thumb sp-thumb-wide' });
    void imageUrl(me.cover).then(u => u && (cover.style.backgroundImage = `url("${u}")`));
    body.replaceChildren(
      h(
        'div',
        { class: 'sp-prof-head' },
        avatarEditor(
          phone,
          () => pav(app.state ?? s, 'user', 72),
          () => app.state?.me?.avatar,
          id => app.setMe({ avatar: id ?? undefined }),
        ),
        h('div', { class: 'sp-prof-text' }, h('div', { class: 'sp-prof-name' }, me.nickname || host.names().user), h('div', { class: 'sp-prof-sub' }, me.signature || '还没有签名')),
      ),
      h('div', { class: 'sp-cells sp-grouped' }, h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '昵称'), nick), h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '签名'), sign), h('label', { class: 'sp-cell sp-cell-row sp-inline' }, h('span', { class: 'sp-cell-text' }, '生日'), bday)),
      h(
        'div',
        { class: 'sp-cells sp-grouped' },
        h(
          'button',
          {
            class: 'sp-cell sp-cell-row',
            onclick: async () => {
              const id = await chooseImage(phone, 'cover', '朋友圈封面', me.cover);
              if (id === null) return;
              await app.setMe({ cover: id || undefined });
              render();
            },
          },
          h('span', { class: 'sp-cell-text' }, '朋友圈封面'),
          me.cover ? cover : h('span', { class: 'sp-cell-val' }, '未设置'),
          h('span', { class: 'sp-chev' }, icon('chevron', 15)),
        ),
        me.cover ? h('button', { class: 'sp-cell sp-cell-row sp-danger', onclick: async () => (await app.setMe({ cover: undefined }), render()) }, h('span', { class: 'sp-cell-text' }, '移除封面')) : null,
        h(
          'button',
          {
            class: 'sp-cell sp-cell-row sp-me-range',
            onclick: async () => {
              const v = await choose('允许朋友查看朋友圈的范围', (Object.keys(RANGE_LABEL) as MomentRange[]).map(k => ({ label: RANGE_LABEL[k], value: k })), '按剧情时间算。超出范围的动态人物看不到、也不会再来点赞评论；你自己照样看得到。');
              if (!v) return;
              await app.setMe({ momentRange: v });
              render();
            },
          },
          h('span', { class: 'sp-cell-text' }, '朋友查看范围'),
          h('span', { class: 'sp-cell-val' }, RANGE_LABEL[readRange(me.momentRange)]),
          h('span', { class: 'sp-chev' }, icon('chevron', 15)),
        ),
      ),
      h('div', { class: 'sp-pad' }, h('button', { class: 'sp-btn-primary', onclick: async () => (phone.toast((/^\d{2}-\d{2}$/.test(bday.value.trim()) || !bday.value.trim()) && (await app.setMe({ nickname: nick.value, signature: sign.value, birthday: bday.value.trim() })).ok ? '已保存' : '保存失败'), render()) }, '保存')),
      h('p', { class: 'sp-hint sp-pad' }, '头像和封面图片只保存在这台设备的浏览器里，不会发给模型。昵称为空时使用酒馆里的用户名。'),
    );
  };
  render();
  return { el };
}

export const meViewFactory = meView;


// ---------- 锁屏 ----------

export function lockView(phone: Phone, unlock: () => void): HTMLElement {
  const app = phone.app;
  const s = app.state;
  const items = s
    ? convList(s, app.chat())
        .filter(c => c.unread && !(c.muted && !c.atMe))
        .slice(0, 4)
    : [];
  const openConv = (key: string, isGroup: boolean) => {
    unlock();
    openConversation(phone, key, isGroup);
  };
  // 上滑解锁：锁屏跟着手指走，松手时上滑够多就解锁，不够就弹回。
  // 指针被锁屏“抓住”，手指滑出手机范围再松开也算数。
  let startY: number | null = null;
  let pid = -1;
  const layer = () => el.closest<HTMLElement>('.sp-lock');
  const dy = (e: PointerEvent) => (e.clientY - (startY ?? e.clientY)) / phone.scale();
  const el = h(
    'div',
    {
      class: 'sp-lock-inner',
      onpointerdown: (e: PointerEvent) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
        startY = e.clientY;
        pid = e.pointerId;
        el.setPointerCapture(e.pointerId);
        layer()?.classList.add('sp-lock-drag');
      },
      onpointermove: (e: PointerEvent) => {
        if (startY === null || e.pointerId !== pid) return;
        const d = Math.min(0, dy(e));
        const l = layer();
        if (l) l.style.transform = `translateY(${d}px)`;
      },
      onpointerup: (e: PointerEvent) => {
        if (startY === null || e.pointerId !== pid) return;
        const d = dy(e);
        startY = null;
        const l = layer();
        l?.classList.remove('sp-lock-drag');
        if (d < -50) {
          if (l) l.style.transform = 'translateY(-100%)';
          unlock();
        } else if (l) l.style.transform = '';
      },
      onpointercancel: () => {
        startY = null;
        const l = layer();
        l?.classList.remove('sp-lock-drag');
        if (l) l.style.transform = '';
      },
    },
    ...lockClock(phone),
    h(
      'div',
      { class: 'sp-lock-notes' },
      app.status.kind === 'busy' ? h('div', { class: 'sp-lock-note sp-lock-busy', role: 'status' }, h('span', { class: 'sp-banner-app' }, '小手机'), h('span', { class: 'sp-banner-text' }, app.status.text)) : null,
      ...pendingNote(phone, unlock),
      ...todayNotes(phone, unlock),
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

/** 锁屏最上面：有待确认的事时一条黄色提醒，点开直达（摆件、锁屏都看得到） */
function pendingNote(phone: Phone, unlock: () => void): HTMLElement[] {
  const s = phone.app.state;
  if (!s) return [];
  const spots = pendingSpots(s, phone.app.chat());
  if (!spots.length) return [];
  const total = spots.reduce((n, x) => n + x.n, 0);
  return [
    h(
      'button',
      { class: 'sp-lock-note sp-lock-pend', onclick: () => (unlock(), openPendingSpot(phone, spots[0]!)) },
      h('span', { class: 'sp-banner-app' }, '待确认'),
      h('b', null, `${total} 条等你确认`),
      h('span', { class: 'sp-banner-text' }, pendingLine(spots)),
    ),
  ];
}

/** 锁屏上的日期、时间、农历、天气 */
function lockClock(phone: Phone): HTMLElement[] {
  const s = phone.app.state;
  const now = s ? storyNow(s as Archive, phone.app.chat()) : { minutes: realMinutes(), source: 'real' as const };
  const p = parts(now.minutes);
  const l = lunarOf(now.minutes);
  const w = s && now.source !== 'real' ? weatherHere(s as Archive, phone.app.chat(), 1, now).days[0]! : null;
  const out: (HTMLElement | null)[] = [
    h('div', { class: 'sp-lock-date' }, now.label || `${p.m}月${p.d}日 ${WEEKDAYS[p.wd]}`, l && !now.label ? h('span', { class: 'sp-lock-lunar' }, `${l.month}${l.day}`) : null),
    h('div', { class: 'sp-lock-time' }, timeStr(p)),
    w ? h('div', { class: 'sp-lock-weather' }, icon(weatherGlyph(String(w.cond)), 16), `${now.city ? `${now.city} ` : ''}${w.cond} ${w.lo}°~${w.hi}°`) : null,
  ];
  return out.filter((x): x is HTMLElement => !!x);
}

/** 锁屏通知：今天的节日、生日和约定 */
function todayNotes(phone: Phone, unlock: () => void): HTMLElement[] {
  const s = phone.app.state;
  if (!s) return [];
  const now = storyNow(s as Archive, phone.app.chat());
  if (now.source === 'real') return [];
  return upcoming(s as Archive, phone.app.chat(), now.minutes, 1, { real: phone.settings.festivals })
    .slice(0, 3)
    .map(u =>
      h(
        'button',
        { class: 'sp-lock-note', onclick: () => (unlock(), phone.openApp('calendar', appRoot('calendar')!)) },
        h('span', { class: 'sp-banner-app' }, '日历'),
        h('b', null, u.item.title),
        h('span', { class: 'sp-banner-text' }, `${u.inDays === 0 ? '今天' : '明天'}${u.item.time ? ` ${u.item.time}` : ''}${u.item.note ? ` · ${u.item.note}` : ''}`),
      ),
    );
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

/** 打开一处待确认（会话 / 朋友圈 / 钱包）：收起时点黄色标记、横幅、锁屏都走这里 */
export function openPendingSpot(phone: Phone, spot: PendingSpot): void {
  if (spot.kind === 'conv' && spot.key) return openConversation(phone, spot.key, !!spot.group);
  if (spot.kind === 'moments') return openMoments(phone);
  const root = appRoot('wallet');
  if (root) phone.openApp('wallet', root);
}

/** 从收起的状态直接去待确认：先打开手机、解锁，再打开那一处 */
export function openFirstPending(phone: Phone): void {
  const spot = phone.collapsed.pending[0];
  phone.show();
  if (phone.locked) phone.unlock();
  if (spot) openPendingSpot(phone, spot);
}

// ---------- 自定义 App：名字、图标、颜色、隐藏 ----------

const PICK_GLYPHS: Glyph[] = ['chat', 'square', 'bag', 'gear', 'wallet', 'calendar', 'weather', 'book', 'photo', 'star', 'note', 'search', 'heart', 'heart2', 'moments', 'person', 'me', 'mail', 'bell', 'home', 'globe', 'gift', 'cart', 'box', 'camera', 'clock', 'cake', 'sparkle', 'sun', 'cloud', 'rain', 'snow', 'fire', 'smile', 'location', 'link', 'palette', 'grid', 'hash', 'mic'];

export function appEditView(id: string) {
  return (phone: Phone): View => {
    const a = APPS.find(x => x.id === id)!;
    const home = phone.settings.home;
    const cur = (): AppCustom => (home.custom[id] ??= {});
    const save = () => {
      const c = home.custom[id];
      if (c) for (const k of Object.keys(c) as (keyof AppCustom)[]) if (!c[k]) delete c[k];
      if (c && !Object.keys(c).length) delete home.custom[id];
      saveSettings();
      phone.app.emit();
      draw();
    };
    const body = h('div', { class: 'sp-app-body sp-form sp-appedit' });
    const el = h('div', { class: 'sp-app-screen' }, nav(phone, '编辑 App'), body);
    const colorInput = (label: string, key: 'c1' | 'c2' | 'fg', fallback: string) => {
      const inp = h('input', { type: 'color', value: cur()[key] || fallback }) as HTMLInputElement;
      inp.addEventListener('change', () => ((cur()[key] = inp.value), save()));
      return h('label', { class: 'sp-appedit-color' }, inp, h('span', null, label));
    };
    const draw = () => {
      const c = home.custom[id] ?? {};
      const name = h('input', { class: 'sp-field', value: c.name ?? '', placeholder: a.name, maxlength: 8 }) as HTMLInputElement;
      name.addEventListener('change', () => ((cur().name = name.value.trim()), save()));
      body.replaceChildren(
        ...nn(h('div', { class: 'sp-appedit-prev' }, appIconEl(a, 34), h('span', null, c.name || a.name)),
        h('label', { class: 'sp-label' }, '名字（最多 8 个字）', name),
        h('div', { class: 'sp-label' }, '图标'),
        h(
          'div',
          { class: 'sp-appedit-glyphs' },
          PICK_GLYPHS.map(g => h('button', { class: `sp-appedit-glyph${(c.glyph || a.glyph) === g ? ' sp-on' : ''}`, 'aria-label': g, onclick: () => ((cur().glyph = g === a.glyph ? '' : g), save()) }, icon(g, 20))),
        ),
        h(
          'div',
          { class: 'sp-api-row' },
          h(
            'button',
            {
              class: 'sp-btn-small',
              onclick: async () => {
                const img = await chooseImage(phone, 'icon', 'App 图标', c.image ?? null);
                if (img === null) return;
                cur().image = img;
                save();
              },
            },
            c.image ? '换一张图片' : '用图片做图标',
          ),
          c.image ? h('button', { class: 'sp-btn-small', onclick: () => ((cur().image = ''), save()) }, '不用图片') : null,
        ),
        h('div', { class: 'sp-label' }, '颜色（设置后不再跟随主题）'),
        h('div', { class: 'sp-appedit-colors' }, colorInput('底色', 'c1', a.colors[0]), colorInput('渐变', 'c2', a.colors[1]), colorInput('图标', 'fg', '#ffffff')),
        c.c1 || c.c2 || c.fg ? h('button', { class: 'sp-btn-small', onclick: () => ((cur().c1 = ''), (cur().c2 = ''), (cur().fg = ''), save()) }, '颜色跟随主题') : null,
        h('button', { class: 'sp-btn-plain', onclick: () => (delete home.custom[id], save()) }, '恢复默认名字、图标和颜色'),
        h(
          'button',
          {
            class: 'sp-cell sp-danger',
            onclick: async () => {
              if (!(await ask(`在主屏幕上隐藏「${c.name || a.name}」？可以在 设置 → App 与锁屏 里重新显示。`))) return;
              home.hidden = [...new Set([...home.hidden, id])];
              save();
              phone.backFn(phone.activePane)();
            },
          },
          '在主屏幕隐藏',
        )),
      );
    };
    draw();
    return { el };
  };
}
