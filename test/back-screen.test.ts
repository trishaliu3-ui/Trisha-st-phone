// 4b.3 背面副屏：显示什么、点了做什么
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backFace } from '../src/core/back-screen.ts';

const base = { time: '21:30', date: '3月7日 周六', unread: 0, pending: 0 };

test('平常：时间和日期；有待确认时写条数、点了去确认', () => {
  const f = backFace(base);
  assert.equal(f.mode, 'idle');
  assert.equal(f.big, '21:30');
  assert.equal(f.small, '3月7日 周六');
  assert.equal(f.tap, 'front');
  const u = backFace({ ...base, unread: 3 });
  assert.equal(u.small, '3 条未读');
  assert.equal(u.tap, 'front');
  const p = backFace({ ...base, unread: 3, pending: 2 });
  assert.equal(p.small, '2 条待确认');
  assert.equal(p.pend, '2');
  assert.equal(p.tap, 'pending');
  assert.match(p.label, /去确认/);
  assert.equal(backFace({ ...base, pending: 120 }).pend, '99+');
});

test('放歌：歌名歌手、音浪；导入的文件点一下暂停，链接的歌点了翻回正面；有下一首才有按钮', () => {
  const f = backFace({ ...base, music: { title: '晚风很温柔的那一首歌', artist: '某乐队', playing: true, canToggle: true, canNext: true } });
  assert.equal(f.mode, 'music');
  assert.equal(f.big, '晚风很温柔…');
  assert.equal(f.small, '某乐队');
  assert.equal(f.playing, true);
  assert.equal(f.tap, 'toggle');
  assert.equal(f.next, true);
  assert.match(f.label, /点一下暂停/);
  const paused = backFace({ ...base, music: { title: 'Night Drive Home', playing: false, canToggle: true } });
  assert.equal(paused.big, 'Night Drive…');
  assert.equal(paused.small, '已暂停');
  assert.equal(paused.playing, false);
  assert.equal(paused.next, false);
  assert.match(paused.label, /接着放/);
  const link = backFace({ ...base, music: { title: '晚风', playing: true, canToggle: false } });
  assert.equal(link.tap, 'front');
  // 没歌名不算在放
  assert.equal(backFace({ ...base, music: { title: '', playing: true } }).mode, 'idle');
});

test('来消息亮一下：是谁、一行预览，点了翻回正面打开那条', () => {
  const f = backFace({ ...base, flash: { who: '托比·莫兰', text: '你到家了吗？我刚看到你发的照片', app: '消息' }, music: { title: '晚风', playing: true } });
  assert.equal(f.mode, 'flash');
  assert.equal(f.big, '托比·莫兰');
  assert.equal(f.glyph, '托');
  assert.equal(f.small, '你到家了吗？我…');
  assert.equal(f.tap, 'open');
  // 只有 App 名也行
  assert.equal(backFace({ ...base, flash: { who: '', text: '新的评论', app: '朋友圈' } }).big, '朋友圈');
});

test('来电最要紧，盖过消息和歌；点了翻到正面接听', () => {
  const f = backFace({ ...base, pending: 1, ringing: { name: '林澈', video: true }, flash: { who: '苏晚', text: '在吗' }, music: { title: '晚风', playing: true } });
  assert.equal(f.mode, 'ring');
  assert.equal(f.big, '林澈');
  assert.equal(f.small, '视频通话');
  assert.equal(f.glyph, '林');
  assert.equal(f.tap, 'front');
  assert.equal(f.pend, '1');
  assert.match(f.label, /邀请你视频通话/);
  assert.equal(backFace({ ...base, ringing: { name: 'Avery', video: false } }).glyph, 'A');
});

test('通话中显示时长，没接通是“呼叫中”；正在更新显示在更新什么', () => {
  const now = 1_000_000;
  const c = backFace({ ...base, now, call: { name: '林澈', since: now - 65_000 }, busy: '正在从正文更新…' });
  assert.equal(c.mode, 'call');
  assert.equal(c.big, '1:05');
  assert.equal(c.small, '林澈');
  assert.equal(c.tap, 'front');
  assert.equal(backFace({ ...base, call: { name: '林澈', since: null } }).big, '呼叫中');
  const b = backFace({ ...base, busy: '正在从正文更新…', music: { title: '晚风', playing: true } });
  assert.equal(b.mode, 'busy');
  assert.equal(b.big, '21:30');
  assert.equal(b.small, '从正文更新');
  assert.equal(b.tap, 'front');
});
