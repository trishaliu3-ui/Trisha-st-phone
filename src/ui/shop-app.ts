/** 商店 App：猜你喜欢、搜索、分类、送礼、购物车、下单、物流、退款、评价 */
import { chatTimeLabel } from '../core/clock.ts';
import { EXPRESS_FEE, orderLabel, orderStatus, STAGE_LABEL, type Order, type ReceivedGift, type ShopItem, type ShopState } from '../core/shop.ts';
import { openConversation, appTitle } from './apps.ts';
import { fetchToLibrary, searchImages, imageUrl } from './webimg.ts';
import { chooseImage } from './library.ts';
import { formatMoney, walletState, type WalletState } from '../core/social.ts';
import type { Archive } from '../core/types.ts';
import { avatarColor, h, icon, switchEl } from './dom.ts';
import { WIDE, type Phone, type View, type ViewFactory } from './phone.ts';
import { nav, nn, pav, sheet, walletView } from './social-views.ts';
import { openShare, pickPerson } from './chat-view.ts';
import { split } from './split.ts';

type Tab = 'home' | 'cart' | 'orders';
const TABS: { id: Tab; name: string; glyph: Parameters<typeof icon>[0] }[] = [
  { id: 'home', name: '首页', glyph: 'bag' },
  { id: 'cart', name: '购物车', glyph: 'cart' },
  { id: 'orders', name: '订单', glyph: 'box' },
];
const DEFAULT_CATS = ['零食', '美妆', '服饰', '数码', '家居', '书籍', '鲜花', '运动', '文具', '宠物'];

interface Ctx {
  phone: Phone;
  s: Archive;
  st: ShopState;
  w: WalletState;
  money: (cents: number) => string;
}

function ctxOf(phone: Phone): Ctx | null {
  cur = phone;
  const s = phone.app.state;
  if (!s) return null;
  const w = walletState(s, phone.app.chat());
  return { phone, s, st: phone.app.shop(), w, money: c => formatMoney(c, w.currency) };
}

const go = (c: Ctx | Phone, f: ViewFactory) => {
  const phone = 'phone' in c ? c.phone : c;
  phone.openDetail(phone.activePane, f);
};

/** 正在用商店的手机（给商品图懒加载用） */
let cur: Phone | null = null;
const loading = new Set<string>();

/** 打开“网络图片”后：第一次显示时去开放图库搜一张，存进素材库，之后直接用 */
function webPic(el: HTMLElement, id: string, q: string, name: string): void {
  const phone = cur;
  if (!phone || !phone.settings.webImages) return;
  const rec = phone.app.state?.shop?.images?.[id];
  if (rec) {
    void imageUrl(rec.asset).then(u => {
      if (!u) return;
      el.style.backgroundImage = `url("${u}")`;
      el.classList.add('sp-has-img');
    });
    return;
  }
  if (loading.has(id)) return;
  loading.add(id);
  void fetchToLibrary(q, 0, name).then(r => {
    if (r) void phone.app.setShopImage(id, { asset: r.asset, credit: r.credit, n: 0 });
  });
}

/** 商品主图：有网络配图用配图，否则用分类配色 + 图片描述 */
function pic(it: { id?: string; imgq?: string; image?: string; category?: string; name: string }, size: 'sm' | 'md' | 'lg' = 'md'): HTMLElement {
  const base = avatarColor(it.category || it.name);
  const el = h(
    'div',
    { class: `sp-shop-pic sp-shop-pic-${size}`, style: { background: `linear-gradient(140deg, color-mix(in srgb, ${base} 30%, #fff), color-mix(in srgb, ${base} 65%, #fff))` } },
    icon('bag', size === 'lg' ? 34 : size === 'md' ? 24 : 18),
    size === 'sm' ? null : h('span', null, it.image || it.name),
  );
  if (it.id) webPic(el, it.id, it.imgq || it.name, it.name);
  return el;
}

function stars(n: number): string {
  return '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
}

function soldLabel(n: number): string {
  return n >= 10000 ? `已售 ${(n / 10000).toFixed(1).replace(/\.0$/, '')}万+` : `已售 ${n}`;
}

function card(c: Ctx, it: ShopItem): HTMLElement {
  return h(
    'button',
    { class: 'sp-shop-card', onclick: () => go(c, itemView(it.id)) },
    pic(it),
    h('div', { class: 'sp-shop-card-name' }, it.name),
    it.reason ? h('div', { class: 'sp-shop-reason' }, it.reason) : null,
    h('div', { class: 'sp-shop-card-foot' }, h('b', { class: 'sp-shop-price' }, c.money(it.price)), h('span', null, soldLabel(it.sold))),
  );
}

function grid(c: Ctx, items: ShopItem[], empty: string): HTMLElement {
  return items.length ? h('div', { class: 'sp-shop-grid' }, items.map(it => card(c, it))) : h('div', { class: 'sp-empty' }, empty);
}

function busyRow(text: string): HTMLElement {
  return h('div', { class: 'sp-sq-loading' }, h('span', { class: 'sp-typing-dots' }, h('i'), h('i'), h('i')), text);
}

