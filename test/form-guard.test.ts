// 任务 3.2：美化主题用 !important 改输入框颜色时，判断看不看得清
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, effectiveBg, parseColor, sampleContrast, unreadableCount } from '../src/core/form-guard.ts';

test('解析浏览器给的颜色', () => {
  assert.deepEqual(parseColor('rgb(255, 255, 255)'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor('rgba(0, 0, 0, 0.3)'), { r: 0, g: 0, b: 0, a: 0.3 });
  assert.deepEqual(parseColor('rgb(10 20 30 / 50%)'), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.equal(parseColor('transparent')!.a, 0);
  assert.equal(parseColor('color(srgb 1 1 1)'), null);
  assert.equal(parseColor(''), null);
});

test('叠出实际底色：透明的往外找，半透明的叠上去，碰到图片不判断', () => {
  const bg = effectiveBg(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.5)', 'rgb(255, 255, 255)']);
  assert.ok(bg && Math.abs(bg.r - 127.5) < 0.01);
  assert.equal(effectiveBg(['rgba(0, 0, 0, 0)', 'image', 'rgb(0, 0, 0)']), null);
  // 一路透明到底：当作白底（酒馆页面）
  assert.equal(effectiveBg(['rgba(0, 0, 0, 0)'])!.r, 255);
  // 不透明的一层挡住后面的图片
  assert.equal(effectiveBg(['rgb(28, 28, 30)', 'image'])!.r, 28);
});

test('对比度', () => {
  const w = parseColor('#fff')!;
  const k = parseColor('#000')!;
  assert.ok(Math.abs(contrast(w, k) - 21) < 0.01);
  assert.equal(contrast(w, w), 1);
});

test('白底浅字看不清，主题正常配色看得清', () => {
  // 深色手机：字是浅色 #f2f2f7，美化主题把底色强制成白色
  const bad = { color: 'rgb(242, 242, 247)', layers: ['rgb(255, 255, 255)'] };
  // 正常：深色卡片底 + 浅字
  const good = { color: 'rgb(242, 242, 247)', layers: ['rgb(28, 28, 30)'] };
  // 透明输入框，往外是深色屏幕
  const goodClear = { color: 'rgb(242, 242, 247)', layers: ['rgba(0, 0, 0, 0)', 'rgb(0, 0, 0)'] };
  // 壁纸上的透明框：不判断
  const unknown = { color: 'rgb(242, 242, 247)', layers: ['rgba(0, 0, 0, 0)', 'image'] };
  assert.ok(sampleContrast(bad)! < 1.2);
  assert.ok(sampleContrast(good)! > 10);
  assert.equal(sampleContrast(unknown), null);
  assert.equal(unreadableCount([good, goodClear, unknown]), 0);
  assert.equal(unreadableCount([good, bad, unknown]), 1);
});
