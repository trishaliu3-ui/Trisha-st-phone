import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import { buildShopPrompt } from '../src/core/shop-prompt.ts';
import { cartAdd, cartOf, shopState, userOrder, userRefund, userReview, EXPRESS_FEE } from '../src/core/shop.ts';
import { userInitWallet, walletState } from '../src/core/social.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0], ['m3', 0], ['m4', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const genSrc: EventSource = { kind: 'refresh', requestId: 'r', anchor: { mid: 'm1' } };
const ctx = (source: EventSource = opSrc, c: ChatView = chat): ApplyContext => ({ chat: c, source, limits: DEFAULT_LIMITS, now: 1 });
const M = (d: string, t = '00:00') => toMinutes(d, t)!;

function seed() {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌，爱打篮球' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  setClock(a, ctx({ kind: 'reply', requestId: 'x', anchor: { mid: 'm0', swipe: 0 } }), { minutes: M('2026-03-07', '10:00'), source: 'story' });
  userInitWallet(a, ctx(), 'w', '500', '¥');
  const res = applyProposals(
    a,
    [
      { type: 'shop.item', item: { name: '护腕 运动加压 一对装', price: 29.9, orig: 49, shop: '跃动体育旗舰店', category: '运动', days: 2, options: [{ name: '颜色', values: ['黑', '白'] }], reviews: [{ name: 'a**', stars: 5, text: '好用' }], for: lin.id, reason: '他天天打球' } } as any,
      { type: 'shop.item', item: { name: '草莓大福', price: 12, category: '零食', days: 0.1 } } as any,
      { type: 'shop.item', item: { name: '', price: 3 } } as any,
      { type: 'shop.item', item: { name: '免费的东西', price: 0 } } as any,
    ],
    ctx(genSrc),
  );
  return { a, lin, res };
}

test('商店：商品校验；下单扣钱包；余额不足；送礼', () => {
  const { a, lin, res } = seed();
  assert.deepEqual(res.map(r => r.outcome), ['committed', 'committed', 'rejected', 'rejected']);
  const st = shopState(a, chat);
  const [wrist, mochi] = [...st.items.values()].filter(x => !x.id.startsWith('base_'));
  assert.equal(wrist!.price, 2990);
  assert.equal(wrist!.orig, 4900);
  assert.equal(wrist!.for, lin.id);
  const avail = () => walletState(a, chat).available;
  assert.equal(userOrder(a, ctx(), 'o0', { lines: [{ item: mochi!.id, qty: 99 }], ship: 'standard', to: 'user' }, avail()).ok, false); // 99×12 > 500
  const r = userOrder(a, ctx(), 'o1', { lines: [{ item: wrist!.id, qty: 2, option: '颜色：黑' }], ship: 'express', to: lin.id, note: '别再扭到手了', anonymous: true }, avail());
  assert.ok(r.ok);
  assert.equal(avail(), 50000 - 2990 * 2 - EXPRESS_FEE);
  const o = shopState(a, chat).orders[0]!;
  assert.equal(o.stage, 'paid');
  assert.equal(o.span, 24 * 60); // 2 天加急减半
  assert.match(walletState(a, chat).ledger[0]!.label, /送给 林澈/);
});

test('商店：物流按剧情时间推进；送达后对方知道；礼物送到后不能退；自己的可以退货', () => {
  const { a, lin } = seed();
  const st = shopState(a, chat);
  const [wrist, mochi] = [...st.items.values()].filter(x => !x.id.startsWith('base_'));
  const avail = () => walletState(a, chat).available;
  userOrder(a, ctx(), 'o1', { lines: [{ item: wrist!.id, qty: 1 }], ship: 'standard', to: lin.id, note: '加油' }, avail());
  userOrder(a, ctx(), 'o2', { lines: [{ item: mochi!.id, qty: 1 }], ship: 'standard', to: 'user', address: '宿舍' }, avail());
  const later = (d: string, t: string, mid: string) => setClock(a, ctx({ kind: 'reply', requestId: mid, anchor: { mid, swipe: 0 } }), { minutes: M(d, t), source: 'story' });
  later('2026-03-07', '13:00', 'm2');
  let orders = shopState(a, chat).orders;
  const gift = orders.find(o => o.to === lin.id)!;
  const own = orders.find(o => o.to === 'user')!;
  assert.equal(own.stage, 'delivered'); // 同城几小时
  assert.equal(gift.stage, 'paid');
  assert.match(buildInjection(a, chat).text, /给 林澈 买了礼物：护腕/);
  later('2026-03-09', '11:00', 'm3');
  orders = shopState(a, chat).orders;
  assert.equal(orders.find(o => o.to === lin.id)!.stage, 'delivered');
  const prompt = buildUpdatePrompt(a, chat, { mode: 'phone_reply', charName: '林澈', userName: '小雨', lore: '', recentStory: [], scopePersonId: lin.id, giftArrived: '护腕' });
  assert.match(prompt.user, /礼物刚刚送到了/);
  assert.match(prompt.user, /已签收/);
  assert.equal(userRefund(a, ctx(), 'r1', gift.id, '').ok, false);
  // 自己的：评价、退货退款
  assert.ok(userReview(a, ctx(), 'v1', own.id, mochi!.id, 4, '有点甜').ok);
  const before = avail();
  assert.ok(userRefund(a, ctx(), 'r2', own.id, '买多了').ok);
  assert.equal(avail(), before + 1200);
  assert.equal(shopState(a, chat).orders.find(o => o.id === own.id)!.refunded!.reason, '买多了');
  // 剧情回到下单之前（换掉那条回复）：时间回退，礼物还在路上
  const swiped = chatOf(['m0', 0], ['m1', 0], ['m2', 0], ['m3', 1]);
  assert.equal(shopState(a, swiped).orders.find(o => o.to === lin.id)!.stage, 'paid');
});

