import { ask } from './confirm.ts';
import { deleteChooser, type DeleteSpec } from './delete-menu.ts';
import { createSelector, type Selector } from './multi-select.ts';
import { menuAt } from './menu.ts';
import { PLATFORM_LABEL, type SquarePlatform } from '../core/square-prompt.ts';
import { appTitle } from './apps.ts';
/** 广场 App：类似 Twitter / X 的公开平台 */
import { chatTimeLabel, timeline } from '../core/clock.ts';
import { followerCount, hiddenFor, LANGS, likeCount, repostCount, sqHandle, sqName, type SqAccount, type SqPost, type SquareState } from '../core/square.ts';
import { chainText, liveThread, lotteryResultText, quoteChain } from '../core/square-live.ts';
import type { Archive } from '../core/types.ts';
import { chooseImage } from './library.ts';
import { avatar, h, icon, onLongPress } from './dom.ts';
import type { Phone, View, ViewFactory } from './phone.ts';
import { nav, nn, pav, sheet } from './social-views.ts';
import { openShare, popMenu } from './chat-view.ts';
import { split } from './split.ts';
import { WIDE } from './phone.ts';
import { switchEl } from './dom.ts';
import { saveSettings } from '../host/st.ts';

type Tab = 'home' | 'trends' | 'notices' | 'dms' | 'me';
const TABS: { id: Tab; name: string; glyph: Parameters<typeof icon>[0] }[] = [
  { id: 'home', name: '首页', glyph: 'home' },
  { id: 'trends', name: '热搜', glyph: 'fire' },
  { id: 'notices', name: '通知', glyph: 'bell' },
  { id: 'dms', name: '私信', glyph: 'mail' },
  { id: 'me', name: '我', glyph: 'me' },
];

