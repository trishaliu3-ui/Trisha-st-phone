// 5.0c 兼容检查
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compatCheck, compatSummary, unknownTags, type CompatInput } from '../src/core/compat.ts';
import { countTraits, loreTraits } from '../src/core/lore-adapters.ts';
import { isDroppedTag } from '../src/core/storytext.ts';

const empty: CompatInput = {
  tavernHelper: false,
  mvu: { present: false, hasData: false },
  bubble: null,
  baibai: false,
  memorySources: [],
  lore: [],
  preset: [],
  unknownTags: [],
  promptKeys: [],
  claimedKeys: [],
};

test('什么都没有：没有条目，总结说用默认方式读', () => {
  const items = compatCheck(empty);
  assert.equal(items.length, 0);
  assert.match(compatSummary(items).text, /默认/);
});

test('插件和记忆：读到的算已适配，装了没读到的算部分适配', () => {
  const items = compatCheck({
    ...empty,
    tavernHelper: true,
    mvu: { present: true, hasData: false },
    bubble: '正则「线上聊天」',
    baibai: true,
    memorySources: ['酒馆自带总结'],
    lore: [{ id: 'database-table', label: '数据库插件的表格', count: 3 }],
  });
  const by = (id: string) => items.find(i => i.id === id);
  assert.equal(by('tavern-helper')?.level, 'ok');
  assert.equal(by('mvu')?.level, 'partial');
  assert.equal(by('bubble')?.level, 'ok');
  assert.equal(by('mem-酒馆自带总结')?.level, 'ok');
  assert.equal(by('mem-柏宝书')?.level, 'partial');
  assert.equal(by('mem-数据库')?.level, 'partial');
  assert.equal(by('lore-database-table')?.count, 3);
  // 有数据时 MVU 算已适配，读到数据库就不再说“没读出”
  const ok = compatCheck({ ...empty, mvu: { present: true, hasData: true }, memorySources: ['数据库'], lore: [{ id: 'database-table', label: 'x', count: 1 }] });
  assert.equal(ok.find(i => i.id === 'mvu')?.level, 'ok');
  assert.equal(ok.find(i => i.id === 'mem-数据库')?.level, 'ok');
  assert.equal(ok.filter(i => i.id === 'mem-数据库').length, 1);
});

test('世界书：EJS 模板是部分适配，其余已适配；预设写法都已适配', () => {
  const items = compatCheck({
    ...empty,
    lore: [
      { id: 'ejs-template', label: 'EJS', count: 2 },
      { id: 'st-macro', label: '宏', count: 5 },
    ],
    preset: [{ id: 'thinking', label: '思维链', handling: '整块去掉', count: 4 }],
  });
  assert.equal(items.find(i => i.id === 'lore-ejs-template')?.level, 'partial');
  assert.equal(items.find(i => i.id === 'lore-st-macro')?.level, 'ok');
  assert.equal(items.find(i => i.id === 'preset-thinking')?.note, '整块去掉');
  assert.match(compatSummary(items).text, /1 项只适配了一部分/);
});

test('没认出的：陌生标签、陌生的扩展注入键；认领的键和酒馆自己的键不算', () => {
  const items = compatCheck({
    ...empty,
    unknownTags: [{ name: 'xyzpanel2', count: 2 }],
    promptKeys: ['1_memory', 'stphone_state', '2_floating_prompt', 'some_plugin_key'],
    claimedKeys: ['1_memory', 'stphone_state'],
  });
  assert.deepEqual(
    items.map(i => [i.id, i.level]),
    [
      ['tag-xyzpanel2', 'unknown'],
      ['key-2_floating_prompt', 'ok'],
      ['key-some_plugin_key', 'unknown'],
    ],
  );
  const s = compatSummary(items);
  assert.equal(s.unknown, 2);
  assert.match(s.text, /问题报告/);
});

test('陌生标签：排版标签、清洗会去掉的、代码块里的都不算；每楼只数一次', () => {
  assert.ok(isDroppedTag('thinking'));
  assert.ok(isDroppedTag('MyStatusBar'));
  assert.ok(!isDroppedTag('scene'));
  const texts = [
    '<thinking>计划</thinking><content>正文<b>粗</b></content><scene>咖啡馆</scene><scene>又一个</scene>',
    '<scene>街上</scene><mood>平静</mood>\n```html\n<div><weird>x</weird></div>\n```',
    '<status_bar>好感 3</status_bar>',
  ];
  assert.deepEqual(unknownTags(texts), [
    { name: 'scene', count: 2 },
    { name: 'mood', count: 1 },
  ]);
});

test('世界书条目的写法：按原文认，数一数', () => {
  const a = { title: '林澈', content: '<% if (x) { %>{{char}}是摄影师<% } %>' };
  const b = { title: '[initvar]', content: 'stat_data:\n  好感: 1', constant: true };
  assert.deepEqual(loreTraits(a), ['ejs-template', 'st-macro']);
  assert.ok(loreTraits(b).includes('mvu-vars') && loreTraits(b).includes('constant'));
  const counts = countTraits([{ traits: loreTraits(a) }, { traits: loreTraits(b) }, {}]);
  assert.deepEqual(
    counts.map(c => [c.id, c.count]),
    [
      ['mvu-vars', 1],
      ['ejs-template', 1],
      ['st-macro', 1],
      ['constant', 1],
    ],
  );
});
