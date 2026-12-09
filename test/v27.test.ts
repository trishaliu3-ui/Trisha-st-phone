import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDatabase, refreshMemory, memoryText, memoryInfo } from '../src/host/memory.ts';
import { agoText, parseStoryTime } from '../src/core/clock.ts';
import { overused, styleProblem } from '../src/core/style.ts';
import { storyMeta } from '../src/core/storytext.ts';

const ENTRIES = [
  { title: 'TavernDB-ACU-ReadableDataTable', content: '# 全局数据表\n\n| 全局状态 | 当前详细地点 | 上轮场景时间 | 当前时间 |\n|---|---|---|---|\n| 全局状态 | 卧室 | 2025-11-17 07:05 | 2025-11-17 07:10 |' },
  { title: 'TavernDB-ACU-CustomExport-纪要-1', content: '| AM0001 | 2025-11-14 23:50 ~ 2025-11-14 23:55 | 深夜，霖霖提出确认关系，被芙林拒绝。 | 芙林:That is the only deal. |' },
  { title: 'TavernDB-ACU-CustomExport-纪要-2', content: '| AM0002 | 2025-11-17 07:05 ~ 2025-11-17 07:10 | 清晨，芙林把买来的东西放在床边。 | |' },
  { title: 'TavernDB-ACU-CustomExport-重要角色表-表头', content: '# 重要角色表\n\n| 姓名 | 性别 | 人际关系 | 过往经历 |\n|---|---|---|---|' },
  { title: 'TavernDB-ACU-CustomExport-重要角色表-1', content: '| 芙林·哈洛 | 男 | 主角:契约者，嘴上否认承诺 | 复活 |' },
];

test('数据库插件：当前时间、地点、带时间的纪要、人际关系；记忆按时间从新到旧，标多久以前', async () => {
  const db = parseDatabase(ENTRIES);
  assert.equal(db.time, '2025-11-17 07:10');
  assert.equal(db.place, '卧室');
  assert.equal(db.events!.length, 2);
  assert.match(db.events![0]!.text, /确认关系/);
  assert.equal(db.roles![0]!.name, '芙林·哈洛');
  assert.match(db.roles![0]!.text, /契约者/);
  await refreshMemory(ENTRIES);
  assert.deepEqual(memoryInfo().sources, ['数据库']);
  const now = parseStoryTime('2025-11-17 07:10', null)!;
  const text = memoryText(now);
  assert.ok(text.indexOf('清晨') < text.indexOf('深夜'), '新的在前');
  assert.match(text, /2 天前/);
  assert.equal(agoText(now - 3 * 1440, now), '3 天前');
});

test('风格：八股和占有欲说法、同样的开场会被拦下；最近用得太多的说法会提示', () => {
  assert.match(styleProblem('他低笑一声说好', []) ?? '', /套路说法/);
  assert.match(styleProblem('敢走试试，别想跑', []) ?? '', /套路说法/);
  assert.equal(styleProblem('给你带了个小东西', []), null);
  assert.match(styleProblem('哈哈哈好啊那明天见', ['哈哈哈你又来了', '哈哈哈行吧', '在吗']) ?? '', /开场/);
  assert.deepEqual(overused(['真的假的啊', '我觉得真的假的', '真的假的', '好']).slice(0, 1), ['真的假的']);
  assert.equal(storyMeta('<s>[Phase|2|Malfunction]</s>').stage, '2 Malfunction');
});
