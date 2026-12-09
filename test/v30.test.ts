import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DARE, drawCard, parseLines, parseSoups, pickSoup, randomWord, SOUPS, TRUTH, WORDS } from '../src/core/game-bank.ts';
import { meaningFromName, parseStickerLinks } from '../src/core/sticker-packs.ts';
import { emptyBoard, N, userThreat } from '../src/core/games.ts';

test('题库：每档都有题，汤都有关键点', () => {
  for (const t of ['daily', 'flirty', 'adult'] as const) {
    assert.ok(TRUTH[t].length >= 20 && DARE[t].length >= 12, t);
    assert.equal(new Set(TRUTH[t]).size, TRUTH[t].length);
  }
  assert.ok(Object.values(WORDS).flat().length >= 80);
  for (const s of SOUPS) assert.ok(s.q && s.a && s.keys.length >= 2, s.id);
  assert.ok(SOUPS.some(s => s.red) && SOUPS.some(s => !s.red));
});

test('抽题不重复、清汤红汤分开', () => {
  const used = TRUTH.daily.slice(0, -1);
  assert.equal(drawCard(TRUTH.daily, used), TRUTH.daily.at(-1));
  for (let i = 0; i < 20; i++) {
    assert.ok(!pickSoup([], 'clear')!.red);
    assert.ok(pickSoup([], 'red')!.red);
  }
  const w = randomWord(() => 0.999, ['自定义词']);
  assert.equal(w.word, '自定义词');
});

test('导入：一行一条、海龟汤两种写法', () => {
  assert.deepEqual(parseLines('1. 你好\n- 再见\n\n你好'), ['你好', '再见']);
  const s = parseSoups('标题：迟到\n汤面：他每天迟到。\n汤底：他上夜班。\n关键点：夜班；交接\n红汤：否\n\n汤面A｜汤底B｜甲；乙');
  assert.equal(s.length, 2);
  assert.deepEqual([s[0]!.title, s[0]!.keys, !!s[0]!.red], ['迟到', ['夜班', '交接'], false]);
  assert.deepEqual([s[1]!.q, s[1]!.a, s[1]!.keys], ['汤面A', '汤底B', ['甲', '乙']]);
});

test('表情包导入：文件名当含义、链接前写含义', () => {
  assert.equal(meaningFromName('表情包/01_无语.gif'), '无语');
  assert.equal(meaningFromName('3 开心到起飞.png'), '开心到起飞');
  assert.deepEqual(parseStickerLinks('无语 https://a.com/x.gif\nhttps://a.com/%E5%BC%80%E5%BF%83.png\n没有链接'), [
    { url: 'https://a.com/x.gif', meaning: '无语' },
    { url: 'https://a.com/%E5%BC%80%E5%BF%83.png', meaning: '开心' },
  ]);
});

test('五子棋：玩家连成四子时威胁值很高', () => {
  const b = emptyBoard();
  for (let x = 3; x < 6; x++) b[7 * N + x] = 1;
  assert.ok(userThreat(b) >= 10_000);
  assert.ok(userThreat(emptyBoard()) < 1000);
});
