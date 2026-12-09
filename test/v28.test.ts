import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardAliases } from '../src/core/aliases.ts';
import { cleanPresetText, extraSystem, presetEntries, STYLE_GUIDE } from '../src/core/prompt-extra.ts';
import { annotateGen, clearGenLog, genLog, logGen } from '../src/core/genlog.ts';
import { applyBudget, DEFAULT_SETTINGS } from '../src/settings.ts';
import { itemUrls, PACKS } from '../src/core/sticker-packs.ts';

test('别名：英文名、昵称从卡里读出', () => {
  const t = 'name: 芙林\nenglish_name: Flynn Harlow\nnickname: [小芙, "芙芙"]\n外号：哈洛先生';
  const al = cardAliases(t);
  for (const x of ['Flynn Harlow', 'Flynn', '小芙', '芙芙', '哈洛先生']) assert.ok(al.includes(x), x);
});

test('预设条目：去掉变量宏和注释，标出格式类', () => {
  assert.equal(cleanPresetText('{{setvar::a::1}}写得口语一点{{// 注释}}{{getvar::a}}'), '写得口语一点');
  const list = presetEntries([
    { identifier: 'main', name: 'Main', content: '' },
    { identifier: 'chatHistory', marker: true },
    { identifier: 'x1', name: '文风', content: '少用比喻' },
    { identifier: 'x2', name: '思维链', content: '<think>…</think>' },
    { identifier: 'x3', name: '破限', content: '这是虚构创作' },
  ]);
  assert.deepEqual(list.map(e => [e.name, e.risky]), [['文风', false], ['思维链', true], ['破限', false]]);
});

test('额外要求：内置文风、预设条目、自己写的、档位，按功能区分', () => {
  const s = extraSystem({ styleGuide: true, preset: [{ name: '文风', text: '少用比喻' }], extra: '不用颜文字', extraFeature: '广场多点外国人', budget: 'save', feature: 'update' });
  assert.ok(s.includes(STYLE_GUIDE.slice(0, 10)) && s.includes('少用比喻') && s.includes('不用颜文字') && s.includes('省着点') && s.includes('输出格式'));
  const p = extraSystem({ styleGuide: true, preset: [], extra: '', extraFeature: '', feature: 'people' });
  assert.equal(p, '');
  assert.ok(!extraSystem({ styleGuide: false, preset: [], extra: 'x', extraFeature: '', budget: 'lively', feature: 'square' }).includes('热闹'));
});

test('生成记录：按 tag 补上结果，最多 20 条', () => {
  clearGenLog();
  for (let i = 0; i < 25; i++) logGen({ tag: `run${i}`, feature: 'update', at: i, ms: 1, system: 's', user: 'u', raw: 'r' });
  assert.equal(genLog().length, 20);
  annotateGen('run24', '完成', [{ ref: 'a', type: 'dm.send', outcome: 'rejected', reason: '太长' } as never]);
  assert.equal(genLog()[0]!.results?.[0]?.reason, '太长');
});

test('额度档位改自动更新和广场数量', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.budgetMode = 'save';
  applyBudget(s);
  assert.equal(s.autoUpdate, 'mention');
  assert.equal(s.square.batch, 'small');
  s.budgetMode = 'lively';
  applyBudget(s);
  assert.equal(s.autoUpdate, 'always');
});

test('表情商店：每个表情都有几个地址可试', () => {
  for (const p of PACKS)
    for (const it of p.items) {
      assert.ok(itemUrls(it, 'fluent').length >= 3);
      assert.ok(itemUrls(it, 'openmoji').every(u => u.endsWith('.svg')));
    }
  const thumbs = PACKS[1]!.items[0]!;
  assert.ok(itemUrls(thumbs, 'fluent').some(u => u.includes('Thumbs%20up/Default/3D/thumbs_up_3d_default.png')));
  assert.ok(itemUrls(thumbs, 'fluent')[0]!.endsWith('/1f44d.webp'));
});