/** 1.2万 / 3.4k 这类缩写 */
export function compact(n: number): string {
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (n >= 10_000) return `${(n / 10_000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(n);
}

function agoLabel(min: number): string {
  if (min < 1) return '刚刚';
  if (min < 60) return `${min}分钟`;
  if (min < 1440) return `${Math.floor(min / 60)}小时`;
  return `${Math.floor(min / 1440)}天`;
}

interface Ctx {
  phone: Phone;
  s: Archive;
  st: SquareState;
  /** 帖子的剧情时间标签 */
  when: (p: SqPost) => string;
}

function ctxOf(phone: Phone): Ctx | null {
  const s = phone.app.state;
  if (!s) return null;
  const st = phone.app.square();
  const tl = timeline(s, phone.app.chat());
  const when = (p: SqPost) => {
    const t = tl.at.get(p.id);
    if (tl.now.source === 'real' || t === undefined) return agoLabel(p.ago);
    const at = t - p.ago;
    const d = tl.now.minutes - at;
    return d < 60 * 24 ? agoLabel(Math.max(0, d)) : chatTimeLabel(at, tl.now.minutes);
  };
  return { phone, s, st, when };
}

/** 账号头像：认识的人用人物头像，玩家用广场头像 */
function aav(c: Ctx, id: string, size = 40): HTMLElement {
  if (id === 'user') return avatar(c.s.sqMe?.name || '我', size, c.s.sqMe?.avatar ?? c.s.me?.avatar);
  const acc = c.st.accounts.get(id);
  if (acc?.person && acc.open) return pav(c.s, acc.person, size);
  return avatar(acc?.name ?? '?', size);
}

/** 打开页面：展开时在右栏打开（右栏有自己的返回），否则压栈 */
const push = (c: Ctx, f: ViewFactory): void => c.phone.openDetail(c.phone.activePane, f);

/** 玩家的屏蔽 / 静音操作 */
async function setList(c: Ctx, key: 'muted' | 'blocked', id: string, on: boolean): Promise<void> {
  const cur = c.s.sqMe?.[key] ?? [];
  const r = await c.phone.app.setSqMe({ [key]: on ? [...cur, id] : cur.filter(x => x !== id) });
  if (!r.ok) return c.phone.toast(r.reason);
  if (key === 'blocked' && on && c.st.following.has(id)) await c.phone.app.sqFollow(id, false);
  c.phone.toast(on ? (key === 'muted' ? '已静音，不再显示 TA 的帖子' : '已屏蔽，TA 不能再和你互动') : key === 'muted' ? '已取消静音' : '已取消屏蔽');
}

function accountMenu(c: Ctx, anchor: HTMLElement, id: string, extra: { label: string; glyph: Parameters<typeof icon>[0]; danger?: boolean; run: () => void }[] = []): void {
  const muted = c.s.sqMe?.muted?.includes(id);
  const blocked = c.s.sqMe?.blocked?.includes(id);
  const h_ = `@${sqHandle(c.s, c.st, id)}`;
  popMenu(c.phone, c.phone.activePane, anchor, [
    ...extra,
    ...(id === 'user'
      ? []
      : [
          { label: `${muted ? '取消静音' : '静音'} ${h_}`, glyph: 'minus' as const, run: () => void setList(c, 'muted', id, !muted) },
          { label: `${blocked ? '取消屏蔽' : '屏蔽'} ${h_}`, glyph: 'close' as const, danger: !blocked, run: async () => (blocked || (await ask(`屏蔽 ${h_}？TA 将不能再和你互动，也不会出现在你的时间线里。`))) && void setList(c, 'blocked', id, !blocked) },
        ]),
  ]);
}

function openAccount(c: Ctx, id: string): void {
  if (id === 'user') return push(c, sqMeView);
  push(c, accountView(id));
}

/** 正文：#话题# 可以点，@ 加粗 */
function richText(c: Ctx, text: string): HTMLElement {
  const el = h('div', { class: 'sp-sq-text' });
  const re = /(#[^\s#＃,，。.!！?？]{1,24}#?)|(@[A-Za-z0-9_一-龥]{1,24})/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) el.append(text.slice(last, m.index));
    if (m[1]) {
      const tag = m[1].replace(/^#|#$/g, '');
      el.append(h('button', { class: 'sp-sq-tag', onclick: (e: Event) => (e.stopPropagation(), push(c, topicView(tag))) }, m[1]));
    } else el.append(h('b', { class: 'sp-sq-at' }, m[2]!));
    last = m.index! + m[0].length;
  }
  if (last < text.length) el.append(text.slice(last));
  return el;
}

function quoteEmbed(c: Ctx, p: SqPost | undefined): HTMLElement {
  if (!p) return h('div', { class: 'sp-sq-quote sp-sq-gone' }, '这条帖子已不可见');
  if (p.deleted) return h('div', { class: 'sp-sq-quote sp-sq-gone' }, '原帖已被作者删除');
  // 引用的引用：微博式“//@A：……//@B：……”
  const chain = quoteChain(c.st.posts, p.id, 3);
  return h(
    'button',
    { class: 'sp-sq-quote', onclick: (e: Event) => (e.stopPropagation(), push(c, postView(p.id))) },
    h('div', { class: 'sp-sq-head' }, aav(c, p.author, 18), h('b', null, sqName(c.s, c.st, p.author)), h('span', { class: 'sp-sq-handle' }, `@${sqHandle(c.s, c.st, p.author)} · ${c.when(p)}`)),
    h('div', { class: 'sp-sq-text' }, p.text, chain.length ? h('span', { class: 'sp-sq-chain' }, chainText(chain.map(x => ({ name: sqName(c.s, c.st, x.author), text: x.deleted ? '（已删除）' : x.text })))) : null),
    p.trans ? h('div', { class: 'sp-sq-trans' }, p.trans) : null,
    p.image ? h('div', { class: 'sp-sq-img sp-sq-img-sm' }, icon('photo', 16), h('span', null, p.image)) : null,
  );
}

/** 抽奖帖、文字直播帖下面的那一条 */
function badgeEl(c: Ctx, p: SqPost): HTMLElement | null {
  if (p.lottery) {
    const l = p.lottery;
    const text = l.drawn ? lotteryResultText(l.drawn.map(id => sqName(c.s, c.st, id)), l.prize) : `抽奖 · 转发抽 ${l.count} 个 · 送${l.prize}${p.reposts.has('user') ? ' · 你已参与' : ' · 转发就能参与'}`;
    return h('div', { class: `sp-sq-badge sp-sq-lottery${l.drawn?.includes('user') ? ' sp-on' : ''}` }, icon('gift', 14), h('span', null, text));
  }
  if (p.live) {
    const n = liveThread(c.st.posts, p.id).length;
    return h('div', { class: 'sp-sq-badge sp-sq-live' }, h('i', { class: 'sp-sq-livedot' }), h('span', null, n ? `文字直播 · 已更新 ${n} 条` : '文字直播'));
  }
  return null;
}

async function compose(c: Ctx, opts: { replyTo?: SqPost; quote?: SqPost } = {}): Promise<void> {
  if (!c.s.sqMe?.name) {
    c.phone.toast('先设置你的广场账号');
    return void push(c, sqSetupView);
  }
  const title = opts.replyTo ? `回复 @${sqHandle(c.s, c.st, opts.replyTo.author)}` : opts.quote ? '引用转发' : '发帖';
  const ref = opts.replyTo ?? opts.quote;
  const v = await sheet(
    c.phone,
    title,
    [
      { label: ref ? `「${ref.text.slice(0, 40)}${ref.text.length > 40 ? '…' : ''}」` : '有什么新鲜事？', multiline: true, placeholder: opts.replyTo ? '发布你的回复' : '可以用 #话题# 和 @网名' },
      { label: '配图（可选，用文字描述）', placeholder: '拍了什么' },
    ],
    opts.replyTo ? '回复' : '发布',
  );
  if (!v) return;
  const r = await c.phone.app.sqPost({ text: v[0] ?? '', image: v[1] ?? '', ...(opts.replyTo ? { replyTo: opts.replyTo.id } : {}), ...(opts.quote ? { quote: opts.quote.id } : {}) });
  if (!r.ok) c.phone.toast(r.reason);
}

/** 你自己的帖子怎么删（三种删法） */
function myPostSpec(c: Ctx, p: SqPost): DeleteSpec {
  return { eventId: p.id, what: p.replyTo ? '这条回复' : '这条帖子', story: { label: '删帖', run: () => c.phone.app.storyDelete(p.id) } };
}

/** 我的主页：多选删除自己的帖子（帖子 / 回复两页分开选） */
interface MineState {
  replies: boolean;
  sel: Selector;
}
function mineSelector(phone: Phone, root: HTMLElement, rerender: () => void, hide: () => HTMLElement[] = () => []): MineState {
  const state = { replies: false } as MineState;
  const mine = (): SqPost[] => {
    const c = ctxOf(phone);
    if (!c) return [];
    return [...c.st.posts.values()].filter(p => p.author === 'user' && !!p.replyTo === state.replies).sort((x, y) => y.seq - x.seq);
  };
  state.sel = createSelector({
    phone,
    root,
    order: () => mine().map(p => p.id),
    specOf: id => {
      const c = ctxOf(phone);
      const p = mine().find(x => x.id === id);
      return c && p ? myPostSpec(c, p) : null;
    },
    onChange: rerender,
    hide,
  });
  return state;
}

/** 一条帖子 */
function postEl(c: Ctx, p: SqPost, opts: { by?: string; big?: boolean; noReplyTag?: boolean; sel?: Selector } = {}): HTMLElement {
  if (p.deleted) return h('article', { class: 'sp-sq-post sp-sq-deleted' }, h('div', { class: 'sp-sq-gone' }, '这条帖子已被作者删除'));
  const app = c.phone.app;
  const acc = c.st.accounts.get(p.author);
  const liked = p.likes.has('user');
  const reposted = p.reposts.has('user');
  const parent = p.replyTo ? c.st.posts.get(p.replyTo) : undefined;
  let showTrans = c.phone.settings.square.autoTranslate;
  const transBox = h('div', { class: `sp-sq-trans${showTrans ? '' : ' sp-hidden'}` }, p.trans ?? '');
  const transBtn = p.trans
    ? h(
        'button',
        {
          class: 'sp-sq-transbtn',
          onclick: (e: Event) => {
            e.stopPropagation();
            showTrans = !showTrans;
            transBox.classList.toggle('sp-hidden', !showTrans);
            transBtn!.textContent = showTrans ? '收起翻译' : `翻译自${LANGS[p.lang] ?? p.lang}`;
          },
        },
        showTrans ? '收起翻译' : `翻译自${LANGS[p.lang] ?? p.lang}`,
      )
    : null;
  const act = (glyph: Parameters<typeof icon>[0], n: number, on: boolean, label: string, run: (btn: HTMLElement) => void, cls = '') => {
    const btn: HTMLButtonElement = h('button', { class: `sp-sq-act ${cls}${on ? ' sp-on' : ''}`, 'aria-label': label, onclick: (e: Event) => (e.stopPropagation(), run(btn)) }, icon(glyph, 17), h('span', null, n ? compact(n) : ''));
    return btn;
  };
  const share = () =>
    openShare(c.phone, {
      source: 'square',
      title: `${sqName(c.s, c.st, p.author)}的帖子`,
      desc: [p.text, p.trans ? `（翻译：${p.trans}）` : '', p.image ? `[图片：${p.image}]` : ''].filter(Boolean).join('\n'),
      author: `${sqName(c.s, c.st, p.author)} @${sqHandle(c.s, c.st, p.author)}`,
      ref: p.id,
    });
  const el = h(
    'article',
    { class: `sp-sq-post${opts.big ? ' sp-sq-big' : ''}`, onclick: () => !opts.big && push(c, postView(p.id)) },
    opts.by ? h('div', { class: 'sp-sq-by' }, icon('repost', 13), `${opts.by === 'user' ? '你' : sqName(c.s, c.st, opts.by)} 转发了`) : null,
    h(
      'div',
      { class: 'sp-sq-row' },
      h('button', { class: 'sp-sq-av', 'aria-label': `${sqName(c.s, c.st, p.author)}的主页`, onclick: (e: Event) => (e.stopPropagation(), openAccount(c, p.author)) }, aav(c, p.author, opts.big ? 46 : 40)),
      h(
        'div',
        { class: 'sp-sq-main' },
        h(
          'div',
          { class: 'sp-sq-head' },
          h('b', { class: 'sp-sq-name' }, sqName(c.s, c.st, p.author)),
          acc?.verified ? h('span', { class: 'sp-sq-verified', title: '认证账号' }, icon('verified', 14)) : null,
          h('span', { class: 'sp-sq-handle' }, `@${sqHandle(c.s, c.st, p.author)}`),
          h('span', { class: 'sp-sq-time' }, `· ${c.when(p)}`),
          p.fromStory ? h('span', { class: 'sp-story-tag', title: '正文里写到的，手机里也记上了；不对的话点“…”→ 删除，选“当没发生过”' }, '正文里') : null,
          h(
            'button',
            {
              class: 'sp-sq-more-btn',
              'aria-label': '更多',
              onclick: (e: Event) => {
                e.stopPropagation();
                const copy = { label: '复制文字', glyph: 'copy' as const, run: () => void navigator.clipboard?.writeText([p.text, p.trans ?? ''].filter(Boolean).join('\n')).then(() => c.phone.toast('已复制'), () => c.phone.toast('复制失败')) };
                const fav = { label: '收藏', glyph: 'star' as const, run: () => void app.addFav({ kind: 'square', title: `${sqName(c.s, c.st, p.author)} @${sqHandle(c.s, c.st, p.author)}`, desc: [p.text, p.trans ? `（翻译：${p.trans}）` : '', p.image ? `[图片：${p.image}]` : ''].filter(Boolean).join('\n'), ref: p.id }).then(r => c.phone.toast(r.ok ? '已收藏' : r.reason)) };
                if (p.author === 'user')
                  accountMenu(c, e.currentTarget as HTMLElement, 'user', [copy, fav, ...(opts.sel ? opts.sel.menuItems(p.id) : []), { label: '删除', glyph: 'trash', danger: true, run: () => void deleteChooser(c.phone, myPostSpec(c, p)) }]);
                // 正文里写到的别人的帖子：删不了别人的帖，但可以只从手机里删，或当没发生过（正文提取错了）
                else accountMenu(c, e.currentTarget as HTMLElement, p.author, p.fromStory ? [copy, fav, { label: '删除', glyph: 'trash', danger: true, run: () => void deleteChooser(c.phone, { eventId: p.id, what: '这条帖子（正文里写到的）' }) }] : [copy, fav]);
              },
            },
            icon('more', 16),
          ),
        ),
        parent && !opts.noReplyTag ? h('div', { class: 'sp-sq-replying' }, '回复 ', h('b', null, `@${sqHandle(c.s, c.st, parent.author)}`)) : null,
        p.text ? richText(c, p.text) : null,
        transBtn,
        transBox,
        p.image ? h('div', { class: 'sp-sq-img' }, icon('photo', 22), h('span', null, p.image)) : null,
        p.quote ? quoteEmbed(c, c.st.posts.get(p.quote)) : null,
        badgeEl(c, p),
        h(
          'div',
          { class: 'sp-sq-acts' },
          act('comment', p.replies.length, false, '评论', () => void compose(c, { replyTo: p })),
          act('repost', repostCount(p) + p.quotes.length, reposted, '转发', btn =>
            popMenu(c.phone, c.phone.activePane, btn, [
              { label: reposted ? '取消转发' : '转发', glyph: 'repost', run: () => void app.sqToggle('repost', p.id).then(r => !r.ok && c.phone.toast(r.reason)) },
              { label: '引用', glyph: 'quote', run: () => void compose(c, { quote: p }) },
            ]),
          'sp-sq-rt'),
          act('heart2', likeCount(p), liked, liked ? '取消喜欢' : '喜欢', () => void app.sqToggle('like', p.id), 'sp-sq-like'),
          act('share', 0, false, '分享', share),
        ),
      ),
    ),
  );
  // 多选删除（任务 3.4，只在“我的主页”）：长按你发的帖子 → 多选 / 从这条往上全选；多选时点一下就是勾选
  if (opts.sel && p.author === 'user') {
    const sel = opts.sel;
    onLongPress(el, () => sel.press(p.id, () => menuAt(c.phone, el, [...sel.menuItems(p.id), { label: '删除', glyph: 'trash', danger: true, run: () => void deleteChooser(c.phone, myPostSpec(c, p)) }])));
    sel.mark(el, p.id);
  }
  return el;
}

function busyRow(text: string): HTMLElement {
  return h('div', { class: 'sp-sq-loading' }, h('span', { class: 'sp-typing-dots' }, h('i'), h('i'), h('i')), text);
}

function awaitRow(c: Ctx, label: string, run: () => void): HTMLElement {
  return h('div', { class: 'sp-sq-await' }, h('span', null, label), h('button', { class: 'sp-btn-small', onclick: run }, '看看反应'));
}

// ---------- 账号设置 ----------

export function sqSetupView(phone: Phone): View {
  const back = phone.backFn(phone.creating);
  const me = phone.app.state?.sqMe;
  let avatarId = me?.avatar ?? '';
  const name = h('input', { class: 'sp-field', placeholder: '网名', value: me?.name ?? '' }) as HTMLInputElement;
  const handle = h('input', { class: 'sp-field', placeholder: '字母、数字、下划线', value: me?.handle ?? '' }) as HTMLInputElement;
  const bio = h('textarea', { class: 'sp-field', rows: 3, placeholder: '可以空着', value: me?.bio ?? '' }) as HTMLTextAreaElement;
  const avBox = h('button', { class: 'sp-sq-setup-av', 'aria-label': '更换头像' });
  const syncAv = () => avBox.replaceChildren(avatar(name.value || '我', 72, avatarId || null), h('span', null, '换头像'));
  avBox.addEventListener('click', async () => {
    const id = await chooseImage(phone, 'avatar', '广场头像', avatarId || null);
    if (id !== null) {
      avatarId = id;
      syncAv();
    }
  });
  name.addEventListener('input', syncAv);
  syncAv();
  const el = h(
    'div',
    { class: 'sp-app-screen' },
    nav(phone, me?.name ? '编辑资料' : '创建广场账号'),
    h(
      'div',
      { class: 'sp-app-body sp-form' },
            avBox,
      h('label', { class: 'sp-label' }, '网名', name),
      h('label', { class: 'sp-label' }, '用户名 @', handle),
      h('label', { class: 'sp-label' }, '简介', bio),
      h(
        'button',
        {
          class: 'sp-btn-primary',
          onclick: async () => {
            const r = await phone.app.setSqMe({ name: name.value, handle: handle.value, bio: bio.value, avatar: avatarId });
            if (!r.ok) return phone.toast(r.reason);
            back();
          },
        },
        '保存',
      ),
    ),
  );
  return { el };
}

// ---------- 主界面 ----------

export function squareApp(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let tab: Tab = 'home';
  let feedMode: 'for' | 'following' = 'for';
  let autoTried = false;
  const body = h('div', { class: 'sp-app-body sp-sq-body' });
  const right = h('div', { class: 'sp-nav-right' });
  const title = h('div', { class: 'sp-nav-title' });
  const tabs = h('nav', { class: 'sp-tabbar sp-sq-tabbar' });
  const fab = h('button', { class: 'sp-sq-fab', 'aria-label': '发帖', title: '发帖' }, icon('plus', 24));
  const master = h(
    'div',
    { class: 'sp-master sp-sq-master' },
    h('header', { class: 'sp-nav sp-nav-plain' }, h('button', { class: 'sp-nav-btn', 'aria-label': '返回主屏幕', onclick: () => pane.pop() }, icon('back')), title, right),
    body,
    fab,
    tabs,
  );
  // 展开时右栏：没打开详情时显示热搜和推荐关注（像网页版的侧栏）
  const side = wide ? split(phone, pane, () => sidePanel(phone, () => (tab = 'trends', render()))) : null;
  const el = h('div', { class: `sp-app-screen sp-sq${wide ? ' sp-two-col' : ''}` }, master, side?.el ?? null);
  const open = (f: ViewFactory) => (side ? side.open(f) : void pane.push(f));
  const mineSt = mineSelector(phone, el, () => render(), () => [fab, tabs]);
  master.append(mineSt.sel.bar);

  const refreshBtn = (label: string, run: () => void) => h('button', { class: 'sp-nav-btn', title: `${label}（调用一次模型）`, 'aria-label': label, onclick: run }, icon('refresh'));

  const render = () => {
    const c = ctxOf(phone);
    const keep = body.scrollTop;
    right.replaceChildren();
    const unseen = c ? visibleNotices(c).filter(n => n.seq > (c.s.sqMe?.seenSeq ?? 0)).length : 0;
    tabs.replaceChildren(
      ...TABS.map(t =>
        h(
          'button',
          { class: `sp-tab${t.id === tab ? ' sp-on' : ''}`, dataset: { tab: t.id }, onclick: () => ((tab = t.id), (body.scrollTop = 0), render()) },
          icon(t.glyph, 22),
          h('span', null, t.name),
          t.id === 'notices' && unseen && tab !== 'notices' ? h('i', { class: 'sp-badge' }, String(Math.min(unseen, 99))) : null,
        ),
      ),
    );
    title.textContent = TABS.find(t => t.id === tab)!.name === '首页' ? appTitle('square') : TABS.find(t => t.id === tab)!.name;
    fab.onclick = () => c && void compose(c);
    fab.classList.toggle('sp-hidden', tab === 'dms' || tab === 'notices' || mineSt.sel.on);
    if (!c) return body.replaceChildren(h('div', { class: 'sp-empty' }, app.loadError ? `存档无法读取：${app.loadError}` : '先在酒馆里打开一个聊天'));
    if (!c.s.sqMe?.name) {
      body.replaceChildren(
        h(
          'div',
          { class: 'sp-sq-welcome' },
          h('div', { class: 'sp-sq-logo' }, icon('square', 40)),
          h('h2', null, '欢迎来到广场'),
          h('p', null, '这里有来自各地的人：路人、营销号、外国网友，还有你认识的人的账号。不用加好友，想看就看，想说就说。'),
          h('button', { class: 'sp-btn-primary', onclick: () => open(sqSetupView) }, '创建我的网名账号'),
        ),
      );
      fab.classList.add('sp-hidden');
      return;
    }
    const st = c.st;
    if (tab === 'home') {
      right.append(refreshBtn('刷新首页', () => void app.sqGenerate('feed')));
      const seg = h(
        'div',
        { class: 'sp-sq-seg' },
        h('button', { class: feedMode === 'for' ? 'sp-on' : '', onclick: () => ((feedMode = 'for'), render()) }, '推荐'),
        h('button', { class: feedMode === 'following' ? 'sp-on' : '', onclick: () => ((feedMode = 'following'), render()) }, '关注'),
      );
      const items = st.feed.filter(f => !hiddenFor(c.s, st.posts.get(f.post)!) && !(f.by && f.by !== 'user' && (c.s.sqMe?.muted?.includes(f.by) || c.s.sqMe?.blocked?.includes(f.by)))).filter(f => feedMode === 'for' || f.post && (st.following.has(st.posts.get(f.post)!.author) || st.posts.get(f.post)!.author === 'user' || (f.by && (st.following.has(f.by) || f.by === 'user'))));
      const busy = app.sqBusy.has(app.sqBusyKey('feed'));
      const waiting = [...app.sqAwaiting].filter(id => st.posts.get(id)?.author === 'user');
      body.replaceChildren(
        ...nn(seg,
        ...waiting.map(id => awaitRow(c, '你的帖子还没人看到', () => void app.sqGenerate('react', { post: id }))),
        ...[...app.sqBusy].filter(k => k.startsWith('sq:react:')).map(() => busyRow('大家正在看你的帖子…')),
        busy ? busyRow('正在加载新内容…') : null,
        ...(items.length
          ? items.slice(0, 80).map(f => postEl(c, st.posts.get(f.post)!, f.by ? { by: f.by } : {}))
          : [h('div', { class: 'sp-empty' }, feedMode === 'following' ? '关注的人还没有发帖。去推荐里逛逛，点头像关注感兴趣的人。' : busy ? '' : '还没有内容，点右上角刷新看看。')])),
      );
      if (!autoTried && !st.posts.size && !busy) {
        autoTried = true;
        void app.sqGenerate('feed');
      }
    } else if (tab === 'trends') {
      right.append(refreshBtn('刷新热搜', () => void app.sqGenerate('trends')));
      const busy = app.sqBusy.has(app.sqBusyKey('trends'));
      body.replaceChildren(
        ...nn(busy ? busyRow('热搜更新中…') : null,
        st.trends.length
          ? h(
              'ol',
              { class: 'sp-sq-trends' },
              st.trends.map((t, i) =>
                h(
                  'li',
                  null,
                  h(
                    'button',
                    { class: 'sp-sq-trend', onclick: () => open(topicView(t.tag)) },
                    h('span', { class: `sp-sq-rank${i < 3 ? ' sp-top' : ''}` }, String(i + 1)),
                    h('div', { class: 'sp-sq-trend-main' }, h('div', { class: 'sp-sq-trend-tag' }, `#${t.tag}#`, t.fromStory ? h('span', { class: 'sp-story-tag', title: '正文里写到的热搜' }, '正文里') : t.story ? h('span', { class: 'sp-sq-hot' }, '剧情') : null), t.desc ? h('div', { class: 'sp-row-sub' }, t.desc) : null),
                    h('span', { class: 'sp-sq-heat' }, compact(t.heat)),
                  ),
                ),
              ),
            )
          : h('div', { class: 'sp-empty' }, busy ? '' : '还没有热搜，点右上角刷新。')),
      );
    } else if (tab === 'notices') {
      app.markSqSeen();
      const label = { like: '喜欢了你的帖子', reply: '回复了你', repost: '转发了你的帖子', quote: '引用了你的帖子', follow: '关注了你', dm: '给你发了私信', draw: '的抽奖你中奖了' } as const;
      const glyph = { like: 'heart2', reply: 'comment', repost: 'repost', quote: 'quote', follow: 'userplus', dm: 'mail', draw: 'gift' } as const;
      body.replaceChildren(
        visibleNotices(c).length
          ? h(
              'ul',
              { class: 'sp-sq-notices' },
              visibleNotices(c).slice(0, 100).map(n => {
                const p = n.post ? st.posts.get(n.post) : undefined;
                return h(
                  'li',
                  null,
                  h(
                    'button',
                    { class: `sp-sq-notice sp-sq-n-${n.kind}`, onclick: () => (n.kind === 'dm' ? open(sqDmView(n.actor)) : n.kind === 'follow' ? openAccount(c, n.actor) : p && open(postView(p.id))) },
                    h('span', { class: 'sp-sq-nicon' }, icon(glyph[n.kind], 18)),
                    h('div', { class: 'sp-sq-nmain' }, aav(c, n.actor, 30), h('div', null, h('b', null, sqName(c.s, st, n.actor)), ` ${label[n.kind]}`), p && n.kind !== 'like' && n.kind !== 'repost' ? h('div', { class: 'sp-row-sub' }, p.text) : p ? h('div', { class: 'sp-row-sub' }, st.posts.get(p.id)?.text ?? '') : null),
                  ),
                );
              }),
            )
          : h('div', { class: 'sp-empty' }, '还没有通知。发帖、回复别人，就会有人注意到你。'),
      );
    } else if (tab === 'dms') {
      const convs = [...st.dms.entries()].sort((x, y) => y[1].at(-1)!.seq - x[1].at(-1)!.seq);
      body.replaceChildren(
        convs.length
          ? h(
              'ul',
              { class: 'sp-list' },
              convs.map(([id, evs]) => {
                const last = evs.at(-1)!;
                return h(
                  'li',
                  null,
                  h(
                    'button',
                    { class: 'sp-row', onclick: () => open(sqDmView(id)) },
                    aav(c, id, 44),
                    h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-title' }, sqName(c.s, st, id), h('span', { class: 'sp-sq-handle' }, ` @${sqHandle(c.s, st, id)}`)), h('div', { class: 'sp-row-sub' }, `${last.actor === 'user' ? '你：' : ''}${String(last.payload.text ?? '')}`)),
                  ),
                );
              }),
            )
          : h('div', { class: 'sp-empty' }, '没有私信。在别人的主页点“私信”就能聊，不用加好友。'),
      );
    } else {
      right.append(h('button', { class: 'sp-nav-btn', 'aria-label': '设置与隐私', title: '设置与隐私', onclick: () => open(sqSettingsView) }, icon('gear')));
      body.replaceChildren(profileEl(c, 'user', mineSt));
    }
    body.scrollTop = keep;
    pane.el.style.setProperty('--sq-fs', `${phone.settings.square.fontSize}px`);
  };
  render();
  return {
    el,
    update: () => {
      render();
      side?.update();
    },
    destroy: () => side?.destroy(),
    get detailFactory() {
      return side?.top()?.factory;
    },
    ...(side ? { showDetail: (f: ViewFactory) => side.open(f) } : {}),
  };
}