function giftPicker(c: Ctx): void {
  const people = Object.values(c.s.people)
    .filter(p => c.s.contacts[p.id] && !p.status)
    .map(p => ({ id: p.id, name: c.s.contacts[p.id]?.remark || p.name }));
  if (!people.length) return c.phone.toast('还没有联系人');
  void pickPerson(c.phone, '给谁挑礼物？', people).then(id => id && go(c, listView('gift', id)));
}

// ---------- 主界面 ----------

export function shopApp(phone: Phone): View {
  const pane = phone.creating;
  const app = phone.app;
  const wide = pane.width >= WIDE;
  let tab: Tab = 'home';
  let orderTab: 'all' | 'going' | 'done' | 'refund' | 'got' = 'all';
  let autoTried = false;
  const body = h('div', { class: 'sp-app-body sp-shop-body' });
  const right = h('div', { class: 'sp-nav-right' });
  const title = h('div', { class: 'sp-nav-title' });
  const tabs = h('nav', { class: 'sp-tabbar sp-sq-tabbar' });
  const foot = h('div', { class: 'sp-shop-foot' });
  const search = h('input', { class: 'sp-shop-search-in', placeholder: '搜索商品', 'aria-label': '搜索商品', enterkeyhint: 'search' }) as HTMLInputElement;
  const doSearch = (q: string) => {
    q = q.trim();
    if (!q) return;
    void app.addSearchHistory(q);
    search.value = '';
    open(listView('search', q));
  };
  search.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) doSearch(search.value);
  });
  const master = h(
    'div',
    { class: 'sp-master sp-shop-master' },
    h('header', { class: 'sp-nav sp-nav-plain' }, h('button', { class: 'sp-nav-btn', 'aria-label': '返回主屏幕', onclick: () => pane.pop() }, icon('back')), title, right),
    body,
    foot,
    tabs,
  );
  const side = wide ? split(phone, pane, () => h('div', { class: 'sp-empty sp-shop-side-empty' }, icon('bag', 40), h('div', null, '点左边的商品或订单，详情会在这里打开'))) : null;
  const el = h('div', { class: `sp-app-screen sp-shop${wide ? ' sp-two-col' : ''}` }, master, side?.el ?? null);
  const open = (f: ViewFactory) => (side ? side.open(f, { replace: true }) : void pane.push(f));

  const render = () => {
    const c = ctxOf(phone);
    const keep = body.scrollTop;
    right.replaceChildren();
    foot.replaceChildren();
    foot.classList.add('sp-hidden');
    const cartN = c?.s.shop?.cart.length ?? 0;
    tabs.replaceChildren(
      ...TABS.map(t =>
        h(
          'button',
          { class: `sp-tab${t.id === tab ? ' sp-on' : ''}`, dataset: { tab: t.id }, onclick: () => ((tab = t.id), (body.scrollTop = 0), render()) },
          icon(t.glyph, 22),
          h('span', null, t.name),
          t.id === 'cart' && cartN ? h('i', { class: 'sp-badge' }, String(cartN)) : null,
        ),
      ),
    );
    title.textContent = tab === 'home' ? appTitle('shop') : TABS.find(t => t.id === tab)!.name;
    if (!c) return body.replaceChildren(h('div', { class: 'sp-empty' }, '先在酒馆里打开一个聊天'));
    const st = c.st;
    if (tab === 'home') {
      right.append(h('button', { class: 'sp-nav-btn', 'aria-label': '换一批', title: '换一批推荐（调用一次模型）', onclick: () => void app.shopGenerate('home') }, icon('refresh')));
      const cats = [...new Set([...[...st.items.values()].map(i => i.category).filter(Boolean), ...DEFAULT_CATS])].slice(0, 14);
      const hist = c.s.shop?.history ?? [];
      const home = [...st.items.values()].filter(i => !i.for && !i.query).sort((x, y) => y.seq - x.seq);
      const busy = app.shopBusy.has(app.shopBusyKey('home'));
      body.replaceChildren(
        ...nn(
          h('div', { class: 'sp-shop-search' }, icon('search', 16), search, h('button', { class: 'sp-shop-search-btn', onclick: () => doSearch(search.value) }, '搜索')),
          hist.length
            ? h('div', { class: 'sp-shop-hist' }, hist.map(q => h('button', { class: 'sp-chip', onclick: () => doSearch(q) }, q)), h('button', { class: 'sp-shop-hist-clear', 'aria-label': '清空搜索记录', onclick: () => void app.clearSearchHistory() }, icon('trash', 14)))
            : null,
          h(
            'button',
            { class: 'sp-shop-gift', onclick: () => giftPicker(c) },
            h('span', { class: 'sp-shop-gift-ic' }, icon('gift', 22)),
            h('span', null, h('b', null, '给 TA 挑礼物'), h('small', null, '按对方的性格和你们的关系推荐，可以匿名送、写附言')),
            icon('chevron', 16),
          ),
          h('div', { class: 'sp-shop-cats' }, cats.map(k => h('button', { class: 'sp-chip', onclick: () => open(listView('category', k)) }, k))),
          h('div', { class: 'sp-section-title' }, '猜你喜欢'),
          busy ? busyRow('正在挑选…') : null,
          grid(c, home, busy ? '' : '还没有推荐，点右上角换一批'),
        ),
      );
      if (!autoTried && !home.length && !busy) {
        autoTried = true;
        void app.shopGenerate('home');
      }
    } else if (tab === 'cart') {
      const cart = c.s.shop?.cart ?? [];
      const lines = cart.map(l => ({ l, it: st.items.get(l.item) }));
      const picked = lines.filter(x => x.l.picked && x.it);
      const sum = picked.reduce((n, x) => n + x.it!.price * x.l.qty, 0);
      body.replaceChildren(
        lines.length
          ? h(
              'ul',
              { class: 'sp-shop-cart' },
              lines.map(({ l, it }) =>
                h(
                  'li',
                  { class: `sp-shop-cline${it ? '' : ' sp-off'}` },
                  h('input', { type: 'checkbox', class: 'sp-check', checked: l.picked && !!it, disabled: !it, onchange: (e: Event) => void app.cartUpdate(l.id, { picked: (e.target as HTMLInputElement).checked }) }),
                  h('button', { class: 'sp-shop-cpic', onclick: () => it && open(itemView(it.id)) }, pic(it ?? { name: '已下架' }, 'sm')),
                  h(
                    'div',
                    { class: 'sp-shop-cmain' },
                    h('div', { class: 'sp-shop-cname' }, it?.name ?? '商品已失效（剧情回退了）'),
                    l.option ? h('div', { class: 'sp-row-sub' }, l.option) : null,
                    h(
                      'div',
                      { class: 'sp-shop-crow' },
                      it ? h('b', { class: 'sp-shop-price' }, c.money(it.price)) : h('span'),
                      stepper(l.qty, q => void app.cartUpdate(l.id, { qty: q })),
                    ),
                  ),
                  h('button', { class: 'sp-shop-cdel', 'aria-label': '删除', onclick: () => void app.cartUpdate(l.id, { remove: true }) }, icon('close', 14)),
                ),
              ),
            )
          : h('div', { class: 'sp-empty' }, '购物车是空的，去首页逛逛吧'),
      );
      if (lines.length) {
        foot.classList.remove('sp-hidden');
        foot.append(
          h('span', { class: 'sp-shop-sum' }, '合计 ', h('b', { class: 'sp-shop-price' }, c.money(sum))),
          h(
            'button',
            {
              class: 'sp-shop-buy',
              disabled: !picked.length,
              onclick: () => open(checkoutView(picked.map(x => ({ item: x.l.item, qty: x.l.qty, ...(x.l.option ? { option: x.l.option } : {}), cart: x.l.id })))),
            },
            `结算（${picked.length}）`,
          ),
        );
      }
    } else {
      const segs: [typeof orderTab, string][] = [['all', '全部'], ['going', '待收货'], ['done', '已签收'], ['refund', '退款'], ['got', `收到的礼物${st.received.filter(g => g.stage !== 'delivered').length ? ' ·' : ''}`]];
      const list = st.orders.filter(o =>
        orderTab === 'all' ? true : orderTab === 'refund' ? !!o.refunded : orderTab === 'done' ? o.stage === 'delivered' && !o.refunded : o.stage !== 'delivered' && !o.refunded,
      );
      body.replaceChildren(
        h('div', { class: 'sp-sq-seg' }, segs.map(([k, l]) => h('button', { class: orderTab === k ? 'sp-on' : '', onclick: () => ((orderTab = k), render()) }, l))),
        orderTab === 'got'
          ? st.received.length
            ? h('div', { class: 'sp-shop-orders' }, st.received.map(g => giftCard(c, g, () => open(giftView(g.id)))))
            : h('div', { class: 'sp-empty' }, '还没有人给你买过东西')
          : list.length
            ? h('div', { class: 'sp-shop-orders' }, list.map(o => orderCard(c, o, () => open(orderView(o.id)))))
            : h('div', { class: 'sp-empty' }, '还没有订单'),
      );
    }
    body.scrollTop = keep;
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

function stepper(qty: number, set: (q: number) => void): HTMLElement {
  return h(
    'span',
    { class: 'sp-shop-step' },
    h('button', { 'aria-label': '减少', disabled: qty <= 1, onclick: (e: Event) => (e.stopPropagation(), set(qty - 1)) }, '−'),
    h('span', null, String(qty)),
    h('button', { 'aria-label': '增加', onclick: (e: Event) => (e.stopPropagation(), set(qty + 1)) }, '+'),
  );
}

function orderCard(c: Ctx, o: Order, onOpen: () => void): HTMLElement {
  const to = o.to === 'user' ? '' : `送给 ${c.s.contacts[o.to]?.remark || c.s.people[o.to]?.name || '对方'}${o.anonymous ? '（匿名）' : ''}`;
  return h(
    'button',
    { class: 'sp-shop-ocard', onclick: onOpen },
    h('div', { class: 'sp-shop-ohead' }, h('span', null, o.lines[0]?.shop || (o.fromStory ? '正文里买的' : '商店'), o.fromStory && o.lines[0]?.shop ? h('span', { class: 'sp-story-tag', title: '正文里写到你买的，确认后记进了手机' }, '正文里') : null), h('b', { class: `sp-shop-ostatus sp-st-${o.refunded ? 'refund' : o.stage}` }, orderStatus(o))),
    h('div', { class: 'sp-shop-orow' }, pic({ id: o.lines[0]?.item, name: o.lines[0]?.name ?? '', image: o.lines[0]?.image ?? '' }, 'sm'), h('div', { class: 'sp-shop-cmain' }, h('div', { class: 'sp-shop-cname' }, orderLabel(o)), to ? h('div', { class: 'sp-shop-to' }, icon('gift', 13), to) : null), h('b', null, c.money(o.total))),
  );
}

// ---------- 列表：搜索、分类、送礼 ----------

function listView(kind: 'search' | 'category' | 'gift', key: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    let tried = false;
    const mode = kind === 'gift' ? 'gift' : kind;
    const opts = kind === 'search' ? { query: key } : kind === 'category' ? { category: key } : { person: key };
    const body = h('div', { class: 'sp-app-body sp-shop-body' });
    const titleText = () => (kind === 'search' ? `搜索「${key}」` : kind === 'category' ? key : `送给 ${app.state?.contacts[key]?.remark || app.state?.people[key]?.name || 'TA'} 的礼物`);
    const el = h('div', { class: 'sp-app-screen sp-shop' }, nav(phone, titleText(), h('button', { class: 'sp-nav-btn', 'aria-label': '再找一些', title: '再找一些（调用一次模型）', onclick: () => void app.shopGenerate(mode, opts) }, icon('refresh'))), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const all = [...c.st.items.values()];
      const k = key.toLowerCase();
      const items =
        kind === 'gift'
          ? all.filter(i => i.for === key)
          : kind === 'category'
            ? all.filter(i => i.category === key)
            : all.filter(i => i.query === key || i.name.toLowerCase().includes(k) || i.tags.some(t => t.toLowerCase().includes(k)) || i.category === key);
      items.sort((x, y) => y.seq - x.seq);
      const busy = app.shopBusy.has(app.shopBusyKey(mode, key));
      const p = kind === 'gift' ? c.s.people[key] : undefined;
      body.replaceChildren(
        ...nn(
          p ? h('div', { class: 'sp-shop-forhead' }, pav(c.s, p.id, 40), h('div', null, h('b', null, c.s.contacts[p.id]?.remark || p.name), h('div', { class: 'sp-row-sub' }, p.summary))) : null,
          busy ? busyRow(kind === 'gift' ? '正在按 TA 的喜好挑…' : '正在找…') : null,
          grid(c, items, busy ? '' : '没找到，点右上角再找一些'),
        ),
      );
      if (!tried && items.length < 3 && !busy) {
        tried = true;
        void app.shopGenerate(mode, opts);
      }
    };
    render();
    return { el, update: render };
  };
}

