// 3.8 控制中心：状态栏点哪边、面板上的开关、正在播放卡片
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ccTiles, dimOpacity, level, nowPlayingText, statusZone, updateModeOf } from '../src/core/control-center.ts';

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

const base = { airplane: false, dnd: false, silent: false, dark: false, folded: true, hasChat: true, refreshWait: 0, busy: false };

test('开关：飞行、深浅色、折叠（手机浏览器里没有折叠），再是两个按钮', () => {
  const t = ccTiles(base);
  assert.deepEqual(t.map(x => x.id), ['airplane', 'dnd', 'silent', 'dark', 'fold', 'mode', 'extract', 'refresh']);
  assert.equal(t[0]!.on, false);
  assert.equal(t[3]!.label, '浅色');
  assert.equal(t[4]!.label, '展开');
  assert.ok(t.every(x => x.hint.length > 0));
  assert.ok(!ccTiles({ ...base, folded: null }).some(x => x.id === 'fold'));
  // 竖屏锁定只在手机浏览器里有，放在折叠的位置
  assert.ok(!ccTiles(base).some(x => x.id === 'rotate'));
  const m = ccTiles({ ...base, folded: null, rotateLock: true });
  assert.deepEqual(m.map(x => x.id), ['airplane', 'dnd', 'silent', 'dark', 'rotate', 'mode', 'extract', 'refresh']);
  assert.equal(m[4]!.on, true);
  assert.equal(ccTiles({ ...base, folded: false }).find(x => x.id === 'fold')!.label, '合上');
  const on = ccTiles({ ...base, airplane: true, dark: true });
  assert.equal(on[0]!.on, true);
  assert.equal(on[0]!.sub, '已暂停自动调用');
  assert.equal(on[3]!.label, '深色');
  const d = ccTiles({ ...base, dnd: true, silent: true });
  assert.equal(d[1]!.on, true);
  assert.equal(d[1]!.sub, '人物不主动找你');
  assert.equal(d[2]!.sub, '来电不响铃');
  assert.equal(ccTiles({ ...base, airplane: true, dnd: true })[1]!.sub, '飞行模式下都暂停了');
  // 只玩手机（6.5）：开关亮着，没有“从正文更新”
  const po = ccTiles({ ...base, phoneOnly: true });
  assert.equal(po.find(x => x.id === 'mode')!.on, true);
  assert.equal(po.find(x => x.id === 'mode')!.sub, '时间靠手机推进');
  assert.ok(!po.some(x => x.id === 'extract'));
  assert.equal(ccTiles(base).find(x => x.id === 'mode')!.on, false);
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

test('自动更新：飞行全停；勿扰只记正文里写了的、人物不主动；关着的仍关着', () => {
  assert.equal(updateModeOf({ autoUpdate: 'smart' }), 'smart');
  assert.equal(updateModeOf({ autoUpdate: 'smart', airplane: true, dnd: true }), 'off');
  assert.equal(updateModeOf({ autoUpdate: 'smart', dnd: true }), 'extract');
  assert.equal(updateModeOf({ autoUpdate: 'always', dnd: true }), 'extract');
  assert.equal(updateModeOf({ autoUpdate: 'off', dnd: true }), 'off');
  assert.equal(updateModeOf({ autoUpdate: 'extract', dnd: false }), 'extract');
});

test('亮度和音量：没设过用默认，夹在范围里；亮度最低三成', () => {
  assert.equal(level(undefined, 0, 100), 100);
  assert.equal(level(150, 0, 100), 100);
  assert.equal(level(-3, 0, 100), 0);
  assert.equal(level(10, 30, 100), 30);
  assert.equal(level(Number.NaN, 0, 80), 80);
  assert.equal(dimOpacity(undefined), 0);
  assert.equal(dimOpacity(100), 0);
  assert.equal(dimOpacity(60), 0.4);
  assert.equal(dimOpacity(0), 0.7);
});
