// 5.3 旧存档自动迁移：缺的补上、形状不对的修好，好好的存档一点不动
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloneArchive, createArchive, lastMigrateFixes, loadArchive } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { migrateArchive } from '../src/core/migrate.ts';
import type { Archive, Person } from '../src/core/types.ts';

const ctx: ApplyContext = { chat: { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] }, source: { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } }, limits: DEFAULT_LIMITS, now: 1 };

function good(): Archive {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  userAddContact(a, ctx, 'c1', lin.id);
  userSendDm(a, ctx, 's1', lin.id, '明天见');
  a.notes = [{ id: 'n1', title: '买菜', text: '', created: 1, updated: 1 }];
  return a;
}

test('好好的存档：迁移前后一模一样，没有修补记录', () => {
  const a = good();
  const r = migrateArchive(cloneArchive(a));
  assert.deepEqual(r.archive, a);
  assert.deepEqual(r.fixes, []);
});

test('很早的存档（没有本地删除、撤销、回收站、谱系这些字段）：补成空的，照常能读', () => {
  const a = good() as unknown as Record<string, unknown>;
  delete a.deletedEvents;
  delete a.revokedEvents;
  delete a.ops;
  delete a.lineage;
  const r = loadArchive(a, 'i');
  assert.equal(r.kind, 'same');
  if (r.kind !== 'same') return;
  assert.deepEqual(r.archive.deletedEvents, []);
  assert.deepEqual(r.archive.revokedEvents, []);
  assert.deepEqual(r.archive.ops, {});
  assert.deepEqual(r.archive.lineage, []);
  assert.equal(r.archive.events.length, (a.events as unknown[]).length);
});

test('人物少了别名、联系人对不上人、会话缺字段：修好；没有名字的人物拿掉并记下', () => {
  const a = good() as unknown as Record<string, any>;
  const lin = Object.keys(a.people)[0]!;
  delete a.people[lin].aliases;
  a.people.p_bad = { id: 'p_bad', summary: '没名字' };
  a.contacts.p_ghost = { personId: 'p_ghost', app: 'messages', blocked: false, pinned: false, muted: false, addedSeq: 1 };
  a.convs[`dm_${lin}`].readSeq = undefined;
  a.convs.grp_x = { id: 'grp_x', personId: 'x' };
  const r = migrateArchive(a as Archive);
  assert.deepEqual(r.archive.people[lin]!.aliases, []);
  assert.ok(!r.archive.people.p_bad);
  assert.ok(!r.archive.contacts.p_ghost);
  assert.equal(r.archive.convs[`dm_${lin}`]!.readSeq, 0);
  assert.equal(r.archive.convs.grp_x!.kind, 'group');
  assert.equal(r.archive.convs.grp_x!.hidden, false);
  assert.equal(r.fixes.length, 2);
});

test('事件：坏掉的、重复编号的拿掉；缺内容的补空；序号落后时补上', () => {
  const a = good() as unknown as Record<string, any>;
  const e = a.events[0];
  const orig = a.events.map((x: any) => x.id);
  a.events.push(null, { type: 'dm.send' }, { ...e }, { id: 'e2', type: 'dm.send', seq: 9, actor: 'user', status: 'committed', origin: 'user', createdAt: 1 });
  a.seq = 2;
  const r = migrateArchive(a as Archive);
  assert.deepEqual(r.archive.events.map(x => x.id), [...orig, 'e2']);
  const e2 = r.archive.events.find(x => x.id === 'e2')!;
  assert.deepEqual(e2.payload, {});
  assert.equal(e2.source.kind, 'phone_op');
  assert.equal(r.archive.seq, 9);
  assert.ok(r.fixes.some(f => f.includes('3 条')));
  assert.ok(r.fixes.some(f => f.includes('序号')));
});

test('可选字段形状不对（回收站是对象、备忘录是字符串、记账没有条目）：清掉或补上，不报错', () => {
  const a = good() as unknown as Record<string, any>;
  a.trash = { x: 1 };
  a.notes = 'oops';
  a.bills = { budget: 100 };
  a.me = 'x';
  a.deletedEvents = ['a', 3, null];
  const r = migrateArchive(a as Archive);
  assert.equal(r.archive.trash, undefined);
  assert.equal(r.archive.notes, undefined);
  assert.deepEqual(r.archive.bills, { budget: 100, items: [] });
  assert.equal(r.archive.me, undefined);
  assert.deepEqual(r.archive.deletedEvents, ['a']);
});

test('整张表坏了（people 是列表、events 是对象）：重建为空，存档还能打开', () => {
  const r = loadArchive({ v: 1, archiveId: 'arc_1', boundIntegrity: 'i', people: [], events: {}, convs: null }, 'i');
  assert.equal(r.kind, 'same');
  if (r.kind !== 'same') return;
  assert.deepEqual(r.archive.people, {});
  assert.deepEqual(r.archive.events, []);
  assert.deepEqual(r.archive.convs, {});
  assert.equal(r.archive.epoch, 1);
  assert.ok(lastMigrateFixes.length >= 2);
});

test('比插件新的存档版本：照旧不读、不覆盖', () => {
  const r = loadArchive({ ...good(), v: 99 }, 'i');
  assert.equal(r.kind, 'unsupported');
});
