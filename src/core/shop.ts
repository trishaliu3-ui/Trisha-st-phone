/**
 * 商店：随剧情推荐商品、搜索、购物车、下单、物流、退款、送礼。
 *
 * - 商品由模型按世界观生成（shop.item），跟着剧情分支走。
 * - 下单（shop.order）从钱包扣钱，订单里保存商品快照；物流进度按剧情时间推算，不需要模型。
 * - 送礼：收件人是联系人时，送达后对方会知道（提供给正文和人物回复）。
 * - 购物车、收货地址不算剧情，存在存档的 shop 字段里。
 */
import { SHOP_BASE } from './shop-base.ts';
import { isAnchorActive, isEventEffective, newId, type ChatView } from './archive.ts';
import { normText } from './who.ts';
import { pushEvent, type ApplyContext, type OpResult, type Outcome } from './apply.ts';
import { timeline } from './clock.ts';
import type { Proposal } from './protocol.ts';
import { sameStoryMoney } from './story-money.ts';
import type { Archive, PhoneEvent } from './types.ts';

export interface ShopReview {
  name: string;
  stars: number;
  text: string;
}

export interface ShopItem {
  id: string;
  name: string;
  /** 分 */
  price: number;
  /** 原价（分），有折扣时显示 */
  orig?: number;
  shop: string;
  desc: string;
  image: string;
  category: string;
  tags: string[];
  rating: number;
  sold: number;
  options: { name: string; values: string[] }[];
  /** 标准配送需要几天（可以是小数，0.1 ≈ 同城几小时） */
  days: number;
  reviews: ShopReview[];
  /** 推荐理由（送礼时写为什么适合 TA） */
  reason?: string;
  /** 给谁挑的礼物 */
  for?: string;
  /** 由哪次搜索生成 */
  query?: string;
  /** 搜图用的英文关键词 */
  imgq?: string;
  seq: number;
}

export interface OrderLine {
  item: string;
  name: string;
  price: number;
  qty: number;
  option?: string;
  image?: string;
  shop?: string;
}

export type ShipStage = 'paid' | 'shipped' | 'transit' | 'delivering' | 'delivered';
export const STAGE_LABEL: Record<ShipStage, string> = { paid: '待发货', shipped: '已发货', transit: '运输中', delivering: '派送中', delivered: '已签收' };

export interface Order {
  id: string;
  lines: OrderLine[];
  ship: 'standard' | 'express';
  fee: number;
  total: number;
  /** 收件人：user 或人物 ID */
  to: string;
  note?: string;
  anonymous: boolean;
  address?: string;
  /** 下单时的剧情时间（分钟） */
  at: number;
  /** 送达需要的分钟数 */
  span: number;
  stage: ShipStage;
  /** 每个阶段的时间 */
  steps: { stage: ShipStage; at: number }[];
  refunded?: { amount: number; reason: string; at: number };
  reviews: { item: string; stars: number; text: string }[];
  seq: number;
  /** 正文里写到你买的（确认过的） */
  fromStory?: boolean;
}

export interface CartLine {
  id: string;
  item: string;
  qty: number;
  option?: string;
  picked: boolean;
}

/** 人物给 {{user}} 买的东西：不占用 {{user}} 的订单和钱包，单独列出 */
export interface ReceivedGift {
  id: string;
  from: string;
  name: string;
  desc: string;
  image: string;
  note?: string;
  anonymous: boolean;
  at: number;
  span: number;
  stage: ShipStage;
  steps: { stage: ShipStage; at: number }[];
  seq: number;
}

export interface ShopState {
  items: Map<string, ShopItem>;
  orders: Order[];
  received: ReceivedGift[];
  now: number;
}

export const EXPRESS_FEE = 1200;
const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** 物流阶段：按送达总时长切分 */
function stagesFor(at: number, span: number): { stage: ShipStage; at: number }[] {
  return [
    { stage: 'paid', at },
    { stage: 'shipped', at: at + Math.round(span * 0.15) },
    { stage: 'transit', at: at + Math.round(span * 0.35) },
    { stage: 'delivering', at: at + Math.round(span * 0.85) },
    { stage: 'delivered', at: at + span },
  ];
}

