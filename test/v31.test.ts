import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultProfile, extraSystem, STYLE_GUIDE } from '../src/core/prompt-extra.ts';
import { addBaseMails, MAIL_BASE } from '../src/core/mail-base.ts';
import { setShopBase, shopState } from '../src/core/shop.ts';
import { SHOP_BASE } from '../src/core/shop-base.ts';
import { createArchive } from '../src/core/archive.ts';
import { mailState } from '../src/core/mail.ts';

const chat = { messages: [] } as any;

test('默认写法：贴人设、不 OOC、不超雄、逻辑正确排在最前面', () => {
  const i = ['贴人设', 'OOC', '不超雄', '逻辑正确', '像真人'].map(k => STYLE_GUIDE.indexOf(k));
  assert.ok(i.every((x, k) => x >= 0 && (k === 0 || x > i[k - 1]!)), String(i));
  const p = defaultProfile();
  assert.equal(p.guideText, '');
  assert.ok(extraSystem({ styleGuide: true, guideText: '只用短句', preset: [], extra: '', extraFeature: '', feature: 'update' }).includes('只用短句'));
  assert.ok(!extraSystem({ styleGuide: true, guideText: '只用短句', preset: [], extra: '', extraFeature: '', feature: 'update' }).includes('贴人设'));
});

test('好物常备商品：默认有，可以关', () => {
  const a = createArchive('t') as any;
  const view = { messages: [], index: new Map(), swipes: new Map() } as any;
  try {
    setShopBase(true);
    assert.equal(shopState(a, view).items.size, SHOP_BASE.length);
    setShopBase(false);
    assert.equal(shopState(a, view).items.size, 0);
  } finally {
    setShopBase(true);
  }
  assert.ok(SHOP_BASE.every(x => x.price > 0 && x.name && x.imgq));
});

test('日常邮件模板：不重复、不涉及人物', () => {
  const a = createArchive('t') as any;
  const ctx = { chat, source: { kind: 'user', requestId: 'r', anchor: null }, now: Date.now() } as any;
  const n = addBaseMails(a, ctx, 3, () => 0);
  assert.equal(n, 3);
  const subjects = a.events.map((e: any) => e.payload.subject);
  assert.equal(new Set(subjects).size, 3);
  addBaseMails(a, ctx, 3, () => 0);
  assert.equal(new Set(a.events.map((e: any) => e.payload.subject)).size, 6);
  assert.ok(MAIL_BASE.length >= 8);
});
