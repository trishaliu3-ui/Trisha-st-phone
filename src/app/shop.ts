/** 好物：商品、购物车、下单、物流、退款、评价，以及手动记账（PhoneApp 的方法，按功能拆出来；在 app.ts 里合并回去） */
import { type OpResult } from '../core/apply.ts';
import { newId } from '../core/archive.ts';
import * as host from '../host/st.ts';
import { storyNow } from '../core/clock.ts';
import { cartAdd, cartOf, describeOrder, shopState, userOrder, userRefund, userReview, type ShopState } from '../core/shop.ts';
import { buildShopPrompt, type ShopMode } from '../core/shop-prompt.ts';
import { mailPartyName, mailState } from '../core/mail.ts';
import { callState } from '../core/calls.ts';
import { parseAmount, walletState } from '../core/social.ts';
import type { PhoneApp } from '../app.ts';
import { scopeKeyOf } from '../app.ts';

export const shopMethods = {
  shop(this: PhoneApp): ShopState {
    return shopState(this.state!, host.chatView());
  },

  shopBusyKey(this: PhoneApp, mode: ShopMode, target = ''): string {
    return `shop:${mode}:${target}`;
  },

  async shopGenerate(this: PhoneApp, mode: ShopMode, opts: { query?: string; person?: string; category?: string } = {}): Promise<void> {
    if (!this.coord) return;
    const key = this.shopBusyKey(mode, opts.query ?? opts.person ?? opts.category ?? '');
    if (this.shopBusy.has(key)) return;
    this.shopBusy.add(key);
    this.setStatus({ kind: 'busy', text: '商店加载中…' });
    const { user, char } = host.names();
    const chat: any[] = host.ctx().chat ?? [];
    const input = { mode, charName: char, userName: user, lore: host.loreExcerpt(), memory: this.memory(), recentStory: host.recentStory(chat.length), ...opts };
    const res = await this.coord.submit({
      input: { mode: 'phone_reply', charName: char, userName: user, lore: '', recentStory: [] },
      source: { kind: 'refresh', requestId: newId('rq'), anchor: host.opsAnchor() },
      prompt: (a, c) => buildShopPrompt(a, c, input),
      key,
      feature: 'shop',
    });
    this.shopBusy.delete(key);
    this.report(res, '商店');
  },

  cartAdd(this: PhoneApp, item: string, qty: number, option?: string) {
    return this.local(d => cartAdd(d, item, qty, option));
  },

  cartUpdate(this: PhoneApp, lineId: string, patch: { qty?: number; picked?: boolean; remove?: boolean }) {
    return this.local(d => {
      const cart = cartOf(d);
      const i = cart.findIndex(c => c.id === lineId);
      if (i < 0) return;
      if (patch.remove) cart.splice(i, 1);
      else {
        if (patch.qty !== undefined) cart[i]!.qty = Math.max(1, Math.min(99, patch.qty));
        if (patch.picked !== undefined) cart[i]!.picked = patch.picked;
      }
    });
  },

  setShopAddress(this: PhoneApp, address: string) {
    return this.local(d => {
      cartOf(d);
      d.shop!.address = address.trim().slice(0, 80);
    });
  },

  addSearchHistory(this: PhoneApp, q: string) {
    return this.local(d => {
      cartOf(d);
      d.shop!.history = [q, ...(d.shop!.history ?? []).filter(x => x !== q)].slice(0, 12);
    });
  },

  setShopImage(this: PhoneApp, itemId: string, v: { asset: string; credit: string; n: number } | null) {
    return this.local(d => {
      cartOf(d);
      d.shop!.images ??= {};
      if (v) d.shop!.images[itemId] = v;
      else delete d.shop!.images[itemId];
    });
  },

  clearSearchHistory(this: PhoneApp) {
    return this.local(d => {
      cartOf(d);
      d.shop!.history = [];
    });
  },

  async shopOrder(this: PhoneApp, input: Parameters<typeof userOrder>[3], cartLines: string[] = []): Promise<OpResult> {
    const r = await this.op((d, c) => {
      const res = userOrder(d, c, newId('op'), input, walletState(d, c.chat).available);
      if (res.ok && cartLines.length) d.shop!.cart = cartOf(d).filter(x => !cartLines.includes(x.id));
      return res;
    });
    return r;
  },

  shopRefund(this: PhoneApp, orderId: string, reason: string) {
    return this.op((d, c) => userRefund(d, c, newId('op'), orderId, reason));
  },

  shopReview(this: PhoneApp, orderId: string, item: string, stars: number, text: string) {
    return this.op((d, c) => userReview(d, c, newId('op'), orderId, item, stars, text));
  },

  scheduleDeliveryCheck(this: PhoneApp): void {
    if (this.deliveryTimer || !this.state) return;
    this.deliveryTimer = setTimeout(() => {
      this.deliveryTimer = undefined;
      void this.checkDeliveries();
    }, 300);
  },

  /** 礼物按剧情时间送到后：请收礼人回应一次（按回复方式） */
  async checkDeliveries(this: PhoneApp): Promise<void> {
    const s = this.state;
    if (!s || !this.store) return;
    if (callState(s, host.chatView()).expired.some(r => !this.ringTried.has(r.ringId))) return void (await this.expireRings());
    const st = shopState(s, host.chatView());
    const done = new Set(s.shop?.notified ?? []);
    const fresh = st.orders.filter(o => o.to !== 'user' && o.stage === 'delivered' && !o.refunded && !done.has(o.id) && this.state!.people[o.to] && st.now - (o.at + o.span) < 3 * 1440);
    // 你写的信送到了：请收信人回应（按回复方式）；别人的信送到了：提醒
    const ms = mailState(s, host.chatView());
    const mailOut = ms.mails.filter(m => m.from === 'user' && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440 && s.people[m.to]);
    const mailExt = ms.mails.filter(m => m.from === 'user' && m.to === 'ext' && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440);
    const mailIn = ms.mails.filter(m => m.to === 'user' && m.delivered && !done.has(m.id) && ms.now - m.arrive < 3 * 1440);
    // 别人送你的东西到了：提醒一下
    const got = st.received.filter(g => g.stage === 'delivered' && !done.has(g.id) && st.now - (g.at + g.span) < 3 * 1440);
    if (!fresh.length && !got.length && !mailOut.length && !mailIn.length && !mailExt.length) return;
    await this.local(d => {
      cartOf(d);
      d.shop!.notified = [...new Set([...d.shop!.notified, ...fresh.map(o => o.id), ...got.map(g => g.id), ...mailOut.map(m => m.id), ...mailIn.map(m => m.id), ...mailExt.map(m => m.id)])].slice(-300);
    });
    // 自己点刷新收来的外部邮件不再另外提醒；人物的信和外部回信才提醒
    const tell = mailIn.filter(m => m.from !== 'ext' || m.replyTo);
    if (tell.length) this.setStatus({ kind: 'info', text: `收到 ${tell.length === 1 ? `${mailPartyName(tell[0]!, 'from', id => s.people[id]?.name ?? '有人')}的${tell[0]!.style === 'email' ? '邮件' : '信'}` : `${tell.length} 封信`}，在“信笺”里看看` });
    for (const m of mailExt) setTimeout(() => void this.extMailReply(m), Math.max(1, this.settings.replyDelay || 6) * 1000);
    for (const m of mailOut) {
      const scope = { personId: m.to };
      const mode = this.replyModeOf(scope);
      if (mode === 'story') continue;
      if (mode === 'manual') {
        this.awaiting.set(scopeKeyOf(scope), scope);
        continue;
      }
      !this.settings.airplane && setTimeout(() => void this.requestReply(scope, { mailArrived: { id: m.eventId, style: m.style, text: `${m.subject ? `主题：${m.subject}\n` : ''}${m.body}` } }), Math.max(1, this.settings.replyDelay || 6) * 1000);
    }
    if (got.length) this.setStatus({ kind: 'info', text: got.length === 1 ? `${got[0]!.anonymous ? '有人' : (s.people[got[0]!.from]?.name ?? '有人')}送你的「${got[0]!.name}」到了，去“好物” → 订单 → 收到的礼物 看看` : `${got.length} 份别人送你的礼物到了` });
    if (!fresh.length) return;
    for (const o of fresh) {
      const scope = { personId: o.to };
      const mode = this.replyModeOf(scope);
      if (mode === 'story') continue;
      if (mode === 'manual') {
        this.awaiting.set(scopeKeyOf(scope), scope);
        continue;
      }
      const text = describeOrder(s, o, id => s.people[id]?.name ?? '', st.now);
      !this.settings.airplane && setTimeout(() => void this.requestReply(scope, { giftArrived: text }), Math.max(1, this.settings.replyDelay || 6) * 1000);
    }
    this.setStatus({ kind: 'info', text: `${fresh.length} 份礼物已送达` });
  },

  async addBill(this: PhoneApp, amountText: string, kind: 'out' | 'in', cat: string, note: string, alsoWallet: boolean): Promise<OpResult> {
    const cents = parseAmount(amountText);
    if (cents === null) return { ok: false, reason: '金额格式不对，例如 12.5' };
    const amount = kind === 'out' ? -cents : cents;
    if (alsoWallet) {
      const r = await this.adjustWallet(`${amount < 0 ? '-' : ''}${(cents / 100).toFixed(2)}`, `记账·${note.trim() || cat}`);
      if (!r.ok) return r;
    }
    const at = this.state ? storyNow(this.state, host.chatView()).minutes : Math.floor(Date.now() / 60000);
    return this.op(d => {
      d.bills ??= { items: [] };
      d.bills.items.unshift({ id: newId('bl'), amount, cat, note: note.trim().slice(0, 40), at, ...(alsoWallet ? { wallet: true } : {}) });
      d.bills.items = d.bills.items.slice(0, 2000);
      return { ok: true, eventId: 'bill', duplicate: false };
    });
  },

  removeBill(this: PhoneApp, id: string): Promise<OpResult> {
    return this.opUndoable('删除了一笔账', d => {
      if (d.bills) d.bills.items = d.bills.items.filter(b => b.id !== id);
      return { ok: true, eventId: 'bill', duplicate: false };
    });
  },

  setBudget(this: PhoneApp, text: string): Promise<OpResult> {
    return this.op(d => {
      d.bills ??= { items: [] };
      const c = text.trim() ? parseAmount(text) : null;
      if (text.trim() && c === null) return { ok: false, reason: '金额格式不对' };
      if (c) d.bills.budget = c;
      else delete d.bills.budget;
      return { ok: true, eventId: 'bill', duplicate: false };
    });
  },
};

export type ShopMethods = typeof shopMethods;
