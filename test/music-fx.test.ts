// 4b.2 音乐特效：律动条、封面轻跳、歌词逐行亮起、飘音符的纯计算
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bandLevels, coverScale, fxMode, kickOf, lineProgress, loopLevels, noteDue, noteGap, noteLook, pulseOf, smooth, tempoOf } from '../src/core/music-fx.ts';

test('减少动效：设置或系统任一开了就静止', () => {
  assert.equal(fxMode({}), 'full');
  assert.equal(fxMode({ lessMotion: true }), 'still');
  assert.equal(fxMode({ systemReduce: true }), 'still');
  assert.equal(coverScale(1, 'still'), 1);
  assert.ok(coverScale(1, 'full') <= 1.04 + 1e-9);
  assert.equal(coverScale(0, 'full'), 1);
});

test('频谱分段：长度对、在 0~1、低音重时左边高', () => {
  const freq = new Uint8Array(1024);
  for (let i = 0; i < 40; i++) freq[i] = 250; // 低音
  const lv = bandLevels(freq, 12);
  assert.equal(lv.length, 12);
  assert.ok(lv.every(v => v >= 0 && v <= 1));
  assert.ok(lv[0]! > 0.8);
  assert.ok(lv[11]! < 0.05);
  assert.ok(pulseOf(lv) > 0.8);
  // 没声音 / 数组太短
  assert.deepEqual(bandLevels(new Uint8Array(1024), 4), [0, 0, 0, 0]);
  assert.deepEqual(bandLevels(new Uint8Array(2), 4), [0, 0, 0, 0]);
  assert.equal(pulseOf([]), 0);
});

test('平滑：上去快、下来慢', () => {
  const up = smooth([0], [1])[0]!;
  const down = smooth([1], [0])[0]!;
  assert.ok(up > 0.5);
  assert.ok(down > 0.8);
});

test('链接的歌：循环动画按节奏、同一首每次一样、拍点上更高', () => {
  assert.equal(tempoOf(undefined), 100);
  assert.equal(tempoOf(45), 90);
  assert.equal(tempoOf(240), 120);
  const a = loopLevels(3.2, 120, 8, '晚风');
  const b = loopLevels(3.2, 120, 8, '晚风');
  assert.deepEqual(a, b);
  assert.equal(a.length, 8);
  assert.ok(a.every(v => v >= 0 && v <= 1));
  // 拍点（0.5 秒一拍）刚过 vs 拍子快结束：前者平均更高
  const avg = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
  let onBeat = 0;
  let offBeat = 0;
  for (let k = 0; k < 40; k++) {
    onBeat += avg(loopLevels(k * 0.5 + 0.01, 120, 8, 's'));
    offBeat += avg(loopLevels(k * 0.5 + 0.45, 120, 8, 's'));
  }
  assert.ok(onBeat > offBeat);
});

test('歌词逐行亮起：这一句唱到哪了', () => {
  const lines = [{ t: 10 }, { t: 14 }, { t: 20 }];
  assert.equal(lineProgress(lines, 0, 10), 0);
  assert.equal(lineProgress(lines, 0, 12), 0.5);
  assert.equal(lineProgress(lines, 0, 30), 1);
  assert.equal(lineProgress(lines, 2, 22), 0.5); // 最后一句按 4 秒
  assert.equal(lineProgress(lines, -1, 5), 0);
  assert.equal(lineProgress([{ t: -1 }], 0, 5), 0); // 没时间的歌词
});

test('飘音符：间隔 8~14 秒、只在放歌且特效开着且看得见时飘', () => {
  for (let i = 0; i < 30; i++) {
    const g = noteGap(i, 'x');
    assert.ok(g >= 8000 && g <= 14000);
    const look = noteLook(i, 'x');
    assert.ok('♪♫♩♬'.includes(look.glyph));
    assert.ok(look.at >= 0.15 && look.at <= 0.85);
  }
  const base = { playing: true, mode: 'full' as const, shown: true, last: 0, now: 10000, gap: 9000 };
  assert.equal(noteDue(base), true);
  assert.equal(noteDue({ ...base, now: 5000 }), false);
  assert.equal(noteDue({ ...base, playing: false }), false);
  assert.equal(noteDue({ ...base, mode: 'still' }), false);
  assert.equal(noteDue({ ...base, shown: false }), false);
});

test('鼓点：低音一直很满时封面不鼓着，比平均高出来才跳', () => {
  let avg = NaN;
  let k = 0;
  for (let i = 0; i < 200; i++) ({ kick: k, avg } = kickOf(0.9, avg));
  assert.ok(k < 0.01);
  assert.ok(kickOf(1, 0.6).kick > 0.9);
  assert.equal(kickOf(0.3, 0.6).kick, 0);
});