// ---------- 商品详情 ----------

export function itemView(id: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const picks = new Map<string, string>();
    let qty = 1;
    const body = h('div', { class: 'sp-app-body sp-shop-item' });
    const bar = h('div', { class: 'sp-shop-bar' });
    const el = h('div', { class: 'sp-app-screen sp-shop' }, nav(phone, '商品详情'), body, bar);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const it = c.st.items.get(id);
      if (!it) return body.replaceChildren(h('div', { class: 'sp-empty' }, '商品已失效（剧情回退了）'));
      for (const o of it.options) if (!picks.has(o.name)) picks.set(o.name, o.values[0]!);
      const option = () => it.options.map(o => `${o.name}：${picks.get(o.name)}`).join('，');
      const forP = it.for ? c.s.people[it.for] : undefined;
      body.replaceChildren(
        ...nn(
          pic(it, 'lg'),
          phone.settings.webImages
            ? h(
                'div',
                { class: 'sp-shop-credit' },
                h('span', null, c.s.shop?.images?.[it.id] ? (c.s.shop.images[it.id]!.asset ? `图片：${c.s.shop.images[it.id]!.credit}` : '没有配图') : '正在找配图…'),
                h(
                  'button',
                  {
                    class: 'sp-btn-small',
                    onclick: async () => {
                      const q = it.imgq || it.name;
                      const list = await searchImages(q);
                      if (!list.length) return phone.toast('没找到合适的图');
                      const mask = h(
                        'div',
                        { class: 'sp-sheet-mask', onclick: (e: Event) => e.target === mask && mask.remove() },
                        h(
                          'div',
                          { class: 'sp-sheet' },
                          h('div', { class: 'sp-sheet-title' }, '挑一张'),
                          h(
                            'div',
                            { class: 'sp-shop-pickgrid' },
                            list.map((x, n) =>
                              h(
                                'button',
                                {
                                  class: 'sp-shop-pick',
                                  title: x.credit,
                                  onclick: async () => {
                                    mask.remove();
                                    const r = await fetchToLibrary(q, n, it.name);
                                    if (!r) return phone.toast('这张下载不了，换一张试试');
                                    await app.setShopImage(it.id, { asset: r.asset, credit: r.credit, n });
                                  },
                                },
                                h('img', { src: x.url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }),
                              ),
                            ),
                          ),
                          h('p', { class: 'sp-hint' }, '开放图库的图，只能找到差不多的样子；都不合适可以用自己的图，或者选“不用图”。'),
                          h('div', { class: 'sp-sheet-btns' }, h('button', { class: 'sp-btn-plain', onclick: () => void app.setShopImage(it.id, { asset: '', credit: '不用图', n: -1 }).then(() => mask.remove()) }, '不用图'), h('button', { class: 'sp-btn-plain', onclick: () => mask.remove() }, '取消')),
                        ),
                      );
                      phone.activePane.el.append(mask);
                    },
                  },
                  '挑一张',
                ),
                h(
                  'button',
                  {
                    class: 'sp-btn-small',
                    onclick: async () => {
                      const id = await chooseImage(phone, 'shop', '商品图', c.s.shop?.images?.[it.id]?.asset ?? null);
                      if (id === null) return;
                      await app.setShopImage(it.id, id ? { asset: id, credit: '自己上传', n: 0 } : null);
                    },
                  },
                  '用自己的',
                ),
              )
            : null,
          h(
            'div',
            { class: 'sp-shop-pricebox' },
            h('b', { class: 'sp-shop-price sp-big' }, c.money(it.price)),
            it.orig ? h('s', null, c.money(it.orig)) : null,
            h('span', { class: 'sp-shop-sold' }, soldLabel(it.sold)),
          ),
          h('h2', { class: 'sp-shop-title' }, it.name),
          it.tags.length ? h('div', { class: 'sp-shop-tags' }, it.tags.map(t => h('span', null, t))) : null,
          it.desc ? h('p', { class: 'sp-shop-desc' }, it.desc) : null,
          it.reason ? h('div', { class: 'sp-shop-reasonbox' }, icon('gift', 15), h('span', null, forP ? `适合 ${c.s.contacts[forP.id]?.remark || forP.name}：` : '', it.reason)) : null,
          it.options.length
            ? h(
                'div',
                { class: 'sp-shop-opts' },
                it.options.map(o =>
                  h('div', { class: 'sp-shop-opt' }, h('span', { class: 'sp-shop-opt-name' }, o.name), h('div', { class: 'sp-shop-opt-vals' }, o.values.map(v => h('button', { class: `sp-chip${picks.get(o.name) === v ? ' sp-on' : ''}`, onclick: () => (picks.set(o.name, v), render()) }, v)))),
                ),
              )
            : null,
          h('div', { class: 'sp-shop-opt' }, h('span', { class: 'sp-shop-opt-name' }, '数量'), stepper(qty, q => ((qty = Math.max(1, Math.min(99, q))), render()))),
          h('div', { class: 'sp-shop-meta' }, h('span', null, icon('truck', 15), it.days < 0.5 ? `同城配送，约 ${Math.max(1, Math.round(it.days * 24))} 小时送达` : `预计 ${Math.ceil(it.days)} 天送达`), h('span', null, icon('bag', 15), it.shop || '店铺')),
          h('div', { class: 'sp-section-title' }, `评价 · ${it.rating.toFixed(1)} ${stars(it.rating)}`),
          it.reviews.length
            ? h(
                'ul',
                { class: 'sp-shop-reviews' },
                it.reviews.map(r => h('li', null, h('div', { class: 'sp-shop-rhead' }, h('b', null, r.name), h('span', { class: 'sp-shop-stars' }, stars(r.stars))), h('p', null, r.text))),
              )
            : h('div', { class: 'sp-cal-none' }, '还没有评价'),
        ),
      );
      bar.replaceChildren(
        h('button', { class: 'sp-shop-barbtn', 'aria-label': '分享', onclick: () => openShare(phone, { source: 'shop', title: it.name, desc: `${c.money(it.price)} · ${it.shop}\n${it.desc}` }) }, icon('share', 18), h('span', null, '分享')),
        h('button', { class: 'sp-shop-barbtn', 'aria-label': '收藏', onclick: () => void app.addFav({ kind: 'shop', title: it.name, desc: `${c.money(it.price)} · ${it.shop}${it.desc ? `\n${it.desc}` : ''}`, ref: it.id }).then(r => phone.toast(r.ok ? '已收藏' : r.reason)) }, icon('star', 18), h('span', null, '收藏')),
        h('button', { class: 'sp-shop-barbtn', 'aria-label': '送人', onclick: () => go(c, checkoutView([{ item: it.id, qty, ...(option() ? { option: option() } : {}) }], it.for ?? 'pick')) }, icon('gift', 18), h('span', null, '送人')),
        h(
          'button',
          {
            class: 'sp-shop-add',
            onclick: async () => {
              const r = await app.cartAdd(it.id, qty, option() || undefined);
              phone.toast(r.ok ? '已加入购物车' : r.reason);
            },
          },
          '加入购物车',
        ),
        h('button', { class: 'sp-shop-buy', onclick: () => go(c, checkoutView([{ item: it.id, qty, ...(option() ? { option: option() } : {}) }])) }, '立即购买'),
      );
    };
    render();
    return { el, update: render };
  };
}

