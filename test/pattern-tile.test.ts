// 任务 3.1：花纹壁纸画成小块图片平铺；连续点只算最后一次
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastOnly, patternTile, TILE_IDS } from '../src/core/pattern-tile.ts';
import { PATTERNS } from '../src/settings.ts';

const svgOf = (image: string) => decodeURIComponent(image.match(/data:image\/svg\+xml,([^"]+)/)![1]!);

test('每种花纹（除了“无”）都有画好的小块，设置里列的和画好的一一对应', () => {
  const ids = PATTERNS.map(p => p.id).filter(id => id !== 'none');
  assert.deepEqual([...ids].sort(), [...TILE_IDS].sort());
});

test('花纹是平铺的小图片，不是整屏的渐变；尺寸和图片层数对得上', () => {
  for (const id of TILE_IDS) {
    const t = patternTile(id, '#4a3a2a', 18);
    assert.ok(!/gradient/.test(t.image), id);
    const layers = t.image.split('url(').length - 1;
    assert.equal(t.size.split(',').length, layers, id);
    for (const sz of t.size.split(',')) {
      const [w, h] = sz.trim().split(' ').map(x => parseFloat(x));
      assert.ok(w! > 0 && w! <= 64 && h! > 0 && h! <= 64, `${id} 小块太大：${sz}`);
    }
    // 每层都是能解析的 SVG
    for (const m of t.image.matchAll(/data:image\/svg\+xml,([^"]+)/g)) {
      const svg = decodeURIComponent(m[1]!);
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+"/);
      assert.ok(svg.endsWith('</svg>'));
    }
  }
});

test('颜色和浓淡写进图片；没有花纹、不认识的花纹都是 none', () => {
  const t = patternTile('stripe', '#4a3a2a', 25);
  const svg = svgOf(t.image);
  assert.match(svg, /fill="#4a3a2a"/);
  assert.match(svg, /fill-opacity="0.25"/);
  assert.equal(patternTile('none', '#000', 18).image, 'none');
  assert.equal(patternTile('不存在', '#000', 18).image, 'none');
  assert.equal(patternTile(undefined, '#000', 18).image, 'none');
  // 波浪用描边，颜色也要换进去
  assert.match(svgOf(patternTile('wave', 'rgb(10, 20, 30)', 18).image), /stroke="rgb\(10, 20, 30\)"/);
});

test('浓淡超出范围会被夹住；奇怪的颜色值退回灰色，不会把 SVG 弄坏', () => {
  assert.match(svgOf(patternTile('dots', '#000', 300).image), /fill-opacity="1"/);
  assert.match(svgOf(patternTile('dots', '#000', -5).image), /fill-opacity="0"/);
  assert.match(svgOf(patternTile('dots', '#000', NaN).image), /fill-opacity="0.18"/);
  assert.match(svgOf(patternTile('dots', '"/><script>', 18).image), /fill="#888888"/);
});

test('连续很快地点几下只算最后一次；flush 立刻执行还没跑的那次', () => {
  const pending: { f: () => void; ms: number; off: boolean }[] = [];
  const timers = {
    set: (f: () => void, ms: number) => {
      const h = { f, ms, off: false };
      pending.push(h);
      return h;
    },
    clear: (h: unknown) => ((h as { off: boolean }).off = true),
  };
  const runAll = () => {
    for (const h of pending.splice(0)) if (!h.off) h.f();
  };
  const seen: string[] = [];
  const f = lastOnly((x: string) => seen.push(x), 50, timers);
  f('stripe');
  f('dots');
  f('grid');
  runAll();
  assert.deepEqual(seen, ['grid']);
  f('wave');
  f.flush();
  assert.deepEqual(seen, ['grid', 'wave']);
  runAll();
  f.flush();
  assert.deepEqual(seen, ['grid', 'wave']);
});