/** 个人主页（玩家自己或别人） */
function profileEl(c: Ctx, id: string, mineSt?: MineState): HTMLElement {
  const app = c.phone.app;
  const st = c.st;
  const acc: SqAccount | undefined = st.accounts.get(id);
  const me = id === 'user';
  const posts = [...st.posts.values()].filter(p => p.author === id).sort((x, y) => y.seq - x.seq);
  const reposts = st.feed.filter(f => f.by === id);
  const items = [...posts.filter(p => !p.replyTo).map(p => ({ post: p.id, seq: p.seq } as { post: string; seq: number; by?: string })), ...reposts].sort((x, y) => y.seq - x.seq);
  const replies = posts.filter(p => p.replyTo);
  const following = st.following.has(id);
  const followersN = me ? st.followers.size : followerCount(st, id);
  const followingN = me ? st.following.size : (acc?.baseFollowing ?? 0) + (st.followers.has(id) ? 1 : 0);
  let showReplies = mineSt?.replies ?? false;
  const sel = me ? mineSt?.sel : undefined;
  const list = h('div', { class: 'sp-sq-list' });
  const fill = () =>
    list.replaceChildren(
      ...((showReplies ? replies.map(p => ({ post: p.id, seq: p.seq })) : items) as { post: string; by?: string }[]).map(f => postEl(c, st.posts.get(f.post)!, { ...(f.by && f.by !== st.posts.get(f.post)!.author ? { by: f.by } : {}), ...(sel ? { sel } : {}) })),
    );
  const setReplies = (v: boolean) => {
    showReplies = v;
    if (mineSt) mineSt.replies = v;
    sel?.exit();
  };
  const tabs = h(
    'div',
    { class: 'sp-sq-seg' },
    h('button', { class: showReplies ? '' : 'sp-on', onclick: (e: Event) => (setReplies(false), tabSel(e), fill()) }, '帖子'),
    h('button', { class: showReplies ? 'sp-on' : '', onclick: (e: Event) => (setReplies(true), tabSel(e), fill()) }, '回复'),
  );
  const tabSel = (e: Event) => {
    for (const b of tabs.children) b.classList.toggle('sp-on', b === e.currentTarget);
  };
  fill();
  const busy = app.sqBusy.has(app.sqBusyKey('account', id));
  return h(
    'div',
    { class: 'sp-sq-profile' },
    h('div', { class: 'sp-sq-banner', style: { background: `linear-gradient(135deg, hsl(${[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 360} 55% 70%), hsl(${([...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) + 60) % 360} 50% 55%))` } }),
    h(
      'div',
      { class: 'sp-sq-pf-head' },
      h('div', { class: 'sp-sq-pf-av' }, aav(c, id, 72)),
      me
        ? h('button', { class: 'sp-btn-small', onclick: () => push(c, sqSetupView) }, '编辑资料')
        : h(
            'div',
            { class: 'sp-sq-pf-btns' },
            h('button', { class: 'sp-btn-small', 'aria-label': '更多', onclick: (e: Event) => accountMenu(c, e.currentTarget as HTMLElement, id) }, icon('more', 16)),
            c.s.sqMe?.blocked?.includes(id) ? null : h('button', { class: 'sp-btn-small', 'aria-label': '私信', onclick: () => push(c, sqDmView(id)) }, icon('mail', 16)),
            h('button', { class: `sp-btn-small${following ? '' : ' sp-sq-follow'}`, onclick: () => void app.sqFollow(id, !following).then(r => !r.ok && c.phone.toast(r.reason)) }, following ? '已关注' : '关注'),
          ),
    ),
    h('div', { class: 'sp-sq-pf-name' }, sqName(c.s, st, id), acc?.verified ? h('span', { class: 'sp-sq-verified' }, icon('verified', 16)) : null),
    h('div', { class: 'sp-sq-handle' }, `@${sqHandle(c.s, st, id)}`, !me && st.followers.has(id) ? h('span', { class: 'sp-sq-tagchip' }, '关注了你') : null),
    (me ? c.s.sqMe?.bio : acc?.bio) ? h('div', { class: 'sp-sq-bio' }, (me ? c.s.sqMe?.bio : acc?.bio) ?? '') : null,
    acc
      ? h(
          'div',
          { class: 'sp-sq-pf-meta' },
          acc.region ? h('span', null, icon('location', 13), acc.region) : null,
          h('span', null, icon('globe', 13), LANGS[acc.lang] ?? acc.lang),
          acc.person && acc.open ? h('span', null, icon('person', 13), `${c.s.people[acc.person]?.name ?? ''} 的账号`) : null,
        )
      : null,
    h('div', { class: 'sp-sq-pf-counts' }, h('span', null, h('b', null, compact(followingN)), ' 正在关注'), h('span', null, h('b', null, compact(followersN)), ' 关注者')),
    tabs,
    busy ? busyRow('正在加载 TA 的帖子…') : null,
    list,
    !me && !busy && posts.length < 3 ? h('button', { class: 'sp-btn-plain sp-sq-more', onclick: () => void app.sqGenerate('account', { account: id }) }, '查看更早的帖子') : null,
    me && !items.length ? h('div', { class: 'sp-empty' }, '还没有发过帖子') : null,
  );
}

