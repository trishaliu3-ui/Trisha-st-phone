// 任务 3.4：多选删除——从这条往上全选、全选、能用哪几种删法、做完的提示
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batchHows, batchToast, keepVisible, partNote, selectUpTo, toggleAll } from '../src/core/multi-select.ts';

const order = ['a', 'b', 'c', 'd', 'e'];

test('从这条往上全选：这条和它上面的都选上，已经选的保留', () => {
  assert.deepEqual([...selectUpTo(order, 'c')].sort(), ['a', 'b', 'c']);
  assert.deepEqual([...selectUpTo(order, 'b', new Set(['e']))].sort(), ['a', 'b', 'e']);
  assert.deepEqual([...selectUpTo(order, 'zz', new Set(['d']))], ['d']);
  assert.deepEqual([...selectUpTo(order, 'a')], ['a']);
});

test('全选 / 全不选，列表刷新后只留还在的', () => {
  assert.equal(toggleAll(order, new Set(['a'])).size, 5);
  assert.equal(toggleAll(order, new Set(order)).size, 0);
  assert.equal(toggleAll([], new Set()).size, 0);
  assert.deepEqual([...keepVisible(['a', 'c'], new Set(['a', 'b', 'c']))], ['a', 'c']);
});

test('能用哪几种删法：至少一条能用就列出，带条数', () => {
  // 两条你发的（能撤回）、一条对方发的（不能撤回）
  const hows = batchHows([{ story: true }, { story: true }, {}]);
  assert.deepEqual(
    hows.map(o => [o.how, o.count]),
    [
      ['local', 3],
      ['story', 2],
      ['forget', 3],
    ],
  );
  const story = hows.find(o => o.how === 'story')!;
  assert.match(partNote(story), /3 条里有 2 条.*其余 1 条不动/);
  assert.equal(partNote(hows[0]!), '');
  // 都不能“只从手机删”时不列
  assert.deepEqual(
    batchHows([{ local: false }, { local: false, forget: false }]).map(o => [o.how, o.count]),
    [['forget', 1]],
  );
  assert.deepEqual(batchHows([]), []);
});

test('做完的提示', () => {
  assert.equal(batchToast('local', 3, 0, 0), '已从你的手机里删了 3 条，7 天内可以在回收站恢复');
  assert.equal(batchToast('story', 2, 1, 0, '撤回'), '已撤回 2 条（1 条没动）');
  assert.equal(batchToast('forget', 0, 0, 2), '一条也没删（2 条没删成）');
  assert.equal(batchToast('forget', 2, 0, 0), '已把 2 条当作没发生过');
});