// ---------- 结算 ----------

type BuyLine = { item: string; qty: number; option?: string; cart?: string };

function checkoutView(lines: BuyLine[], presetTo?: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const back = phone.backFn(phone.creating);
    let to = presetTo && presetTo !== 'pick' ? presetTo : 'user';
    let ship: 'standard' | 'express' = 'standard';
    let anonymous = false;
    const note = h('input', { class: 'sp-field', placeholder: '写给 TA 的话（可选，会附在卡片上）' }) as HTMLInputElement;
    const address = h('input', { class: 'sp-field', placeholder: '例如：青川一中 高二（3）班 / 学生宿舍 5 号楼', value: app.state?.shop?.address ?? '' }) as HTMLInputElement;
    const body = h('div', { class: 'sp-app-body sp-form sp-shop-checkout' });
    const bar = h('div', { class: 'sp-shop-bar' });
    const el = h('div', { class: 'sp-app-screen sp-shop' }, nav(phone, '确认订单'), body, bar);
    let paying = false;
    const pay = async () => {
      if (paying) return;
      const c = ctxOf(phone)!;
      if (!c.w.initialized) {
        phone.toast('先设置钱包余额');
        return go(c, walletView);
      }
      if (to === 'user' && address.value.trim()) void app.setShopAddress(address.value);
      paying = true;
      const r = await app.shopOrder(
        { lines: lines.map(l => ({ item: l.item, qty: l.qty, ...(l.option ? { option: l.option } : {}) })), ship, to, note: to === 'user' ? '' : note.value, anonymous: to !== 'user' && anonymous, address: to === 'user' ? address.value : '' },
        lines.map(l => l.cart).filter((x): x is string => !!x),
      );
      paying = false;
      if (!r.ok) return phone.toast(r.reason);
      phone.toast(to === 'user' ? '支付成功，等待发货' : '支付成功，礼物会按剧情时间送到对方手里');
      back();
    };
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const rows = lines.map(l => ({ l, it: c.st.items.get(l.item) })).filter(x => x.it);
      const goods = rows.reduce((n, x) => n + x.it!.price * x.l.qty, 0);
      const fee = ship === 'express' ? EXPRESS_FEE : 0;
      const total = goods + fee;
      const days = Math.max(0, ...rows.map(x => x.it!.days));
      const contacts = Object.values(c.s.people).filter(p => c.s.contacts[p.id] && !p.status);
      body.replaceChildren(
        ...nn(
          h('div', { class: 'sp-section-title' }, '收件人'),
          h(
            'div',
            { class: 'sp-shop-tos' },
            h('button', { class: `sp-chip${to === 'user' ? ' sp-on' : ''}`, onclick: () => ((to = 'user'), render()) }, '自己'),
            contacts.map(p => h('button', { class: `sp-chip sp-shop-to-chip${to === p.id ? ' sp-on' : ''}`, onclick: () => ((to = p.id), render()) }, pav(c.s, p.id, 18), c.s.contacts[p.id]?.remark || p.name)),
          ),
          to === 'user'
            ? h('label', { class: 'sp-label' }, '收货地址（只用来显示，会记住）', address)
            : h(
                'div',
                { class: 'sp-set-group' },
                h('div', { class: 'sp-set-row sp-set-block' }, note),
                h('div', { class: 'sp-set-row' }, h('span', { class: 'sp-set-label' }, '匿名送出', h('small', null, '对方不知道是谁送的（可能会猜）')), switchEl(anonymous, v => (anonymous = v))),
              ),
          h('div', { class: 'sp-section-title' }, '商品'),
          h(
            'ul',
            { class: 'sp-shop-cart' },
            rows.map(({ l, it }) => h('li', { class: 'sp-shop-cline' }, pic(it!, 'sm'), h('div', { class: 'sp-shop-cmain' }, h('div', { class: 'sp-shop-cname' }, it!.name), l.option ? h('div', { class: 'sp-row-sub' }, l.option) : null), h('span', { class: 'sp-shop-cqty' }, `${c.money(it!.price)} ×${l.qty}`))),
          ),
          h('div', { class: 'sp-section-title' }, '配送'),
          h(
            'div',
            { class: 'sp-set-group' },
            h('label', { class: 'sp-set-row sp-shop-ship' }, h('input', { type: 'radio', name: 'ship', checked: ship === 'standard', onchange: () => ((ship = 'standard'), render()) }), h('span', { class: 'sp-set-label' }, '标准配送', h('small', null, days < 0.5 ? '约几小时' : `约 ${Math.ceil(days)} 天`)), h('span', null, '免运费')),
            h('label', { class: 'sp-set-row sp-shop-ship' }, h('input', { type: 'radio', name: 'ship', checked: ship === 'express', onchange: () => ((ship = 'express'), render()) }), h('span', { class: 'sp-set-label' }, '加急', h('small', null, '时间减半')), h('span', null, `+${c.money(EXPRESS_FEE)}`)),
          ),
          h(
            'div',
            { class: 'sp-shop-sumbox' },
            h('div', null, h('span', null, '商品'), h('span', null, c.money(goods))),
            h('div', null, h('span', null, '运费'), h('span', null, fee ? c.money(fee) : '免运费')),
            h('div', null, h('span', null, '钱包可用'), h('span', { class: total > c.w.available ? 'sp-danger' : '' }, c.w.initialized ? c.money(c.w.available) : '未设置')),
          ),
          h('p', { class: 'sp-hint' }, '送达前可以取消订单，钱会退回钱包。'),
        ),
      );
      bar.replaceChildren(h('span', { class: 'sp-shop-sum' }, '实付 ', h('b', { class: 'sp-shop-price' }, c.money(total))), h('button', { class: 'sp-shop-buy', onclick: () => void pay() }, c.w.initialized ? '支付' : '去设置钱包'));
    };
    render();
    return { el, update: render };
  };
}

