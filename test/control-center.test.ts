// 3.8 控制中心：状态栏点哪边、面板上的开关、正在播放卡片
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ccTiles, nowPlayingText, statusZone } from '../src/core/control-center.ts';

test('状态栏右边四成是控制中心，其余是通知中心；量不出宽度时当通知中心', () => {
  assert.equal(statusZone(10, 0, 300), 'notices');
  assert.equal(statusZone(170, 0, 300), 'notices');
  assert.equal(statusZone(180, 0, 300), 'controls');
  assert.equal(statusZone(299, 0, 300), 'controls');
  // 手机不在窗口最左边
  assert.equal(statusZone(560, 400, 300), 'notices');
  assert.equal(statusZone(690, 400, 300), 'controls');
  assert.equal(statusZone(100, 0, 0), 'notices');
  assert.equal(statusZone(Number.NaN, 0, 300), 'notices');
});

const base = { airplane: false, dark: false, folded: true, hasChat: true, refreshWait: 0, busy: false };

test('开关：飞行、深浅色、折叠（手机浏览器里没有折叠），再是两个按钮', () => {
  const t = ccTiles(base);
  assert.deepEqual(t.map(x => x.id), ['airplane', 'dark', 'fold', 'extract', 'refresh']);
  assert.equal(t[0]!.on, false);
  assert.equal(t[1]!.label, '浅色');
  assert.equal(t[2]!.label, '展开');
  assert.ok(t.every(x => x.hint.length > 0));
  assert.ok(!ccTiles({ ...base, folded: null }).some(x => x.id === 'fold'));
  assert.equal(ccTiles({ ...base, folded: false }).find(x => x.id === 'fold')!.label, '合上');
  const on = ccTiles({ ...base, airplane: true, dark: true });
  assert.equal(on[0]!.on, true);
  assert.equal(on[0]!.sub, '已暂停自动调用');
  assert.equal(on[1]!.label, '深色');
});

test('没打开聊天、刚刷新过、正在更新时，按钮点不了并说明原因', () => {
  const none = ccTiles({ ...base, hasChat: false });
  assert.ok(none.find(x => x.id === 'extract')!.disabled);
  assert.equal(none.find(x => x.id === 'refresh')!.sub, '先打开一个聊天');
  const wait = ccTiles({ ...base, refreshWait: 4200 }).find(x => x.id === 'refresh')!;
  assert.ok(wait.disabled);
  assert.equal(wait.sub, '5 秒后能再刷');
  const busy = ccTiles({ ...base, busy: true }).find(x => x.id === 'extract')!;
  assert.ok(busy.disabled);
  assert.equal(busy.sub, '正在更新…');
  assert.ok(!ccTiles(base).some(x => x.disabled));
});

test('正在播放卡片：歌名、歌手、播放状态；链接里的歌说明去音乐里控制；没放歌时给空状态', () => {
  assert.deepEqual(nowPlayingText(null), { title: '没有在放歌', sub: '去音乐里挑一首' });
  assert.deepEqual(nowPlayingText({ title: '晚自习', artist: '乐队', playing: true, canToggle: true, canNext: false }), { title: '晚自习', sub: '乐队 · 正在播放' });
  assert.equal(nowPlayingText({ title: ' ', playing: false, canToggle: true, canNext: false }).title, '未命名的歌');
  assert.equal(nowPlayingText({ title: 'a', playing: false, canToggle: true, canNext: false }).sub, '已暂停');
  assert.match(nowPlayingText({ title: 'a', playing: true, canToggle: false, canNext: false }).sub, /在音乐里控制/);
});