function sqMeView(phone: Phone): View {
  const body = h('div', { class: 'sp-app-body sp-sq-body' });
  const el = h('div', { class: 'sp-app-screen sp-sq' }, nav(phone, '我的主页'), body);
  const mineSt = mineSelector(phone, el, () => render());
  el.append(mineSt.sel.bar);
  const render = () => {
    const c = ctxOf(phone);
    const keep = body.scrollTop;
    body.replaceChildren(c ? profileEl(c, 'user', mineSt) : h('div'));
    body.scrollTop = keep;
  };
  render();
  return { el, update: render };
}

export function accountView(id: string): ViewFactory {
  return (phone: Phone): View => {
    let tried = false;
    const body = h('div', { class: 'sp-app-body sp-sq-body' });
    const title = h('div', { class: 'sp-nav-title' });
    const el = h('div', { class: 'sp-app-screen sp-sq' }, nav(phone, title), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const keep = body.scrollTop;
      title.textContent = sqName(c.s, c.st, id);
      body.replaceChildren(profileEl(c, id));
      body.scrollTop = keep;
      // 第一次打开、帖子很少：补几条 TA 以前发的
      if (!tried && c.st.accounts.has(id) && [...c.st.posts.values()].filter(p => p.author === id).length < 2) {
        tried = true;
        void phone.app.sqGenerate('account', { account: id }, true);
      }
    };
    render();
    return { el, update: render };
  };
}