// ---------- 订单详情 ----------

export function orderView(orderId: string): ViewFactory {
  return (phone: Phone): View => {
    const app = phone.app;
    const body = h('div', { class: 'sp-app-body sp-form sp-shop-order' });
    const el = h('div', { class: 'sp-app-screen sp-shop' }, nav(phone, '订单详情'), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const o = c.st.orders.find(x => x.id === orderId);
      if (!o) return body.replaceChildren(h('div', { class: 'sp-empty' }, '订单已失效（剧情回退了）'));
      const now = c.st.now;
      const idx = o.steps.findIndex(s => s.stage === o.stage);
      const eta = o.at + o.span - now;
      const toName = o.to === 'user' ? '' : c.s.contacts[o.to]?.remark || c.s.people[o.to]?.name || '对方';
      const head = o.refunded
        ? '钱已退回钱包'
        : o.stage === 'delivered'
          ? o.to === 'user'
            ? '已签收'
            : `${toName} 已经收到了`
          : eta < 60
            ? '马上就到'
            : eta < 1440
              ? `预计 ${Math.ceil(eta / 60)} 小时后送达`
              : `预计 ${Math.ceil(eta / 1440)} 天后送达`;
      const canRefund = !o.refunded && !(o.to !== 'user' && o.stage === 'delivered');
      body.replaceChildren(
        ...nn(
          h('div', { class: `sp-shop-ohero sp-st-${o.refunded ? 'refund' : o.stage}` }, h('b', null, orderStatus(o)), h('span', null, head)),
          h(
            'ol',
            { class: 'sp-shop-track' },
            [...o.steps].reverse().map((s, i, all) => {
              const reached = all.length - 1 - i <= idx && !(o.refunded && s.at > o.refunded.at);
              return h('li', { class: reached ? 'sp-on' : '' }, h('i'), h('div', null, h('b', null, STAGE_LABEL[s.stage]), h('span', null, reached ? chatTimeLabel(s.at, now) : '')));
            }),
            o.refunded ? h('li', { class: 'sp-on sp-refund' }, h('i'), h('div', null, h('b', null, `已退款 ${c.money(o.refunded.amount)}`), h('span', null, `${chatTimeLabel(o.refunded.at, now)} · ${o.refunded.reason}`))) : null,
          ),
          o.to === 'user'
            ? o.address
              ? h('div', { class: 'sp-shop-addr' }, icon('location', 15), o.address)
              : null
            : h('div', { class: 'sp-shop-addr' }, icon('gift', 15), `送给 ${toName}${o.anonymous ? '（匿名）' : ''}${o.note ? `：“${o.note}”` : ''}`),
          h(
            'ul',
            { class: 'sp-shop-cart' },
            o.lines.map(l => {
              const rv = o.reviews.find(r => r.item === l.item);
              return h(
                'li',
                { class: 'sp-shop-cline' },
                pic({ id: l.item, name: l.name, image: l.image ?? '' }, 'sm'),
                h('div', { class: 'sp-shop-cmain' }, h('div', { class: 'sp-shop-cname' }, l.name), l.option ? h('div', { class: 'sp-row-sub' }, l.option) : null, rv ? h('div', { class: 'sp-row-sub' }, `我的评价：${stars(rv.stars)} ${rv.text}`) : null),
                h('div', { class: 'sp-shop-cqty' }, `${c.money(l.price)} ×${l.qty}`, o.to === 'user' && o.stage === 'delivered' && !o.refunded && !rv ? h('button', { class: 'sp-btn-small', onclick: () => void review(phone, o.id, l.item, l.name) }, '评价') : null),
              );
            }),
          ),
          h('div', { class: 'sp-shop-sumbox' }, o.fee ? h('div', null, h('span', null, '加急运费'), h('span', null, c.money(o.fee))) : null, h('div', null, h('b', null, '实付'), h('b', null, c.money(o.total)))),
          h(
            'div',
            { class: 'sp-shop-oacts' },
            h(
              'button',
              {
                class: 'sp-btn-small',
                onclick: async () => {
                  for (const l of o.lines) if (c.st.items.has(l.item)) await app.cartAdd(l.item, l.qty, l.option);
                  phone.toast('已加入购物车');
                },
              },
              '再买一次',
            ),
            canRefund
              ? h(
                  'button',
                  {
                    class: 'sp-btn-small sp-danger',
                    onclick: async () => {
                      const v = await sheet(phone, o.stage === 'delivered' ? '退货退款' : '取消订单', [{ label: '原因', placeholder: '例如：不想要了 / 买错了 / 质量问题' }], '确定');
                      if (!v) return;
                      const r = await app.shopRefund(o.id, v[0] ?? '');
                      phone.toast(r.ok ? '已退款到钱包' : r.reason);
                    },
                  },
                  o.stage === 'delivered' ? '退货退款' : o.stage === 'paid' ? '取消订单' : '申请退款',
                )
              : null,
          ),
        ),
      );
    };
    render();
    return { el, update: render };
  };
}

