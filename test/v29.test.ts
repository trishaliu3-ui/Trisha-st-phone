import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLICHES, FEATURE_RULES, layered, SHARED_RULES, STYLE_SLOT } from '../src/core/style.ts';
import { STYLE_GUIDE } from '../src/core/prompt-extra.ts';
import { gameSay, guessHit, hintLeaks } from '../src/core/games.ts';
import { cleanProfiles, LOOKING } from '../src/core/dating.ts';
import '../src/core/square-prompt.ts';
import '../src/core/context.ts';
import '../src/core/calls.ts';
import '../src/core/mail-prompt.ts';
import '../src/core/shop-prompt.ts';

test('四层：共用 → 文风占位 → 功能 → 格式', () => {
  const s = layered('测试', '开场', '功能规则', '{"a":1}');
  const i = [s.indexOf('开场'), s.indexOf('【一'), s.indexOf(STYLE_SLOT), s.indexOf('【三 · 测试的规则】'), s.indexOf('【四 · 输出格式】')];
  assert.ok(i.every((x, k) => x >= 0 && (k === 0 || x > i[k - 1]!)), String(i));
  for (const k of ['消息和正文后更新', '电话', '好物', '心动', '回声广场', '游园会', '信笺']) assert.ok(FEATURE_RULES[k], k);
  assert.ok(SHARED_RULES.startsWith('【一'));
});

test('不再用测试预设里的分类和词', () => {
  const all = [STYLE_GUIDE, SHARED_RULES, CLICHES.join('、'), ...Object.values(FEATURE_RULES)].join('\n');
  for (const w of ['京味', '翻译腔', '八股', '喉结滚动', '骨节分明', '呼吸一滞', '心头一颤', '你是我的', '不容置疑', '一丝']) assert.ok(!all.includes(w), w);
});

test('游戏：闲话去旁白、提示不漏谜底、猜中判定', () => {
  assert.equal(gameSay('（笑）*托腮* 这步不错'), '这步不错');
  assert.ok(hintLeaks('下雨天撑的雨伞', '雨伞'));
  assert.ok(!hintLeaks('下雨天出门要带', '雨伞'));
  assert.ok(guessHit('是雨伞吧', '雨伞'));
  assert.ok(!guessHit('伞', '雨伞'));
});

test('心动：目的、照片、身高', () => {
  assert.ok(LOOKING.includes('约炮'));
  const a: any = { people: {}, dating: { profiles: [], matches: [], known: false } };
  const [p] = cleanProfiles(a, { profiles: [{ nick: 'Kai', age: 27, wants: '约炮', photos: ['健身房镜子自拍', '和狗'], height: 183, sign: '天蝎', bio: '' }] });
  assert.equal(p!.wants, '约炮');
  assert.deepEqual(p!.photos, ['健身房镜子自拍', '和狗']);
  assert.equal(p!.height, 183);
});