export function postView(postId: string): ViewFactory {
  return (phone: Phone): View => {
    const body = h('div', { class: 'sp-app-body sp-sq-body' });
    const el = h('div', { class: 'sp-app-screen sp-sq' }, nav(phone, '帖子'), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const p = c.st.posts.get(postId);
      if (!p) return body.replaceChildren(h('div', { class: 'sp-empty' }, '这条帖子已不可见'));
      const keep = body.scrollTop;
      // 往上找楼主链
      const chain: SqPost[] = [];
      let cur = p.replyTo ? c.st.posts.get(p.replyTo) : undefined;
      while (cur && chain.length < 6) {
        chain.unshift(cur);
        cur = cur.replyTo ? c.st.posts.get(cur.replyTo) : undefined;
      }
      // 文字直播：作者自己接着发的按先后排成一串，放在评论前面
      const live = p.live ? liveThread(c.st.posts, p.id) : [];
      const liveIds = new Set(live.map(x => x.id));
      const replies = p.replies.map(r => c.st.posts.get(r)!).filter(r => r && !hiddenFor(c.s, r) && !liveIds.has(r.id));
      const app = phone.app;
      const waiting = app.sqAwaiting.has(p.id);
      const busy = app.sqBusy.has(app.sqBusyKey('react', p.id));
      body.replaceChildren(
        ...nn(...chain.map(x => h('div', { class: 'sp-sq-thread' }, postEl(c, x, { noReplyTag: true }))),
        postEl(c, p, { big: true }),
        h('div', { class: 'sp-sq-stats' }, h('span', null, h('b', null, compact(repostCount(p))), ' 转发'), h('span', null, h('b', null, String(p.quotes.length)), ' 引用'), h('span', null, h('b', null, compact(likeCount(p))), ' 喜欢')),
        live.length ? h('div', { class: 'sp-sq-section' }, '直播进展') : null,
        ...live.map(x => h('div', { class: 'sp-sq-liveitem' }, h('span', { class: 'sp-sq-livetime' }, c.when(x)), postEl(c, x, { noReplyTag: true }))),
        h('button', { class: 'sp-sq-replybar', onclick: () => void compose(c, { replyTo: p }) }, aav(c, 'user', 28), h('span', null, '发布你的回复')),
        waiting ? awaitRow(c, '还没人回应', () => void app.sqGenerate('react', { post: p.id })) : null,
        busy ? busyRow('有人在输入…') : null,
        ...replies.map(r => {
          const sub = r.replies.map(x => c.st.posts.get(x)!).filter(Boolean).slice(0, 3);
          return h('div', { class: 'sp-sq-reply' }, postEl(c, r, { noReplyTag: true }), ...sub.map(x => h('div', { class: 'sp-sq-subreply' }, postEl(c, x, { noReplyTag: true }))));
        }),
        p.quotes.length ? h('div', { class: 'sp-sq-section' }, '引用') : null,
        ...p.quotes.map(q => c.st.posts.get(q)).filter((x): x is SqPost => !!x).map(q => postEl(c, q))),
      );
      body.scrollTop = keep;
    };
    render();
    return { el, update: render };
  };
}