async function review(phone: Phone, orderId: string, item: string, name: string): Promise<void> {
  const v = await sheet(phone, `评价「${name.slice(0, 16)}」`, [{ label: '星级（1~5）', value: '5', type: 'number' }, { label: '评价内容', multiline: true, placeholder: '说说用起来怎么样' }], '发布');
  if (!v) return;
  const r = await phone.app.shopReview(orderId, item, Number(v[0]) || 5, v[1] ?? '');
  phone.toast(r.ok ? '评价已发布' : r.reason);
}

// ---------- 收到的礼物（别人花的钱，不进你的订单和钱包） ----------

function giftFrom(c: Ctx, g: ReceivedGift): string {
  return g.anonymous ? '匿名' : c.s.contacts[g.from]?.remark || c.s.people[g.from]?.name || '对方';
}

function giftCard(c: Ctx, g: ReceivedGift, onOpen: () => void): HTMLElement {
  return h(
    'button',
    { class: 'sp-shop-ocard sp-shop-got', onclick: onOpen },
    h('div', { class: 'sp-shop-ohead' }, h('span', { class: 'sp-shop-to' }, icon('gift', 13), `${giftFrom(c, g)} 送你的`), h('b', { class: `sp-shop-ostatus sp-st-${g.stage}` }, STAGE_LABEL[g.stage])),
    h('div', { class: 'sp-shop-orow' }, pic({ name: g.name, image: g.image }, 'sm'), h('div', { class: 'sp-shop-cmain' }, h('div', { class: 'sp-shop-cname' }, g.name), g.note ? h('div', { class: 'sp-row-sub' }, `“${g.note}”`) : null)),
  );
}

