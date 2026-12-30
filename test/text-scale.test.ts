// 5.4 字号可调：构建时把写死的 px 字号换成跟着 --sp-ts 走
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scaleFontSizes, textScaleOf, textSizeLabel, TEXT_SIZES } from '../src/core/text-scale.ts';

test('字号档位：没设、写错都按标准', () => {
  assert.equal(textScaleOf(undefined), 1);
  assert.equal(textScaleOf('m'), 1);
  assert.equal(textScaleOf('huge'), 1);
  assert.ok(textScaleOf('s') < 1 && textScaleOf('l') > 1 && textScaleOf('xl') > textScaleOf('l'));
  assert.equal(textSizeLabel('xl'), '特大');
  assert.equal(textSizeLabel(null), '标准');
  assert.deepEqual(TEXT_SIZES.map(x => x.value), ['s', 'm', 'l', 'xl']);
});

test('写死的 px 字号换成 calc，压缩过的写法也认', () => {
  assert.equal(scaleFontSizes('.a { color: red; font-size: 13px; }'), '.a { color: red; font-size:calc(13px * var(--sp-ts, 1)); }');
  assert.equal(scaleFontSizes('.a{font-size:9.5px}'), '.a{font-size:calc(9.5px * var(--sp-ts, 1))}');
  assert.equal(scaleFontSizes('.a{font-size:.5px}'), '.a{font-size:calc(.5px * var(--sp-ts, 1))}');
  assert.equal(scaleFontSizes('.a{font-size:12px!important}'), '.a{font-size:calc(12px * var(--sp-ts, 1))!important}');
  // 媒体查询里面的规则也换
  assert.equal(scaleFontSizes('@media (max-width: 500px){.a{font-size:14px}}'), '@media (max-width: 500px){.a{font-size:calc(14px * var(--sp-ts, 1))}}');
});

test('气泡字号跟着一起乘；别的变量、em、calc 不动', () => {
  assert.equal(scaleFontSizes('.b{font-size:var(--sp-bubble-fs)}'), '.b{font-size:calc(var(--sp-bubble-fs) * var(--sp-ts, 1))}');
  const keep = '.r{font-size:var(--rd-fs)}.q{font-size:var(--sq-fs, 14px)}.c{font-size:calc(13px * var(--sp-cs))}.e{font-size:1.3em}.z{font-size:0}';
  assert.equal(scaleFontSizes(keep), keep);
});

test('写了 px 行高的角标不动（字放大会撑出去），font 简写不动', () => {
  const badge = '.u{min-width:20px;height:20px;font-size:12px;line-height:20px}';
  assert.equal(scaleFontSizes(badge), badge);
  const short = '.b{font:600 11px/18px sans-serif}';
  assert.equal(scaleFontSizes(short), short);
  // 行高是倍数的照样换
  assert.match(scaleFontSizes('.p{font-size:15px;line-height:1.5}'), /calc\(15px/);
});