export function topicView(tag: string): ViewFactory {
  return (phone: Phone): View => {
    let tried = false;
    const body = h('div', { class: 'sp-app-body sp-sq-body' });
    const el = h(
      'div',
      { class: 'sp-app-screen sp-sq' },
      nav(phone, `#${tag}#`, h('button', { class: 'sp-nav-btn', 'aria-label': '加载更多', title: '加载更多（调用一次模型）', onclick: () => void phone.app.sqGenerate('topic', { tag }) }, icon('refresh'))),
      body,
    );
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const keep = body.scrollTop;
      const t = c.st.trends.find(x => x.tag === tag);
      const posts = [...c.st.posts.values()].filter(p => !hiddenFor(c.s, p) && (p.tags.includes(tag) || p.text.includes(`#${tag}`))).sort((x, y) => likeCount(y) + y.seq * 3 - (likeCount(x) + x.seq * 3));
      const busy = phone.app.sqBusy.has(phone.app.sqBusyKey('topic', tag));
      body.replaceChildren(
        ...nn(h('div', { class: 'sp-sq-topic-head' }, h('div', { class: 'sp-sq-topic-tag' }, icon('hash', 20), tag), t ? h('div', { class: 'sp-row-sub' }, [t.desc, t.heat ? `热度 ${compact(t.heat)}` : ''].filter(Boolean).join(' · ')) : null),
        h('button', { class: 'sp-btn-plain sp-sq-join', onclick: () => void compose(c).then(() => 0) }, `参与话题`),
        busy ? busyRow('正在加载话题…') : null,
        ...(posts.length ? posts.map(p => postEl(c, p)) : [h('div', { class: 'sp-empty' }, busy ? '' : '还没有相关帖子')])),
      );
      body.scrollTop = keep;
      if (!tried && posts.length < 3 && !busy) {
        tried = true;
        void phone.app.sqGenerate('topic', { tag }, true);
      }
    };
    render();
    return { el, update: render };
  };
}