export function spanOf(days: number, ship: 'standard' | 'express'): number {
  const d = Math.max(0.05, days) * (ship === 'express' ? 0.5 : 1);
  return Math.max(60, Math.round(d * 24 * 60));
}

let baseOn = true;
/** 常备商品开关（设置里的“常备商品”） */
export function setShopBase(on: boolean): void {
  baseOn = on;
}

export function shopState(a: Archive, chat: ChatView): ShopState {
  const tl = timeline(a, chat);
  const now = tl.now.minutes;
  const st: ShopState = { items: new Map(baseOn ? SHOP_BASE.map(x => [x.id, x]) : []), orders: [], received: [], now };
  const byId = new Map<string, Order>();
  for (const e of a.events) {
    if (!e.type.startsWith('shop.') || !isEventEffective(a, e, chat)) continue;
    const p = e.payload;
    if (e.type === 'shop.item') {
      st.items.set(String(p.item), {
        id: String(p.item),
        name: String(p.name ?? ''),
        price: num(p.price),
        ...(p.orig ? { orig: num(p.orig) } : {}),
        shop: String(p.shop ?? ''),
        desc: String(p.desc ?? ''),
        image: String(p.image ?? ''),
        category: String(p.category ?? ''),
        tags: (p.tags as string[]) ?? [],
        rating: num(p.rating, 4.8),
        sold: num(p.sold),
        options: (p.options as ShopItem['options']) ?? [],
        days: num(p.days, 2),
        reviews: (p.reviews as ShopReview[]) ?? [],
        ...(p.reason ? { reason: String(p.reason) } : {}),
        ...(p.for ? { for: String(p.for) } : {}),
        ...(p.query ? { query: String(p.query) } : {}),
        ...(p.imgq ? { imgq: String(p.imgq) } : {}),
        seq: e.seq,
      });
    } else if (e.type === 'shop.order') {
      const at = tl.at.get(e.id) ?? now;
      const span = num(p.span, 2880);
      const steps = stagesFor(at, span);
      const o: Order = {
        id: String(p.order),
        lines: (p.lines as OrderLine[]) ?? [],
        ship: p.ship === 'express' ? 'express' : 'standard',
        fee: num(p.fee),
        total: num(p.total),
        to: String(p.to ?? 'user'),
        ...(p.note ? { note: String(p.note) } : {}),
        anonymous: !!p.anonymous,
        ...(p.address ? { address: String(p.address) } : {}),
        at,
        span,
        stage: 'paid',
        steps,
        reviews: [],
        seq: e.seq,
        ...(e.origin === 'extracted' ? { fromStory: true } : {}),
      };
      byId.set(o.id, o);
      st.orders.push(o);
    } else if (e.type === 'shop.gift') {
      const at = tl.at.get(e.id) ?? now;
      const span = num(p.span, 1440);
      st.received.push({
        id: String(p.gift),
        from: e.actor,
        name: String(p.name ?? ''),
        desc: String(p.desc ?? ''),
        image: String(p.image ?? ''),
        ...(p.note ? { note: String(p.note) } : {}),
        anonymous: !!p.anonymous,
        at,
        span,
        stage: 'paid',
        steps: stagesFor(at, span),
        seq: e.seq,
      });
    } else if (e.type === 'shop.refund') {
      const o = byId.get(String(p.order));
      if (o && !o.refunded) o.refunded = { amount: num(p.amount), reason: String(p.reason ?? ''), at: tl.at.get(e.id) ?? now };
    } else if (e.type === 'shop.review') {
      const o = byId.get(String(p.order));
      if (o) o.reviews.push({ item: String(p.item), stars: num(p.stars, 5), text: String(p.text ?? '') });
    }
  }
  for (const o of st.orders) {
    // 退款后物流停在退款那一刻
    const t = o.refunded ? Math.min(now, o.refunded.at) : now;
    o.stage = [...o.steps].reverse().find(s => s.at <= t)?.stage ?? 'paid';
  }
  for (const g of st.received) g.stage = [...g.steps].reverse().find(s => s.at <= now)?.stage ?? 'paid';
  st.orders.sort((x, y) => y.seq - x.seq);
  st.received.sort((x, y) => y.seq - x.seq);
  return st;
}

