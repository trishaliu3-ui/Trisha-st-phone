// 5.0b 记忆插件适配层
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MEMORY_ADAPTERS,
  claimedPromptKeys,
  combineMemory,
  memoryEventsText,
  memoryNotesText,
  parseBaiBai,
  parseDatabase,
  unwrapSummary,
  unwrapVectors,
  type MemoryAdapter,
  type MemoryInput,
} from '../src/core/memory-adapters.ts';

const empty: MemoryInput = { lore: [], prompts: {} };

const dbLore = [
  { title: 'TavernDB-ACU-ReadableDataTable', content: '# 全局数据表\n| 当前时间 | 当前详细地点 |\n|---|---|\n| 2026-05-03 21:10 | 港口仓库 |' },
  { title: 'TavernDB-ACU-CustomExport-纪要-1', content: '| AM01 | 2026-05-01 18:00~20:00 | 林澈在码头等到很晚 | “你来了” |' },
  { title: 'TavernDB-ACU-CustomExport-重要角色表-表头', content: '| 姓名 | 年龄 | 人际关系 |\n|---|---|---|' },
  { title: 'TavernDB-ACU-CustomExport-重要角色表-1', content: '| 林澈 | 24 | 刚和好，还有点别扭 |' },
];

test('数据库：时间地点、纪要、人物关系都读得到（搬家后行为不变）', () => {
  const p = parseDatabase(dbLore);
  assert.equal(p.time, '2026-05-03 21:10');
  assert.equal(p.place, '港口仓库');
  assert.equal(p.events!.length, 1);
  assert.equal(p.events![0]!.text, '林澈在码头等到很晚');
  assert.equal(p.events![0]!.when, '2026-05-01 18:00~20:00');
  assert.ok(typeof p.events![0]!.at === 'number');
  assert.deepEqual(p.roles, [{ name: '林澈', text: '刚和好，还有点别扭', src: '数据库' }]);
  assert.deepEqual(parseDatabase([{ title: '别的条目', content: '| a | b | c |' }]), { events: [], roles: [] });
});

test('柏宝书：好感、没了结的计划、历史摘要；接口给的东西缺一块也不出错', () => {
  const p = parseBaiBai(
    {
      state: { time: '第三天 傍晚', location: { text: '天台' } },
      npcs: { a: { name: '托比·莫兰', affinityInner: 2, affinityOuter: -1, affinityNote: '嘴硬' } },
      plans: [{ text: '周六一起去看海' }, { text: '还钱', done: true }],
    },
    { nodes: [{ summary: '托比把伞留给了你', relativeText: '两天前' }] },
  );
  assert.equal(p.time, '第三天 傍晚');
  assert.equal(p.place, '天台');
  assert.equal(p.roles![0]!.text, '表面好感 -1，内心好感 +2（-2~+2）；嘴硬');
  assert.deepEqual(p.plans, ['周六一起去看海']);
  assert.deepEqual(p.events, [{ text: '托比把伞留给了你', when: '两天前' }]);
  assert.deepEqual(parseBaiBai(undefined, undefined), { events: [], roles: [], plans: [] });
  assert.deepEqual(parseBaiBai({ npcs: 'oops' }, { items: 3 }), { events: [], roles: [], plans: [] });
});

test('酒馆自带总结、向量记忆：去掉外壳，标上来源', () => {
  assert.equal(unwrapSummary('[Summary: 两人在雨里吵了一架]'), '两人在雨里吵了一架');
  assert.equal(unwrapSummary('  只是一段话  '), '只是一段话');
  assert.equal(unwrapVectors('Past events:\n她把钥匙放在了门垫下'), '她把钥匙放在了门垫下');
  const sum = MEMORY_ADAPTERS.find(a => a.id === 'st-summary')!;
  // 楼层里存的优先
  assert.deepEqual(sum.read({ ...empty, chatSummary: '楼层里的总结', prompts: { '1_memory': '[Summary: 注入的总结]' } }), { notes: [{ label: '酒馆自带总结', text: '楼层里的总结' }] });
  assert.deepEqual(sum.read({ ...empty, prompts: { '1_memory': '[Summary: 注入的总结]' } }), { notes: [{ label: '酒馆自带总结', text: '注入的总结' }] });
  assert.equal(sum.read(empty), null);
  const vec = MEMORY_ADAPTERS.find(a => a.id === 'st-vectors')!;
  const v = vec.read({ ...empty, prompts: { '3_vectors': 'Past events:\n旧楼层', '4_vectors_data_bank': '资料一段' } })!;
  assert.deepEqual(v.notes!.map(n => n.text), ['旧楼层', '资料一段']);
  assert.ok(claimedPromptKeys().has('1_memory') && claimedPromptKeys().has('3_vectors') && claimedPromptKeys().has('4_vectors_data_bank'));
  assert.ok(!claimedPromptKeys().has('2_floating_prompt'));
});

test('合成：时间以数据库为准，来源只记读到东西的；某个适配器坏了不影响其他', () => {
  const info = combineMemory({
    lore: dbLore,
    prompts: { '1_memory': '[Summary: 总结]' },
    baibai: { snapshot: { state: { time: '柏宝书的时间' }, plans: [{ text: '看海' }] }, history: [] },
  });
  assert.equal(info.time, '2026-05-03 21:10');
  assert.deepEqual(info.sources, ['数据库', '柏宝书', '酒馆自带总结']);
  assert.deepEqual(info.plans, ['看海']);
  assert.equal(info.notes.length, 1);

  const broken: MemoryAdapter = { id: 'x', label: '坏的', read: () => { throw new Error('格式变了'); } };
  const ok: MemoryAdapter = { id: 'y', label: '好的', read: () => ({ plans: ['还在'] }) };
  const r = combineMemory(empty, [broken, ok]);
  assert.deepEqual(r.sources, ['好的']);
  assert.deepEqual(r.plans, ['还在']);
  assert.deepEqual(combineMemory(empty).sources, []);
});

test('给模型看的文字：大事从新到旧带来源，原文段落有字数上限', () => {
  const info = combineMemory({ lore: dbLore, prompts: { '3_vectors': 'Past events:\n' + '很长'.repeat(800) } });
  const t = memoryEventsText(info, null);
  assert.match(t, /^（来自数据库，按时间从新到旧/);
  assert.match(t, /林澈在码头等到很晚/);
  assert.equal(memoryEventsText(combineMemory(empty), null), '');
  const notes = memoryNotesText(info, 1500, 100);
  assert.equal(notes.length, 1);
  assert.match(notes[0]!, /^（酒馆向量记忆（召回的旧楼层））\n/);
  assert.ok(notes[0]!.length < 140);
  assert.deepEqual(memoryNotesText(info, 50, 100), []);
});