export function sqDmView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const list = h('div', { class: 'sp-app-body sp-msgs sp-sq-dm' });
    const input = h('input', { class: 'sp-input', placeholder: '发私信', 'aria-label': '私信内容' }) as HTMLInputElement;
    const title = h('div', { class: 'sp-nav-title' });
    const send = async () => {
      const t = input.value.trim();
      if (!t) return;
      const r = await phone.app.sqDm(id, t);
      if (!r.ok) return phone.toast(r.reason);
      input.value = '';
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        void send();
      }
    });
    const el = h('div', { class: 'sp-app-screen sp-sq' }, nav(phone, title), list, h('div', { class: 'sp-composer' }, input, h('button', { class: 'sp-send', 'aria-label': '发送', onclick: () => void send() }, icon('send', 18))));
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const app = phone.app;
      title.textContent = sqName(c.s, c.st, id);
      const evs = c.st.dms.get(id) ?? [];
      const acc = c.st.accounts.get(id);
      list.replaceChildren(
        ...nn(h('button', { class: 'sp-sq-dm-head', onclick: () => openAccount(c, id) }, aav(c, id, 56), h('b', null, sqName(c.s, c.st, id)), h('span', { class: 'sp-sq-handle' }, `@${sqHandle(c.s, c.st, id)}`), acc?.bio ? h('span', { class: 'sp-row-sub' }, acc.bio) : null),
        ...evs.map(e => {
          const mine = e.actor === 'user';
          const trans = e.payload.trans ? String(e.payload.trans) : '';
          return h('div', { class: `sp-msg${mine ? ' sp-mine' : ''}` }, h('div', { class: 'sp-bubble' }, String(e.payload.text ?? ''), trans ? h('div', { class: 'sp-sq-trans' }, trans) : null));
        }),
        app.sqAwaiting.has(id) ? awaitRow(c, '对方还没回', () => void app.sqGenerate('dm', { account: id })) : null,
        app.sqBusy.has(app.sqBusyKey('dm', id)) ? busyRow('对方正在输入…') : null),
      );
      list.scrollTop = list.scrollHeight;
    };
    render();
    return { el, update: render };
  };
}

// ---------- 通知过滤 ----------

function visibleNotices(c: Ctx) {
  const pref = c.phone.settings.square;
  const me = c.s.sqMe;
  return c.st.notices.filter(
    n =>
      pref.notify[n.kind] !== false &&
      !me?.muted?.includes(n.actor) &&
      !me?.blocked?.includes(n.actor) &&
      (!pref.notifyFollowingOnly || c.st.following.has(n.actor)) &&
      !(n.post && c.st.posts.get(n.post) && hiddenFor(c.s, c.st.posts.get(n.post)!)),
  );
}

// ---------- 展开时的右栏：热搜 + 推荐关注 ----------

function sidePanel(phone: Phone, moreTrends: () => void): HTMLElement {
  const c = ctxOf(phone);
  if (!c || !c.s.sqMe?.name) return h('div', { class: 'sp-empty' }, '展开后，帖子、主页和私信会在这一栏打开');
  const st = c.st;
  const suggest = [...st.accounts.values()]
    .filter(x => !st.following.has(x.id) && !c.s.sqMe?.blocked?.includes(x.id) && !c.s.sqMe?.muted?.includes(x.id))
    .sort((x, y) => Number(!!y.person) - Number(!!x.person) || y.baseFollowers - x.baseFollowers)
    .slice(0, 5);
  const open = (f: ViewFactory) => phone.openDetail(phone.activePane, f);
  return h(
    'div',
    { class: 'sp-app-body sp-sq-side' },
    h(
      'section',
      { class: 'sp-sq-card' },
      h('h3', null, '热搜'),
      st.trends.length
        ? st.trends.slice(0, 6).map((t, i) =>
            h('button', { class: 'sp-sq-side-trend', onclick: () => open(topicView(t.tag)) }, h('span', { class: 'sp-row-sub' }, `${i + 1} · ${t.story ? '剧情相关' : '热门'}`), h('b', null, `#${t.tag}#`), h('span', { class: 'sp-row-sub' }, `${compact(t.heat)} 热度`)),
          )
        : h('p', { class: 'sp-row-sub' }, '还没有热搜'),
      h('button', { class: 'sp-sq-card-more', onclick: moreTrends }, '显示更多'),
    ),
    suggest.length
      ? h(
          'section',
          { class: 'sp-sq-card' },
          h('h3', null, '推荐关注'),
          suggest.map(x =>
            h(
              'div',
              { class: 'sp-sq-side-acc' },
              h('button', { class: 'sp-sq-side-who', onclick: () => open(accountView(x.id)) }, aav(c, x.id, 36), h('span', null, h('b', null, x.name), h('small', null, `@${x.handle}`))),
              h('button', { class: 'sp-btn-small sp-sq-follow', onclick: () => void phone.app.sqFollow(x.id, true) }, '关注'),
            ),
          ),
        )
      : null,
    h('p', { class: 'sp-sq-side-foot' }, '点开的帖子、主页和私信会在这一栏显示。'),
  );
}

// ---------- 设置与隐私 ----------