export function orderLabel(o: Order): string {
  return o.lines.map(l => `${l.name}${l.qty > 1 ? ` ×${l.qty}` : ''}`).join('、');
}

/** 订单状态文字 */
export function orderStatus(o: Order): string {
  if (o.refunded) return o.stage === 'delivered' ? '已退货退款' : '已取消 · 已退款';
  return STAGE_LABEL[o.stage];
}

// ---------- 玩家操作 ----------

const dup = (a: Archive, opId: string): OpResult | null => (a.ops[opId] ? { ok: true, eventId: a.ops[opId]!, duplicate: true } : null);

export function userOrder(
  a: Archive,
  ctx: ApplyContext,
  opId: string,
  input: { lines: { item: string; qty: number; option?: string }[]; ship: 'standard' | 'express'; to: string; note?: string; anonymous?: boolean; address?: string },
  available: number,
): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const st = shopState(a, ctx.chat);
  if (!input.lines.length) return { ok: false, reason: '没有选择商品' };
  if (input.to !== 'user' && (!a.people[input.to] || a.people[input.to]!.status)) return { ok: false, reason: '收件人不存在或联系不上' };
  const lines: OrderLine[] = [];
  let days = 0;
  for (const l of input.lines) {
    const it = st.items.get(l.item);
    if (!it) return { ok: false, reason: '有商品已经下架了' };
    const qty = Math.max(1, Math.min(99, Math.round(l.qty)));
    lines.push({ item: it.id, name: it.name, price: it.price, qty, ...(l.option ? { option: l.option.slice(0, 40) } : {}), ...(it.image ? { image: it.image } : {}), shop: it.shop });
    days = Math.max(days, it.days);
  }
  const fee = input.ship === 'express' ? EXPRESS_FEE : 0;
  const total = lines.reduce((n, l) => n + l.price * l.qty, 0) + fee;
  if (total > available) return { ok: false, reason: '钱包余额不足' };
  const e = pushEvent(a, ctx, {
    type: 'shop.order',
    origin: 'user',
    actor: 'user',
    payload: {
      order: newId('od'),
      lines,
      ship: input.ship,
      fee,
      total,
      to: input.to,
      span: spanOf(days, input.ship),
      ...(input.note?.trim() ? { note: input.note.trim().slice(0, 100) } : {}),
      ...(input.anonymous ? { anonymous: true } : {}),
      ...(input.address?.trim() ? { address: input.address.trim().slice(0, 80) } : {}),
    },
    opId,
  });
  return { ok: true, eventId: e.id, duplicate: false };
}

