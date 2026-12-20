// 3.7 合上的小折叠屏：外屏显示什么
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clip, coverFace, coverSize, coverTitle, initial, quickActions } from '../src/core/cover.ts';

const base = { time: '21:30', date: '3月7日 周六', unread: 0, pending: 0 };

test('平常：大字是时间，小字是日期；有未读、待确认时小字换成数目（待确认优先）', () => {
  const f = coverFace(base);
  assert.equal(f.mode, 'idle');
  assert.equal(f.big, '21:30');
  assert.equal(f.small, '3月7日 周六');
  assert.equal(f.badge, '');
  assert.equal(coverFace({ ...base, unread: 3 }).small, '3 条未读');
  const both = coverFace({ ...base, unread: 3, pending: 2 });
  assert.equal(both.small, '2 条待确认');
  assert.equal(both.badge, '3');
  assert.equal(both.pend, '2');
  assert.equal(coverFace({ ...base, unread: 150 }).badge, '99+');
});

test('要紧的先显示：来电 > 刚来的消息 > 正在更新 > 放歌 > 平常', () => {
  const all = { ...base, ringing: { name: '林澈', video: false }, flash: { who: '许宁安', text: '在吗' }, busy: '正在从正文更新…', music: { title: '晚风', playing: true } };
  assert.equal(coverFace(all).mode, 'ring');
  assert.equal(coverFace({ ...all, ringing: null }).mode, 'flash');
  assert.equal(coverFace({ ...all, ringing: null, flash: null }).mode, 'busy');
  assert.equal(coverFace({ ...all, ringing: null, flash: null, busy: '' }).mode, 'music');
  assert.equal(coverFace({ ...all, ringing: null, flash: null, busy: '', music: null }).mode, 'idle');
});

test('来电、来消息显示名字第一个字和一行预览；更新显示进度；放歌显示歌名和歌手、暂停时音浪不动', () => {
  const r = coverFace({ ...base, ringing: { name: '托比·莫兰', video: true } });
  assert.equal(r.glyph, '托');
  assert.equal(r.small, '视频通话');
  const m = coverFace({ ...base, flash: { who: 'toby', text: '今天    下午的课取消了，我们去图书馆吧好不好' } });
  assert.equal(m.glyph, 'T');
  assert.equal(Array.from(m.small).length, 14);
  assert.ok(m.small.endsWith('…'));
  assert.ok(!m.small.includes('  '));
  const b = coverFace({ ...base, busy: '正在从正文更新…' });
  assert.equal(b.big, '21:30');
  assert.equal(b.small, '从正文更新');
  const play = coverFace({ ...base, music: { title: '晚风', artist: '某乐队', playing: true } });
  assert.deepEqual([play.big, play.small, play.playing], ['晚风', '某乐队', true]);
  const pause = coverFace({ ...base, music: { title: '晚风', playing: false } });
  assert.deepEqual([pause.small, pause.playing], ['已暂停', false]);
});

test('文字说明：说清楚外屏上是什么、几条未读和待确认', () => {
  assert.equal(coverTitle(coverFace(base)), 'SillyPhone Duo · 特蕾莎小手机（Alt+P）');
  const t = coverTitle(coverFace({ ...base, unread: 2, pending: 1, ringing: { name: '林澈', video: false } }));
  assert.ok(t.startsWith('林澈来电 · 1 条待确认'));
  assert.ok(t.includes('2 条未读'));
  assert.ok(coverTitle(coverFace({ ...base, music: { title: '晚风', playing: false } })).startsWith('已暂停：晚风'));
});

test('小工具：按字截断、取首字；大小两档，手机上小一点', () => {
  assert.equal(clip('一二三四五', 5), '一二三四五');
  assert.equal(clip('一二三四五六', 5), '一二三四…');
  assert.equal(initial('「林澈」'), '林');
  assert.equal(initial(''), '');
  const s = coverSize('small', false);
  const l = coverSize('large', false);
  const ms = coverSize('small', true);
  assert.ok(l.w > s.w && l.h > s.h);
  assert.ok(ms.w < s.w);
  for (const x of [s, l, ms, coverSize('large', true)]) assert.ok(x.h > x.w, '竖着的一部手机');
});

test('长按的快捷操作（3.7c）：有待确认、有人等你回、在放歌时才列；控制中心、打开手机、换大小总在', () => {
  const none = quickActions({ pending: 0, reply: null, music: null, size: 'small' }).map(x => x.id);
  assert.deepEqual(none, ['controls', 'open', 'size']);
  const all = quickActions({ pending: 2, reply: { title: '托比·莫兰的一个很长的备注名' }, music: { playing: true, canToggle: true, canNext: true }, size: 'large' });
  assert.deepEqual(all.map(x => x.id), ['pending', 'reply', 'music', 'next', 'controls', 'open', 'size']);
  assert.equal(all[0]!.label, '去确认（2 条）');
  assert.ok(all[1]!.label.startsWith('回复 托比') && all[1]!.label.endsWith('…'));
  assert.equal(all[2]!.label, '暂停音乐');
  assert.equal(all.at(-1)!.label, '换成小号');
  // 链接加的歌暂停不了：不列“暂停”
  const link = quickActions({ pending: 0, music: { playing: true, canToggle: false, canNext: false }, size: 'small' }).map(x => x.id);
  assert.deepEqual(link, ['controls', 'open', 'size']);
  assert.equal(quickActions({ pending: 0, music: { playing: false, canToggle: true, canNext: false }, size: 'small' })[0]!.label, '继续播放');
});