export function sqSettingsView(phone: Phone): View {
  const app = phone.app;
  const body = h('div', { class: 'sp-app-body sp-form sp-sq-settings' });
  const el = h('div', { class: 'sp-app-screen sp-sq' }, nav(phone, '设置与隐私'), body);
  const pref = phone.settings.square;
  const save = () => (saveSettings(), app.emit());
  const section = (title: string, ...rows: (HTMLElement | null)[]) => h('section', { class: 'sp-set-section' }, h('div', { class: 'sp-section-title' }, title), h('div', { class: 'sp-set-group' }, rows));
  const row = (label: string, control: HTMLElement, note?: string) => h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, label, note ? h('small', null, note) : null), control);
  const select = <T extends string>(opts: [T, string][], get: () => T, set: (v: T) => void) => {
    const sel = h('select', { class: 'sp-set-select' }, opts.map(([v, l]) => h('option', { value: v, selected: get() === v }, l))) as HTMLSelectElement;
    sel.addEventListener('change', () => set(sel.value as T));
    return sel;
  };
  const link = (label: string, val: string, run: () => void) => h('button', { class: 'sp-set-row sp-set-link', onclick: run }, h('span', { class: 'sp-set-label' }, label), h('span', { class: 'sp-cell-val' }, val), icon('chevron', 14));
  const render = () => {
    const me = app.state?.sqMe;
    if (!me) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先创建广场账号'));
    const setMe = (patch: Parameters<typeof app.setSqMe>[0]) => void app.setSqMe(patch).then(r => !r.ok && phone.toast(r.reason));
    const notifyLabels: [keyof typeof pref.notify, string][] = [['like', '喜欢'], ['repost', '转发'], ['reply', '回复'], ['quote', '引用'], ['follow', '新关注者'], ['dm', '私信'], ['draw', '抽奖中奖']];
    body.replaceChildren(
      section('你的账号', link('编辑资料', `${me.name} @${me.handle}`, () => phone.openDetail(phone.activePane, sqSetupView))),
      section(
        '隐私与安全',
        row('保护你的帖子', switchEl(!!me.locked, v => setMe({ locked: v })), '只有关注你的人能看到和互动，别人不能转发'),
        row('认识的人知道这是你', switchEl(!!me.public, v => setMe({ public: v })), '关掉 = 匿名小号，熟人刷到也认不出是你'),
        row('谁可以私信你', select<'all' | 'following' | 'none'>([['all', '所有人'], ['following', '我关注的人'], ['none', '没有人']], () => me.dmFrom ?? 'all', v => setMe({ dmFrom: v }))),
        link('已静音的账号', String(me.muted?.length ?? 0), () => phone.openDetail(phone.activePane, listView('muted'))),
        link('已屏蔽的账号', String(me.blocked?.length ?? 0), () => phone.openDetail(phone.activePane, listView('blocked'))),
        link('静音词', String(me.mutedWords?.length ?? 0), () => phone.openDetail(phone.activePane, wordsView)),
      ),
      section(
        '通知',
        ...notifyLabels.map(([k, l]) => row(l, switchEl(pref.notify[k] !== false, v => ((pref.notify[k] = v), save())))),
        row('只看我关注的人', switchEl(pref.notifyFollowingOnly, v => ((pref.notifyFollowingOnly = v), save())), '陌生人的互动不提醒'),
      ),
      section(
        '内容偏好',
        row('自动显示翻译', switchEl(pref.autoTranslate, v => ((pref.autoTranslate = v), save())), '外语帖子直接显示中文翻译'),
        row(
          '平台氛围',
          select<SquarePlatform>(
            (Object.keys(PLATFORM_LABEL) as SquarePlatform[]).map(k => [k, PLATFORM_LABEL[k]]),
            () => pref.platform ?? 'auto',
            v => ((pref.platform = v), save()),
          ),
          '决定网友怎么说话、发什么样的帖子',
        ),
        row('像真的社交平台', switchEl(pref.live === true, v => ((pref.live = v), save())), '网友吵架玩梗、发了又删、营销号、抽奖和文字直播，口吻立场前后一致；改的是给模型的提示词，先试试再决定要不要一直开'),
        row('外地 / 外国网友', select<'few' | 'some' | 'many'>([['few', '很少'], ['some', '适中'], ['many', '很多']], () => pref.foreign, v => ((pref.foreign = v), save()))),
        row('每次刷新', select<'small' | 'medium' | 'large'>([['small', '少一点（省额度）'], ['medium', '适中'], ['large', '多一点']], () => pref.batch, v => ((pref.batch = v), (phone.settings.budgetMode = 'custom'), save()))),
      ),
      section(
        '显示',
        row(
          '字号',
          select<string>([['13', '小'], ['14.5', '标准'], ['16', '大'], ['18', '特大']], () => String(pref.fontSize), v => ((pref.fontSize = Number(v)), save())),
        ),
      ),
      h('p', { class: 'sp-set-note' }, '隐私设置、静音和屏蔽跟着这个聊天走；通知、翻译、显示设置所有聊天通用。'),
    );
  };
  render();
  return { el, update: render };
}

function listView(key: 'muted' | 'blocked'): ViewFactory {
  return (phone: Phone): View => {
    const body = h('div', { class: 'sp-app-body' });
    const el = h('div', { class: 'sp-app-screen sp-sq' }, nav(phone, key === 'muted' ? '已静音的账号' : '已屏蔽的账号'), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const ids = c.s.sqMe?.[key] ?? [];
      body.replaceChildren(
        ids.length
          ? h(
              'ul',
              { class: 'sp-list' },
              ids.map(id =>
                h(
                  'li',
                  null,
                  h(
                    'div',
                    { class: 'sp-row' },
                    aav(c, id, 40),
                    h('div', { class: 'sp-row-main' }, h('div', { class: 'sp-row-title' }, sqName(c.s, c.st, id)), h('div', { class: 'sp-row-sub' }, `@${sqHandle(c.s, c.st, id)}`)),
                    h('button', { class: 'sp-btn-small', onclick: () => void setList(c, key, id, false) }, key === 'muted' ? '取消静音' : '取消屏蔽'),
                  ),
                ),
              ),
            )
          : h('div', { class: 'sp-empty' }, key === 'muted' ? '没有静音的账号。在帖子右上角的“···”里可以静音。' : '没有屏蔽的账号。在帖子或主页的“···”里可以屏蔽。'),
      );
    };
    render();
    return { el, update: render };
  };
}

function wordsView(phone: Phone): View {
  const body = h('div', { class: 'sp-app-body sp-form' });
  const input = h('input', { class: 'sp-field', placeholder: '输入要静音的词，例如：剧透' }) as HTMLInputElement;
  const el = h('div', { class: 'sp-app-screen sp-sq' }, nav(phone, '静音词'), body);
  const words = () => phone.app.state?.sqMe?.mutedWords ?? [];
  const add = async () => {
    const w = input.value.trim();
    if (!w) return;
    const r = await phone.app.setSqMe({ mutedWords: [...words(), w] });
    if (!r.ok) return phone.toast(r.reason);
    input.value = '';
  };
  input.addEventListener('keydown', e => e.key === 'Enter' && !e.isComposing && void add());
  const list = h('div', { class: 'sp-sq-words' });
  body.append(h('p', { class: 'sp-hint' }, '含有这些词的帖子不显示。'), h('div', { class: 'sp-sq-word-add' }, input, h('button', { class: 'sp-btn-primary', onclick: () => void add() }, '添加')), list);
  const render = () =>
    list.replaceChildren(
      ...(words().length
        ? words().map(w => h('span', { class: 'sp-sq-word' }, w, h('button', { 'aria-label': `删除 ${w}`, onclick: () => void phone.app.setSqMe({ mutedWords: words().filter(x => x !== w) }) }, icon('close', 11))))
        : [h('div', { class: 'sp-empty' }, '还没有静音词')]),
    );
  render();
  return { el, update: render };
}
