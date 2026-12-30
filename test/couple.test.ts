// 6.2b 情侣空间的纯逻辑
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bondOf, coupleWords, dayCount, openWishes, qaView, QUESTIONS, questionFor, QA_NO_REPEAT, sameWish, sortWishes, spaceState, togetherSince, type CoupleQa, type CoupleWish } from '../src/core/couple.ts';
import { toMinutes } from '../src/core/clock.ts';
import type { CalItem } from '../src/core/calendar.ts';

test('关系阶段：恋人一类才算，分手前任算结束，暗恋暧昧不算', () => {
  for (const t of ['恋人', '交往中（第三个月）', '男朋友', '已婚', '夫妻', '未婚妻', '道侣', 'Girlfriend', '热恋期的情侣']) assert.equal(bondOf(t), 'lover', t);
  for (const t of ['前男友', '已分手', '离婚了', '和离']) assert.equal(bondOf(t), 'ended', t);
  for (const t of ['暗恋', '暧昧', '追求中', '想做她男朋友', '契约情侣', '同学', '', undefined]) assert.equal(bondOf(t), 'other', String(t));
});

test('什么时候出现：总开关关着永远不出现；手动开或关系到了才出现；分手后有内容只能看', () => {
  const empty = { qa: [], wishes: [] };
  assert.equal(spaceState({ on: false, stages: ['恋人'] }), 'hidden');
  assert.equal(spaceState({ on: true, stages: ['朋友'] }), 'hidden');
  assert.equal(spaceState({ on: true, stages: [undefined, '交往中'] }), 'open');
  assert.equal(spaceState({ on: true, stages: ['朋友'], space: { ...empty, manual: true } }), 'open');
  assert.equal(spaceState({ on: true, stages: ['恋人'], gone: true }), 'hidden');
  assert.equal(spaceState({ on: true, stages: ['前女友'] }), 'hidden');
  assert.equal(spaceState({ on: true, stages: ['前女友'], space: { qa: [{ day: '2026-01-01', qid: 'd1', mine: '想' }], wishes: [] } }), 'ended');
});

test('每日题目：同一天同一个人永远同一道；已经出过的那天照旧；最近出过的不重复', () => {
  const a = questionFor('2026-03-01', 'p1', []);
  assert.equal(questionFor('2026-03-01', 'p1', []).id, a.id);
  // 记下来的那天用记下的题
  assert.equal(questionFor('2026-03-01', 'p1', [{ day: '2026-03-01', qid: 'h8' }]).id, 'h8');
  // 连续出 QA_NO_REPEAT + 1 天，前 QA_NO_REPEAT 天两两不同
  const qa: CoupleQa[] = [];
  for (let i = 1; i <= QA_NO_REPEAT + 1; i++) {
    const day = `2026-04-${String(i).padStart(2, '0')}`;
    qa.push({ day, qid: questionFor(day, 'p1', qa).id });
  }
  const recent = qa.slice(-QA_NO_REPEAT).map(x => x.qid);
  assert.equal(new Set(recent).size, QA_NO_REPEAT);
  // 题库编号不重复
  assert.equal(new Set(QUESTIONS.map(q => q.id)).size, QUESTIONS.length);
  // 古代世界不出写着手机照片、听歌的题
  for (let i = 1; i <= 28; i++) {
    const q = questionFor(`2026-05-${String(i).padStart(2, '0')}`, 'p2', [], 'ancient');
    assert.ok(!['s4', 's6', 'f3'].includes(q.id));
  }
});

test('两个人都答了才互相看得到', () => {
  assert.deepEqual(qaView(undefined), { state: 'none' });
  assert.deepEqual(qaView({ day: 'd', qid: 'q', theirs: '想你' }), { state: 'waitingMine', theirsHidden: true });
  assert.deepEqual(qaView({ day: 'd', qid: 'q', mine: '在' }), { state: 'waitingTheirs', mine: '在' });
  assert.deepEqual(qaView({ day: 'd', qid: 'q', mine: '在', theirs: '想你' }), { state: 'both', mine: '在', theirs: '想你' });
  assert.deepEqual(qaView({ day: 'd', qid: 'q', mine: '  ', theirs: '' }), { state: 'none' });
});

test('在一起第几天：取日历里和 TA 有关、像“在一起”的最早纪念日', () => {
  const item = (x: Partial<CalItem>): CalItem => ({ id: 'c', title: '', date: '', kind: 'anniversary', yearly: true, repeat: 'yearly', from: 'user', ...x });
  const items = [
    item({ id: 'a', title: '在一起纪念日', date: '06-01', start: '2025-06-01', people: ['p1'] }),
    item({ id: 'b', title: '交往', date: '2025-05-20', people: ['p1'] }),
    item({ id: 'c', title: '在一起', date: '2024-01-01', people: ['p2'] }),
    item({ id: 'd', title: '第一次旅行', date: '2024-02-01', people: ['p1'] }),
    item({ id: 'e', title: '在一起', date: '05-01', people: ['p1'] }),
  ];
  assert.deepEqual(togetherSince(items, 'p1'), { date: '2025-05-20', itemId: 'b' });
  assert.equal(togetherSince(items, 'p3'), null);
  const today = toMinutes('2025-05-29', '15:00')!;
  assert.equal(dayCount('2025-05-20', today), 10);
  assert.equal(dayCount('2025-05-29', today), 1);
  assert.equal(dayCount('2025-06-01', today), null);
});

test('叫法换世界观，清单排序、去重', () => {
  assert.equal(coupleWords('modern').days(3), '在一起第 3 天');
  assert.equal(coupleWords('ancient').space, '信物匣');
  assert.equal(coupleWords('western').question, 'Daily question');
  const list: CoupleWish[] = [
    { id: '1', text: '一起看海', by: 'user', done: { at: 10 } },
    { id: '2', text: '去游乐园', by: 'p1' },
    { id: '3', text: '学做饭', by: 'user', done: { at: 20 } },
    { id: '4', text: '养只猫', by: 'user' },
  ];
  assert.deepEqual(sortWishes(list).map(w => w.id), ['2', '4', '3', '1']);
  assert.deepEqual(openWishes(list, 1).map(w => w.id), ['2']);
  assert.equal(sameWish(list, ' 一起看海！')?.id, '1');
  assert.equal(sameWish(list, '一起爬山'), undefined);
  assert.equal(sameWish(list, '  '), undefined);
});
