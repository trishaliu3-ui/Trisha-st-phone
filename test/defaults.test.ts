// 5.4 默认设置不用改就好用：没选过“用法”时，各项开关和选了“平衡”（推荐）完全一样
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPlayStyle, DEFAULT_SETTINGS, PLAY_STYLES } from '../src/settings.ts';

test('默认设置 = “平衡”方案', () => {
  const d = structuredClone(DEFAULT_SETTINGS);
  const b = structuredClone(DEFAULT_SETTINGS);
  applyPlayStyle(b, 'balance');
  assert.equal(d.budgetMode, b.budgetMode);
  assert.equal(d.autoUpdate, b.autoUpdate);
  assert.equal(d.updateEvery, b.updateEvery);
  assert.equal(d.square.batch, b.square.batch);
  assert.equal(d.inject, b.inject);
  // 这两项默认没写：autoMemo 没写算开，weatherToStory 没写算关
  assert.equal(d.autoMemo !== false, b.autoMemo === true);
  assert.equal(d.weatherToStory === true, b.weatherToStory === true);
  assert.equal(!!d.airplane, !!b.airplane);
  assert.ok(PLAY_STYLES.find(p => p.id === 'balance')!.hint.startsWith('推荐'));
});

test('新用户开箱：对方自动回、正文联动开着、字号标准、引导会出现', () => {
  const d = DEFAULT_SETTINGS;
  assert.equal(d.autoReply, true);
  assert.equal(d.replyMode, 'auto');
  assert.equal(d.inject, true);
  assert.equal(d.textSize, undefined);
  assert.equal(d.guideDone, false);
  // 默认都用酒馆当前的 API，不用另外配
  assert.ok(Object.values(d.api.use).every(v => v === 'main'));
  assert.equal(d.api.profiles.length, 0);
});