export function userRefund(a: Archive, ctx: ApplyContext, opId: string, orderId: string, reason: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const o = shopState(a, ctx.chat).orders.find(x => x.id === orderId);
  if (!o) return { ok: false, reason: '订单不存在' };
  if (o.refunded) return { ok: false, reason: '已经退款了' };
  // 已送出的礼物不能退
  if (o.to !== 'user' && o.stage === 'delivered') return { ok: false, reason: '礼物已经送到对方手里了，不能退' };
  const e = pushEvent(a, ctx, { type: 'shop.refund', origin: 'user', actor: 'user', payload: { order: orderId, amount: o.total, reason: reason.trim().slice(0, 60) || '不想要了' }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

export function userReview(a: Archive, ctx: ApplyContext, opId: string, orderId: string, item: string, stars: number, text: string): OpResult {
  const d = dup(a, opId);
  if (d) return d;
  const o = shopState(a, ctx.chat).orders.find(x => x.id === orderId);
  if (!o || o.stage !== 'delivered' || o.refunded) return { ok: false, reason: '签收后才能评价' };
  if (o.reviews.some(r => r.item === item)) return { ok: false, reason: '已经评价过了' };
  const e = pushEvent(a, ctx, { type: 'shop.review', origin: 'user', actor: 'user', payload: { order: orderId, item, stars: Math.max(1, Math.min(5, Math.round(stars))), text: text.trim().slice(0, 200) }, opId });
  return { ok: true, eventId: e.id, duplicate: false };
}

// ---------- 购物车（不算剧情） ----------

export function cartOf(a: Archive): CartLine[] {
  a.shop ??= { cart: [], notified: [] };
  return a.shop.cart;
}

export function cartAdd(a: Archive, item: string, qty: number, option?: string): void {
  const cart = cartOf(a);
  const same = cart.find(c => c.item === item && (c.option ?? '') === (option ?? ''));
  if (same) same.qty = Math.min(99, same.qty + qty);
  else cart.unshift({ id: newId('ct'), item, qty: Math.max(1, Math.min(99, qty)), ...(option ? { option } : {}), picked: true });
}

// ---------- 模型提议 ----------

export function applyShop(a: Archive, p: Proposal, ctx: ApplyContext, counts: Record<string, number>, resolvePerson?: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  const type = String(p.type);
  if (type === 'shop.gift') return applyGift(a, p, ctx, counts, resolvePerson);
  if (type === 'shop.order') return applyStoryOrder(a, p, ctx, counts, resolvePerson);
  if (type !== 'shop.item') return { outcome: 'rejected', reason: `不支持的商店操作「${type}」` };
  counts[type] = (counts[type] ?? 0) + 1;
  if (counts[type]! > 20) return { outcome: 'rejected', reason: '超过本轮数量上限' };
  const q = (p as any).item ?? {};
  const name = String(q.name ?? '').trim().slice(0, 60);
  const price = Math.round(num(q.price) * 100);
  if (!name || !(price > 0) || price > 1e10) return { outcome: 'rejected', reason: '商品缺少名称或价格' };
  const orig = Math.round(num(q.orig) * 100);
  const forP = q.for && a.people[String(q.for)] ? String(q.for) : undefined;
  const e = pushEvent(a, ctx, {
    type: 'shop.item',
    origin: 'npc_initiative',
    actor: 'system',
    payload: {
      item: newId('it'),
      name,
      price,
      ...(orig > price ? { orig } : {}),
      shop: String(q.shop ?? '').slice(0, 30),
      desc: String(q.desc ?? '').slice(0, 300),
      image: String(q.image ?? '').slice(0, 160),
      category: String(q.category ?? '').slice(0, 12),
      tags: Array.isArray(q.tags) ? q.tags.slice(0, 5).map((t: unknown) => String(t).slice(0, 12)) : [],
      rating: Math.max(1, Math.min(5, Math.round(num(q.rating, 4.8) * 10) / 10)),
      sold: Math.max(0, Math.round(num(q.sold))),
      options: Array.isArray(q.options)
        ? q.options.slice(0, 3).map((o: any) => ({ name: String(o?.name ?? '').slice(0, 10), values: (Array.isArray(o?.values) ? o.values : []).slice(0, 8).map((v: unknown) => String(v).slice(0, 20)) })).filter((o: any) => o.name && o.values.length)
        : [],
      days: Math.max(0.05, Math.min(30, num(q.days, 2))),
      reviews: Array.isArray(q.reviews) ? q.reviews.slice(0, 4).map((r: any) => ({ name: String(r?.name ?? '匿名买家').slice(0, 20), stars: Math.max(1, Math.min(5, Math.round(num(r?.stars, 5)))), text: String(r?.text ?? '').slice(0, 160) })) : [],
      ...(q.reason ? { reason: String(q.reason).slice(0, 100) } : {}),
      ...(forP ? { for: forP } : {}),
      ...(q.query ? { query: String(q.query).slice(0, 30) } : {}),
      ...(q.imgq ? { imgq: String(q.imgq).replace(/[^\w\s-]/g, ' ').trim().slice(0, 60) } : {}),
    },
  });
  return { outcome: 'committed', eventId: e.id };
}

/** 给模型看：送出的礼物和自己的订单 */
export function describeOrder(a: Archive, o: Order, who: (id: string) => string, now: number): string {
  const what = orderLabel(o);
  const status = orderStatus(o);
  if (o.to === 'user') return `{{user}} 在网上买了：${what}（${status}）`;
  const left = o.stage === 'delivered' ? '' : `，预计 ${Math.max(1, Math.ceil((o.at + o.span - now) / 60))} 小时后送到`;
  return `{{user}} ${o.anonymous ? '匿名' : ''}给 ${who(o.to)} 买了礼物：${what}${o.note ? `，附言“${o.note}”` : ''}（${status}${o.refunded ? '' : left}）${o.anonymous ? '。对方不知道是谁送的' : ''}`;
}

export const SHOP_TYPES = ['shop.item', 'shop.order', 'shop.refund', 'shop.review', 'shop.gift'];

export function isShopEvent(e: PhoneEvent): boolean {
  return SHOP_TYPES.includes(e.type);
}

/** 人物给 {{user}} 买东西：正文里提到的（extracted），或人物主动（npc_initiative） */
function applyGift(a: Archive, p: Proposal, ctx: ApplyContext, counts: Record<string, number>, resolvePerson?: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  counts['shop.gift'] = (counts['shop.gift'] ?? 0) + 1;
  if (counts['shop.gift']! > 2) return { outcome: 'rejected', reason: '一次最多两份礼物' };
  if (p.actor === 'user') return { outcome: 'rejected', reason: '玩家自己买东西请在商店里下单' };
  const actor = resolvePerson ? resolvePerson(p.actor) : p.actor && a.people[p.actor] ? p.actor : undefined;
  if (!actor || actor === 'failed' || !a.people[actor]) return { outcome: 'rejected', reason: '送礼的人不存在' };
  if (a.people[actor]!.status) return { outcome: 'rejected', reason: '这个人已经不能用手机了' };
  if (a.contacts[actor]?.blocked) return { outcome: 'rejected', reason: '已被拉黑' };
  const st = shopState(a, ctx.chat);
  // 买的是好物里的实物（{{user}} 分享过来的那件）：按 ID 用它的名字、样子、发货时间
  const real = (p as any).item?.ref ? st.items.get(String((p as any).item.ref)) : undefined;
  const q = real ? { name: real.name, desc: real.desc, image: real.image, days: real.days, ...(p as any).item } : ((p as any).item ?? {});
  if (real) q.name = real.name;
  const name = String(q.name ?? '').trim().slice(0, 60);
  if (!name) return { outcome: 'rejected', reason: '礼物缺少名称' };
  // 同一个人同名的礼物还在路上：视为重复
  if (st.received.some(g => g.from === actor && g.name === name && g.stage !== 'delivered')) return { outcome: 'noop', reason: '这份礼物已经在路上了' };
  // 正文过几楼又提到这份礼物（“他送的围巾到了”）：已经从正文记过就不再记一份
  if (p.origin === 'extracted' && a.events.some(x => x.type === 'shop.gift' && x.origin === 'extracted' && x.actor === actor && x.status !== 'rejected' && normText(String(x.payload.name ?? '')) === normText(name) && isAnchorActive(x.source.anchor, ctx.chat))) return { outcome: 'noop', reason: '这份礼物已经记过了' };
  const days = Math.max(0.05, Math.min(30, num(q.days, 1)));
  const e = pushEvent(a, ctx, {
    type: 'shop.gift',
    origin: p.origin === 'extracted' ? 'extracted' : 'npc_initiative',
    actor,
    payload: {
      gift: newId('gf'),
      to: 'user',
      name,
      desc: String(q.desc ?? '').slice(0, 200),
      image: String(q.image ?? '').slice(0, 160),
      ...(real ? { item: real.id } : {}),
      ...(p.note ? { note: String(p.note).slice(0, 100) } : {}),
      ...((p as any).anonymous ? { anonymous: true } : {}),
      span: Math.max(30, Math.round(days * 24 * 60)),
    },
  });
  return { outcome: 'committed', eventId: e.id };
}

/** 给模型看：人物送给 {{user}} 的东西 */
export function describeGift(g: ReceivedGift, who: (id: string) => string, now: number): string {
  const status = g.stage === 'delivered' ? '已经送到 {{user}} 手里' : `${STAGE_LABEL[g.stage]}，预计 ${Math.max(1, Math.ceil((g.at + g.span - now) / 60))} 小时后送到`;
  return `${who(g.from)}${g.anonymous ? '（匿名）' : ''}给 {{user}} 买了：${g.name}${g.note ? `，附言“${g.note}”` : ''}（${status}）${g.anonymous ? '。{{user}} 不知道是谁送的' : ''}`;
}

/**
 * 正文里写到 {{user}} 买了东西（网购、下单、给谁买了礼物）：记成待确认的订单。
 * 你在好物或通知中心里点“记上”才从钱包扣钱、开始走物流；正文没写价钱的，确认时填。
 */
function applyStoryOrder(a: Archive, p: Proposal, ctx: ApplyContext, counts: Record<string, number>, resolvePerson?: (k: string | undefined) => string | undefined | 'failed'): { outcome: Outcome; eventId?: string; reason?: string } {
  if (p.actor !== 'user' || p.origin !== 'extracted' || ctx.source.kind !== 'reply') return { outcome: 'rejected', reason: '订单只记正文里明确写到的、你自己买的东西（在好物里下单的不用记）' };
  counts['shop.order'] = (counts['shop.order'] ?? 0) + 1;
  if (counts['shop.order']! > 3) return { outcome: 'rejected', reason: '一次最多记三笔' };
  const q = (p as any).item ?? {};
  const real = q.ref ? shopState(a, ctx.chat).items.get(String(q.ref)) : undefined;
  const name = String(real?.name ?? q.name ?? '').trim().slice(0, 60);
  if (!name) return { outcome: 'rejected', reason: '不清楚买的是什么' };
  const qty = Math.max(1, Math.min(99, Math.round(num(q.qty ?? (p as any).qty, 1))));
  const price = real ? real.price : Math.max(0, Math.round(num(q.price) * 100));
  if (price > 1e10) return { outcome: 'rejected', reason: '金额不对' };
  let to = 'user';
  if ((p as any).to && (p as any).to !== 'user') {
    const pid = resolvePerson ? resolvePerson(String((p as any).to)) : a.people[String((p as any).to)] ? String((p as any).to) : undefined;
    if (!pid || pid === 'failed' || !a.people[pid]) return { outcome: 'rejected', reason: '收件人不存在' };
    to = pid;
  }
  const total = price * qty;
  if (sameStoryMoney(a, ctx.chat, { type: 'shop.order', actor: 'user', to: name, amount: total }, ctx.now)) return { outcome: 'noop', reason: '这笔已经记过了' };
  const days = Math.max(0.05, Math.min(30, num(real?.days ?? q.days, 2)));
  const e = pushEvent(a, ctx, {
    type: 'shop.order',
    origin: 'extracted',
    actor: 'user',
    payload: {
      order: newId('od'),
      payee: name,
      lines: [{ item: real?.id ?? '', name, price, qty, ...(real?.image || q.image ? { image: String(real?.image ?? q.image).slice(0, 160) } : {}), ...(real?.shop || q.shop ? { shop: String(real?.shop ?? q.shop).slice(0, 30) } : {}) }],
      ship: 'standard',
      fee: 0,
      total,
      to,
      span: spanOf(days, 'standard'),
      ...((p as any).note ? { note: String((p as any).note).slice(0, 100) } : {}),
    },
    status: 'needs_info',
    reason: price ? '正文里写到你买了这个，确认后从钱包扣款' : '正文里写到你买了这个，没写价钱：填上价钱再确认',
  });
  return { outcome: 'needs_info', eventId: e.id, reason: e.reason ?? '' };
}