function giftView(giftId: string): ViewFactory {
  return (phone: Phone): View => {
    const body = h('div', { class: 'sp-app-body sp-form sp-shop-order' });
    const el = h('div', { class: 'sp-app-screen sp-shop' }, nav(phone, '收到的礼物'), body);
    const render = () => {
      const c = ctxOf(phone);
      if (!c) return;
      const g = c.st.received.find(x => x.id === giftId);
      if (!g) return body.replaceChildren(h('div', { class: 'sp-empty' }, '已失效（剧情回退了）'));
      const now = c.st.now;
      const idx = g.steps.findIndex(s => s.stage === g.stage);
      const eta = g.at + g.span - now;
      body.replaceChildren(
        ...nn(
          h('div', { class: `sp-shop-ohero sp-shop-gifthero sp-st-${g.stage}` }, h('b', null, g.stage === 'delivered' ? '礼物到了' : STAGE_LABEL[g.stage]), h('span', null, g.stage === 'delivered' ? `${giftFrom(c, g)} 送你的` : eta < 60 ? '马上就到' : eta < 1440 ? `预计 ${Math.ceil(eta / 60)} 小时后送达` : `预计 ${Math.ceil(eta / 1440)} 天后送达`)),
          pic({ name: g.name, image: g.image }, 'lg'),
          h('h2', { class: 'sp-shop-title' }, g.name),
          g.desc ? h('p', { class: 'sp-shop-desc' }, g.desc) : null,
          g.note ? h('div', { class: 'sp-shop-reasonbox' }, icon('gift', 15), h('span', null, `附言：${g.note}`)) : null,
          h(
            'ol',
            { class: 'sp-shop-track' },
            [...g.steps].reverse().map((s, i, all) => {
              const reached = all.length - 1 - i <= idx;
              return h('li', { class: reached ? 'sp-on' : '' }, h('i'), h('div', null, h('b', null, STAGE_LABEL[s.stage]), h('span', null, reached ? chatTimeLabel(s.at, now) : '')));
            }),
          ),
          g.anonymous ? h('p', { class: 'sp-hint' }, '对方匿名送的，你不知道是谁。') : h('button', { class: 'sp-btn-primary', onclick: () => openConversation(phone, g.from) }, `给 ${giftFrom(c, g)} 发消息`),
          
        ),
      );
    };
    render();
    return { el, update: render };
  };
}
