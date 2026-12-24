// 4b.1 灵动岛：胶囊显示什么、点了去哪
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callClock, islandFace, islandModes } from '../src/core/island.ts';

const now = 1_000_000;

test('通话时长的写法', () => {
  assert.equal(callClock(0), '0:00');
  assert.equal(callClock(7.9), '0:07');
  assert.equal(callClock(187), '3:07');
  assert.equal(callClock(3727), '1:02:07');
  assert.equal(callClock(-5), '0:00');
});

test('什么都没有时只留摄像头', () => {
  assert.equal(islandFace({ now }), null);
  // 歌暂停了、没歌名也不显示
  assert.equal(islandFace({ now, music: { title: '晚风', playing: false } }), null);
  assert.equal(islandFace({ now, music: { title: '', playing: true } }), null);
});

test('通话：界面开着不显示；收起后显示时长，还没接通是“呼叫中”', () => {
  assert.equal(islandFace({ now, call: { name: '林澈', since: now - 5000, shown: true } }), null);
  const f = islandFace({ now, call: { name: '林澈', since: now - 65_000, shown: false } })!;
  assert.equal(f.mode, 'call');
  assert.equal(f.label, '1:05');
  assert.match(f.title, /林澈语音通话中 1:05/);
  assert.match(f.title, /回到通话/);
  const d = islandFace({ now, call: { name: '托比·莫兰', video: true, since: null, shown: false } })!;
  assert.equal(d.label, '呼叫中');
  assert.match(d.title, /正在视频呼叫/);
});

test('放歌：在放才显示，音乐 App 在前面时不显示；歌名按字截断', () => {
  const f = islandFace({ now, music: { title: '夏天的风吹过海边的小镇', artist: '某乐队', playing: true } })!;
  assert.equal(f.mode, 'music');
  assert.equal(f.wave, true);
  assert.equal(f.label, '夏天的风…');
  assert.match(f.title, /正在播放：夏天的风吹过海边的小镇 - 某乐队/);
  assert.equal(islandFace({ now, music: { title: 'Summer Breeze', playing: true } })!.label, 'Summer Br…');
  assert.equal(islandFace({ now, here: ['messages', 'music'], music: { title: '晚风', playing: true } }), null);
});

test('几件事同时：通话 > 更新 > 放歌，第二件变成小圆点', () => {
  const all = { now, call: { name: '林澈', since: now - 1000, shown: false }, busy: '正在从正文更新手机…', music: { title: '晚风', playing: true } };
  assert.deepEqual(islandModes(all), ['call', 'busy', 'music']);
  const f = islandFace(all)!;
  assert.equal(f.mode, 'call');
  assert.equal(f.extra, 'busy');
  assert.match(f.title, /同时在更新手机/);
  const b = islandFace({ now, busy: '正在从正文更新手机…', music: { title: '晚风', playing: true } })!;
  assert.equal(b.mode, 'busy');
  assert.equal(b.label, '更新中');
  assert.equal(b.extra, 'music');
  assert.match(b.title, /^正在从正文更新手机；同时在放歌/);
  assert.equal(islandFace({ now, busy: '手机更新中…' })!.extra, '');
});
