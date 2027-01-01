// 6.4 尺度分档：档位、谁生效、未成年字样、档位说明
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effectiveTier, minorHint, tierFeature, tierOf, tierPeople, tierSection, tierStatus } from '../src/core/content-tier.ts';

test('档位：认不出的按保守；没确认 {{user}} 是成年人就按保守', () => {
  assert.equal(tierOf(undefined), 'safe');
  assert.equal(tierOf('乱写'), 'safe');
  assert.equal(tierOf('open'), 'open');
  assert.equal(effectiveTier(undefined), 'safe');
  assert.equal(effectiveTier({ contentTier: 'open' }), 'safe');
  assert.equal(effectiveTier({ contentTier: 'open', tierAdultOk: 'yes' }), 'safe');
  assert.equal(effectiveTier({ contentTier: 'flirt', tierAdultOk: true }), 'flirt');
  assert.equal(effectiveTier({ contentTier: 'safe', tierAdultOk: true }), 'safe');
  assert.ok(tierFeature('update') && tierFeature('live'));
  assert.ok(!tierFeature('square') && !tierFeature('shop') && !tierFeature('people') && !tierFeature(undefined));
});

test('未成年字样：学段、年级、岁数（数字和汉字）、英文；成年的不误报', () => {
  for (const [t, want] of [
    ['话少的同桌，高中生', '高中生'],
    ['初二（3）班的学委', '初二（3）班'],
    ['高三学生，成绩很好', '高三学生'],
    ['今年17岁', '17岁'],
    ['16 周岁的转学生', '16周岁'],
    ['十六岁，刚搬来', '十六岁'],
    ['五岁的妹妹', '五岁'],
    ['未成年', '未成年'],
    ['a high school student', 'high school'],
    ['邻家少女', '少女'],
  ] as const) assert.equal(minorHint(t), want, t);
  for (const t of ['28岁，律师', '十八岁生日那天', '二十岁出头的大学生', '三十五岁', '大年初一出生', '说话声音高一点', '研究生，100岁的老宅', '', '18 岁']) assert.equal(minorHint(t), null, t);
});

test('谁生效：要手动标成年人、资料里没有未成年字样、不是公共账号、人还在', () => {
  const people = [
    { id: 'p1', name: '林澈', adult: true, summary: '二十六岁的摄影师' },
    { id: 'p2', name: '托比·莫兰', summary: '咖啡店老板' },
    { id: 'p3', name: '苏眠', adult: true, summary: '话少的同桌' },
    { id: 'p4', name: '表白墙', adult: true, summary: '', wall: { kind: 'confess' } },
    { id: 'p5', name: '老周', adult: true, summary: '退休教师', status: 'dead' },
  ];
  const lore = (p: { id: string }) => (p.id === 'p3' ? '苏眠，高二学生。' : '');
  assert.deepEqual(tierPeople(people, lore), [{ id: 'p1', name: '林澈' }]);
  assert.deepEqual(tierStatus(people[1]!), { ok: false, reason: '没有标“TA 是成年人”，按保守处理' });
  const s3 = tierStatus(people[2]!, '苏眠，高二学生。');
  assert.ok(!s3.ok && s3.reason.includes('高二学生'));
  assert.ok(!tierStatus(people[3]!).ok);
  assert.ok(tierStatus(people[0]!).ok);
});

test('档位说明：保守或没人时为空；列出名单、附原因；没有示例句子', () => {
  assert.equal(tierSection('safe', ['林澈']), '');
  assert.equal(tierSection('open', []), '');
  assert.equal(tierSection('flirt', ['  ', '']), '');
  const f = tierSection('flirt', ['林澈', '林澈', '托比']);
  assert.ok(f.includes('【这个存档的尺度：暧昧】'));
  assert.ok(f.includes('林澈、托比'));
  assert.ok(f.includes('原因'));
  assert.ok(f.includes('跟着两人现在的关系'));
  const o = tierSection('open', ['林澈']);
  assert.ok(o.includes('放开') && o.includes('留白'));
  assert.ok(!/“[^”]{4,}”/.test(o), '不放引号里的示例句子');
  assert.ok(!tierSection('open', Array.from({ length: 40 }, (_, i) => `人${i}`)).includes('人35'));
});

test('接线：档位说明放进“二 · 文风”层；保守时文风层不变；资料页开关存进人物', async () => {
  const { extraSystem } = await import('../src/core/prompt-extra.ts');
  const { createArchive } = await import('../src/core/archive.ts');
  const { userCreatePerson, userUpdatePerson } = await import('../src/core/apply.ts');
  const base = { styleGuide: false, preset: [], extra: '', extraFeature: '', feature: 'update' };
  assert.equal(extraSystem(base), '');
  assert.equal(extraSystem({ ...base, tier: '' }), '');
  const sec = tierSection('flirt', ['林澈']);
  const out = extraSystem({ ...base, tier: sec });
  assert.ok(out.startsWith('\n\n【二 · 文风】'));
  assert.ok(out.includes('【这个存档的尺度：暧昧】'));
  const a = createArchive('i');
  const p = userCreatePerson(a, { name: '林澈', summary: '摄影师' }) as { id: string };
  assert.equal(a.people[p.id]!.adult, undefined);
  userUpdatePerson(a, p.id, { adult: true });
  assert.equal(a.people[p.id]!.adult, true);
  userUpdatePerson(a, p.id, { adult: false });
  assert.ok(!('adult' in a.people[p.id]!));
});
