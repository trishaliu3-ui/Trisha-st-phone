// 5.4 上手：“开始使用”几步的判断
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstContact, guideNext, guideProgress, guideSteps, guideTip, GUIDE_TIPS, type GuideInput } from '../src/core/onboarding.ts';

const fresh: GuideInput = { playStyle: false, contacts: [], storyTime: false, sentFirst: false, replyChosen: false };

test('新用户：五步都没做，下一步是选用法', () => {
  const s = guideSteps(fresh);
  assert.deepEqual(s.map(x => x.id), ['style', 'people', 'time', 'first', 'reply']);
  assert.equal(guideNext(s)?.id, 'style');
  assert.equal(guideProgress(s), '0/5');
  // 没人可聊时，“发第一条消息”不指向任何人
  assert.equal(s[3]!.personId, undefined);
});

test('导入人物以后，“发第一条消息”直接指向最早加的、没拉黑的人', () => {
  const s = guideSteps({ ...fresh, playStyle: true, contacts: [{ id: 'p2', name: '托比', addedSeq: 5 }, { id: 'p0', name: '小雨', addedSeq: 1, blocked: true }, { id: 'p1', name: '林澈', addedSeq: 3 }] });
  const first = s.find(x => x.id === 'first')!;
  assert.equal(first.personId, 'p1');
  assert.match(first.hint, /林澈/);
  assert.equal(s.find(x => x.id === 'people')!.done, true);
  assert.equal(guideNext(s)?.id, 'time');
  assert.equal(guideProgress(s), '2/5');
});

test('都做完了：没有下一步；只拉黑的人不算能聊的人', () => {
  const all = guideSteps({ playStyle: true, contacts: [{ id: 'p', name: '林澈' }], storyTime: true, sentFirst: true, replyChosen: true });
  assert.equal(guideNext(all), undefined);
  assert.equal(guideProgress(all), '5/5');
  assert.equal(firstContact([{ id: 'x', name: 'x', blocked: true }]), undefined);
});

test('小技巧短：一行能放下', () => {
  assert.ok(GUIDE_TIPS.length <= 3);
  assert.ok(GUIDE_TIPS.every(t => t.length <= 30));
  // 一次一条，做完一步换一条
  const a = guideTip(guideSteps(fresh));
  const b = guideTip(guideSteps({ ...fresh, playStyle: true }));
  assert.ok(a.startsWith('小技巧：') && a !== b);
});
