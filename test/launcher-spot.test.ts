// 3.6c 收起后小图标的位置：不挡输入框、不和别的浮动按钮叠、键盘弹起时留在看得见的地方
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launcherSpot, looksLikeFloatingButton, type Box } from '../src/core/launcher-spot.ts';

const S = 46;
const overlap = (p: { x: number; y: number }, b: Box) => p.x < b.x + b.w && b.x < p.x + S && p.y < b.y + b.h && b.y < p.y + S;

test('没东西挡着：就在你放的地方', () => {
  assert.deepEqual(launcherSpot({ x: 100, y: 200 }, S, { w: 1400, h: 900 }, []), { x: 100, y: 200, moved: false });
});

test('窗口缩小、转横屏：放回看得见的区域', () => {
  const r = launcherSpot({ x: 1300, y: 800 }, S, { w: 800, h: 400 }, []);
  assert.deepEqual(r, { x: 800 - S - 8, y: 400 - S - 8, moved: true });
});

test('键盘弹起（看得见的区域变矮）：往上挪到键盘上面', () => {
  const r = launcherSpot({ x: 300, y: 700 }, S, { w: 390, h: 420 }, []);
  assert.ok(r.y + S <= 420 - 8);
  assert.equal(r.x, 300);
});

test('挡着酒馆的输入框和发送按钮：挪到输入栏上面，挪得最少', () => {
  const form: Box = { x: 0, y: 820, w: 1400, h: 80 };
  const r = launcherSpot({ x: 1334, y: 834 }, S, { w: 1400, h: 900 }, [form]);
  assert.equal(r.moved, true);
  assert.ok(!overlap(r, form));
  assert.equal(r.x, 1334);
  assert.ok(r.y < 820 - S);
  assert.ok(820 - S - r.y < 12);
});

test('和别的浮动按钮叠着：挪开；往上又碰到另一个按钮时再挪一步', () => {
  const other: Box = { x: 1320, y: 700, w: 50, h: 50 };
  const r1 = launcherSpot({ x: 1330, y: 710 }, S, { w: 1400, h: 900 }, [other]);
  assert.ok(!overlap(r1, other));
  // 右下角一列按钮 + 底部输入栏
  const stack: Box[] = [{ x: 0, y: 820, w: 1400, h: 80 }, { x: 1330, y: 760, w: 50, h: 50 }, { x: 1330, y: 700, w: 50, h: 50 }];
  const r2 = launcherSpot({ x: 1334, y: 834 }, S, { w: 1400, h: 900 }, stack);
  for (const b of stack) assert.ok(!overlap(r2, b), JSON.stringify({ r2, b }));
});

test('到处是按钮、实在没地方：留在看得见的区域里，不跑出屏幕', () => {
  const all: Box[] = [{ x: 0, y: 0, w: 200, h: 200 }];
  const r = launcherSpot({ x: 50, y: 50 }, S, { w: 200, h: 200 }, all);
  assert.ok(r.x >= 8 && r.y >= 8 && r.x + S <= 200 && r.y + S <= 200);
});

test('别的浮动按钮：固定在屏幕上、小小一块、看得见', () => {
  const st = { position: 'fixed', display: 'block', visibility: 'visible', opacity: '1' };
  assert.equal(looksLikeFloatingButton({ x: 0, y: 0, w: 48, h: 48 }, st), true);
  assert.equal(looksLikeFloatingButton({ x: 0, y: 0, w: 400, h: 48 }, st), false);
  assert.equal(looksLikeFloatingButton({ x: 0, y: 0, w: 48, h: 48 }, { ...st, position: 'absolute' }), false);
  assert.equal(looksLikeFloatingButton({ x: 0, y: 0, w: 48, h: 48 }, { ...st, display: 'none' }), false);
  assert.equal(looksLikeFloatingButton({ x: 0, y: 0, w: 48, h: 48 }, { ...st, opacity: '0' }), false);
});

test('合上的小折叠屏是竖长条（3.7）：按宽高算，躲开输入栏时整条都在输入栏上面、不出屏幕', () => {
  const size = { w: 56, h: 88 };
  const bar: Box = { x: 0, y: 820, w: 1400, h: 80 };
  const r = launcherSpot({ x: 1300, y: 800 }, size, { w: 1400, h: 900 }, [bar]);
  assert.ok(r.y + size.h <= bar.y, JSON.stringify(r));
  const edge = launcherSpot({ x: 1390, y: 890 }, size, { w: 1400, h: 900 }, []);
  assert.ok(edge.x + size.w <= 1400 - 8 && edge.y + size.h <= 900 - 8, JSON.stringify(edge));
});