test('商店：购物车不算剧情；提示词按模式生成', () => {
  const { a, lin } = seed();
  const [wrist] = [...shopState(a, chat).items.values()];
  cartAdd(a, wrist!.id, 1, '颜色：白');
  cartAdd(a, wrist!.id, 2, '颜色：白');
  cartAdd(a, wrist!.id, 1, '颜色：黑');
  assert.deepEqual(cartOf(a).map(c => c.qty), [1, 3]);
  const g = buildShopPrompt(a, chat, { mode: 'gift', person: lin.id, charName: '林澈', userName: '小雨', lore: '', recentStory: [] });
  assert.doesNotMatch(g.user, /爱打篮球/); // 设定里的东西不是 {{user}} 亲眼见过的
  assert.match(g.user, /知道的关于 TA 的事/);
  assert.match(g.user, /"for":"/);
  const s = buildShopPrompt(a, chat, { mode: 'search', query: '发夹', charName: '林澈', userName: '小雨', lore: '', recentStory: [] });
  assert.match(s.user, /搜索了「发夹」/);
  assert.match(s.user, /余额 ¥500\.00/);
});

test('人物给 {{user}} 买东西：单独列出，不进 {{user}} 的订单和钱包；按剧情时间送到', () => {
  const { a, lin } = seed();
  const before = walletState(a, chat).available;
  const res = applyProposals(
    a,
    [
      { type: 'shop.gift', origin: 'extracted', actor: lin.id, item: { name: '羊绒围巾', desc: '燕麦色', days: 1 }, note: '天冷了' } as any,
      { type: 'shop.gift', origin: 'npc_initiative', actor: lin.id, item: { name: '羊绒围巾', days: 1 } } as any,
      { type: 'shop.gift', origin: 'npc_initiative', actor: 'user', item: { name: '自己买' } } as any,
      { type: 'shop.gift', origin: 'npc_initiative', actor: 'nobody', item: { name: 'x' } } as any,
    ],
    ctx({ kind: 'reply', requestId: 'g', anchor: { mid: 'm2', swipe: 0 } }),
  );
  assert.deepEqual(res.map(r => r.outcome), ['committed', 'noop', 'rejected', 'rejected']);
  let st = shopState(a, chat);
  assert.equal(st.orders.length, 0);
  assert.equal(st.received.length, 1);
  assert.equal(walletState(a, chat).available, before);
  assert.match(buildInjection(a, chat).text, /林澈给 \{\{user\}\} 买了：羊绒围巾/);
  setClock(a, ctx({ kind: 'reply', requestId: 'c', anchor: { mid: 'm3', swipe: 0 } }), { minutes: M('2026-03-08', '11:00'), source: 'story' });
  st = shopState(a, chat);
  assert.equal(st.received[0]!.stage, 'delivered');
  // 那条回复被换掉：礼物也没了
  assert.equal(shopState(a, chatOf(['m0', 0], ['m1', 0], ['m2', 1])).received.length, 0);
  // 提示词里告诉模型可以送礼
  assert.match(buildUpdatePrompt(a, chat, { mode: 'reply', charName: '林澈', userName: '小雨', lore: '', recentStory: [] }).system, /shop\.gift/);
});

test('提示词：商店不剧透、不夸张；更新规则有人设分寸，示例里没有具体台词', () => {
  const { a } = seed();
  const home = buildShopPrompt(a, chat, { mode: 'home', charName: '林澈', userName: '小雨', lore: '', recentStory: [{ speaker: '林澈', text: '其实我一直喜欢你' }] });
  assert.doesNotMatch(home.user, /一直喜欢你/); // 首页推荐看不到剧情
  assert.match(home.system, /不是旁白/);
  const upd = buildUpdatePrompt(a, chat, { mode: 'reply', charName: '林澈', userName: '小雨', lore: '', recentStory: [] });
  assert.match(upd.system, /人设与分寸/);
  assert.doesNotMatch(upd.system, /奶茶钱|羊绒围巾|学校宿舍/);
  const nums = [...upd.system.matchAll(/^(\d+)\. /gm)].map(m => Number(m[1]));
  assert.deepEqual(nums, nums.map((_, i) => i + 1)); // 编号连续
});
