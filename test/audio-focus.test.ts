// 4b.4 音乐打断规则：来电停歌、挂断接着放；提示音时调小；勿扰、静音不响
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHIME_GAP, DUCK, DUCK_TOTAL, chimeAllowed, duckGain, duckRestart, holdForCall, noHold, releaseCall, ringAllowed, userTouched } from '../src/core/audio-focus.ts';

test('来电停歌，挂断后同一首接着放', () => {
  const a = holdForCall(noHold(), { playing: true, track: 't1' });
  assert.equal(a.pause, true);
  assert.deepEqual(a.hold, { count: 1, paused: true, track: 't1' });
  const b = releaseCall(a.hold, { paused: true, track: 't1' });
  assert.equal(b.resume, true);
  assert.deepEqual(b.hold, noHold());
});

test('本来就没在放：电话不停也不放', () => {
  const a = holdForCall(noHold(), { playing: false, track: 't1' });
  assert.equal(a.pause, false);
  assert.equal(releaseCall(a.hold, { paused: true, track: 't1' }).resume, false);
});

test('通话中你自己动过、换了歌、歌已经在放：挂断后不替你做主', () => {
  const a = holdForCall(noHold(), { playing: true, track: 't1' });
  assert.equal(releaseCall(userTouched(a.hold), { paused: true, track: 't1' }).resume, false);
  assert.equal(releaseCall(a.hold, { paused: true, track: 't2' }).resume, false);
  assert.equal(releaseCall(a.hold, { paused: false, track: 't1' }).resume, false);
  // 没电话时 userTouched 不改记录
  assert.deepEqual(userTouched(noHold()), noHold());
});

test('两通电话叠在一起：最后一通挂断才接着放；多挂一次不出错', () => {
  const a = holdForCall(noHold(), { playing: true, track: 't1' });
  const b = holdForCall(a.hold, { playing: false, track: 't1' });
  assert.equal(b.pause, false);
  assert.equal(b.hold.count, 2);
  const c = releaseCall(b.hold, { paused: true, track: 't1' });
  assert.equal(c.resume, false);
  assert.equal(c.hold.count, 1);
  assert.equal(releaseCall(c.hold, { paused: true, track: 't1' }).resume, true);
  assert.deepEqual(releaseCall(noHold(), { paused: true, track: 't1' }), { hold: noHold(), resume: false });
});

test('铃声：静音、勿扰、关了铃声都不响', () => {
  assert.equal(ringAllowed({}), true);
  assert.equal(ringAllowed({ ringtone: true }), true);
  assert.equal(ringAllowed({ ringtone: false }), false);
  assert.equal(ringAllowed({ silent: true }), false);
  assert.equal(ringAllowed({ dnd: true }), false);
});

test('提示音：开了才响；静音、勿扰、待确认不响；一批只响一声', () => {
  assert.equal(chimeAllowed({}, '消息', 0, 10_000), false);
  assert.equal(chimeAllowed({ chime: true }, '消息', 0, 10_000), true);
  assert.equal(chimeAllowed({ chime: true, silent: true }, '消息', 0, 10_000), false);
  assert.equal(chimeAllowed({ chime: true, dnd: true }, '消息', 0, 10_000), false);
  assert.equal(chimeAllowed({ chime: true }, '待确认', 0, 10_000), false);
  assert.equal(chimeAllowed({ chime: true }, '消息', 10_000, 10_000 + CHIME_GAP - 1), false);
  assert.equal(chimeAllowed({ chime: true }, '消息', 10_000, 10_000 + CHIME_GAP), true);
});

test('调小音乐：降下去、停一会、再回来', () => {
  assert.equal(duckGain(-5), 1);
  assert.equal(duckGain(0), 1);
  assert.ok(Math.abs(duckGain(DUCK.down / 2) - (1 + DUCK.low) / 2) < 1e-9);
  assert.equal(duckGain(DUCK.down), DUCK.low);
  assert.equal(duckGain(DUCK.down + DUCK.hold - 1), DUCK.low);
  const mid = duckGain(DUCK.down + DUCK.hold + DUCK.up / 2);
  assert.ok(mid > DUCK.low && mid < 1);
  assert.equal(duckGain(DUCK_TOTAL), 1);
  assert.equal(duckGain(NaN), 1);
  // 每一刻都在 0.35~1 之间
  for (let ms = 0; ms <= DUCK_TOTAL; ms += 37) {
    const g = duckGain(ms);
    assert.ok(g >= DUCK.low - 1e-9 && g <= 1, `ms=${ms} g=${g}`);
  }
});

test('调小时又来一声：不来回晃', () => {
  assert.equal(duckRestart(null, 5000), 5000);
  assert.equal(duckRestart(5000, 5000 + DUCK.down / 2), 5000); // 还在往下降
  const s = duckRestart(5000, 5000 + DUCK.down + 600); // 已经在底下
  assert.equal(duckGain(5000 + DUCK.down + 600 - s), DUCK.low);
  const r = duckRestart(5000, 5000 + DUCK.down + DUCK.hold + 200); // 正在回来
  assert.equal(duckGain(5000 + DUCK.down + DUCK.hold + 200 - r), DUCK.low);
  assert.equal(duckRestart(5000, 5000 + DUCK_TOTAL + 1), 5000 + DUCK_TOTAL + 1); // 早结束了
});
