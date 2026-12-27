// 5.0b 世界书写法适配层
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyLore, cleanLore, detectLore } from '../src/core/lore-adapters.ts';

test('条目分类：设定、格式、记忆、气泡、MVU 变量', () => {
  assert.equal(classifyLore({ title: '林澈', content: '二十四岁，摄影师，说话慢。' }), 'setting');
  assert.equal(classifyLore({ title: '状态栏', content: '<status>…</status>' }), 'format');
  assert.equal(classifyLore({ title: '任意', content: '<StatusBlock>\n每次回复末尾输出' }), 'format');
  assert.equal(classifyLore({ title: '剧情纪要', content: '第一天……' }), 'memory');
  assert.equal(classifyLore({ title: 'TavernDB-ACU-CustomExport-纪要-1', content: '| a | b | c |' }), 'memory');
  assert.equal(classifyLore({ title: 'TavernDB-ACU-CustomExport-重要角色表-表头', content: '| 姓名 |' }), 'format');
  assert.equal(classifyLore({ title: 'TavernDB-ACU-ReadableDataTable', content: '| 当前时间 |' }), 'format');
  assert.equal(classifyLore({ title: '线上消息', content: '用 [消息|名字|内容] 写' }), 'bubble');
  assert.equal(classifyLore({ title: '[initvar]初始变量', content: '世界:\n  时间: 早上' }), 'mvu');
  assert.equal(classifyLore({ title: '变量更新规则', content: '每次回复后更新' }), 'mvu');
  assert.equal(classifyLore({ title: '随便', content: '<UpdateVariable>\n_.set(\'好感\', 1, 2);' }), 'mvu');
  assert.equal(classifyLore({ title: '随便', content: 'stat_data:\n  好感: 3' }), 'mvu');
  // 只有代码的模板条目：洗完什么都不剩，算格式
  assert.equal(classifyLore({ title: '逻辑', content: '<% if (getvar("x") > 1) { setvar("y", 2); } %>' }), 'format');
  // 模板里有设定文字：照样是设定
  assert.equal(classifyLore({ title: '托比·莫兰', content: '<% if (true) { %>托比是夜班护士，爱喝冰美式。<% } %>' }), 'setting');
});

test('洗模板：EJS、装饰行、酒馆宏都去掉，各分支的文字都留下', () => {
  const raw = [
    '@@generate_before',
    '<%# 这是注释 %>',
    '<% if (getvar("stat_data.好感") > 50) { %>',
    '{{char}}对{{user}}很亲近。',
    '<% } else { %>',
    '{{char}}对{{user}}有点冷淡。<%= getvar("x") %>',
    '<% } %>',
    '{{// 作者备注}}爱吃{{random::草莓::芒果}}，口头禅{{getvar::口头禅}}。',
  ].join('\n');
  const t = cleanLore(raw, { user: '小雨', char: '林澈' });
  assert.equal(t, '林澈对小雨很亲近。\n\n林澈对小雨有点冷淡。\n\n爱吃草莓，口头禅。');
  // 没名字时给个中性的称呼
  assert.equal(cleanLore('{{char}}喜欢{{user}}'), '角色喜欢用户');
  // 普通文字原样返回（同一个字符串）
  const plain = '普通设定\n\n第二段';
  assert.equal(cleanLore(plain), plain);
});

test('兼容检查：认出用了哪些写法', () => {
  const found = detectLore([
    { title: '林澈', content: '{{char}}是摄影师' },
    { title: '世界观', content: '海边小城', constant: true },
    { title: '[initvar]', content: 'a: 1' },
    { title: '人物', content: '林澈：\n摄影师\n托比：\n护士' },
    { title: '模板', content: '<% if (1) { %>文字<% } %>' },
  ]);
  const ids = found.map(f => f.id);
  for (const id of ['st-macro', 'constant', 'mvu-vars', 'multi-person', 'ejs-template']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('database-table'));
});

// 预设特征适配器（登记，给兼容检查用）
import { detectPreset } from '../src/core/preset-adapters.ts';
import { cleanStory } from '../src/core/storytext.ts';

test('预设特征：认出思维链、状态栏、变量更新等，且 cleanStory 确实去掉了', () => {
  const msgs = [
    '<thinking>计划：让他明天告白</thinking><content>林澈把伞递过来。</content><StatusBlock>[时间|周三 18:20][地点|校门口]</StatusBlock>',
    '前半截思考被截断了</think>托比打了个哈欠。<UpdateVariable>_.set("好感",1,2)</UpdateVariable>',
    '平平常常的一段正文。',
  ];
  const ids = detectPreset(msgs).map(d => d.id);
  for (const id of ['thinking', 'content-wrapper', 'status-tags', 'bracket-status', 'variable-update']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('frontend-html'));
  assert.equal(detectPreset(msgs).find(d => d.id === 'thinking')!.count, 2);
  assert.equal(cleanStory(msgs[0]!), '林澈把伞递过来。');
  assert.equal(cleanStory(msgs[1]!), '托比打了个哈欠。');
  assert.deepEqual(detectPreset([msgs[2]!]), []);
});
