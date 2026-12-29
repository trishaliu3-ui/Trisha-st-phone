// 5.3 删除后悔一次：只改回这次删除动过的地方；之后别处有新变化不影响，删掉的东西又被动过才撤不回
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloneArchive, createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userDeleteMessage, userDeletePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { changedKeys, makeUndo, same, undoInto, undoState, UNDO_KEEP_MS } from '../src/core/undo.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx: ApplyContext = { chat, source: op, limits: DEFAULT_LIMITS, now: 1 };

function base(): { a: Archive; lin: Person; tob: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同学' }) as Person;
  const tob = userCreatePerson(a, { name: '托比·莫兰', summary: '邻居' }) as Person;
  userAddContact(a, ctx, 'c1', lin.id);
  userAddContact(a, ctx, 'c2', tob.id);
  userSendDm(a, ctx, 's1', lin.id, '明天见');
  userSendDm(a, ctx, 's2', tob.id, '借我个梯子');
  return { a, lin, tob };
}

/** 模拟一次提交：在副本上改，改完的副本当新的存档 */
function commit(a: Archive, fn: (d: Archive) => void): Archive {
  const d = cloneArchive(a);
  fn(d);
  d.rev = a.rev + 1;
  return d;
}

test('same：键的顺序、值为 undefined 的键不算不同', () => {
  assert.ok(same({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }));
  assert.ok(same({ a: 1, x: undefined }, { a: 1 }));
  assert.ok(!same([1, 2], [2, 1]));
  assert.ok(!same({ a: 1 }, { a: '1' }));
});

test('彻底删除联系人后撤销：人物、联系人、会话都回来', () => {
  const { a, lin } = base();
  const after = commit(a, d => userDeletePerson(d, lin.id, 'all'));
  assert.deepEqual(changedKeys(a, after).sort(), ['contacts', 'convs', 'people']);
  const u = makeUndo(a, after, '删除了 林澈')!;
  const d = cloneArchive(after);
  assert.deepEqual(undoInto(d, u), { ok: true });
  assert.ok(d.people[lin.id] && d.contacts[lin.id]);
  assert.ok(same(d.convs, a.convs));
});

test('删除后别人发来新消息、别的会话已读：照样能撤销，新消息还在', () => {
  const { a, lin, tob } = base();
  const after = commit(a, d => userDeletePerson(d, lin.id, 'all'));
  const u = makeUndo(a, after, '删除了 林澈')!;
  const later = commit(after, d => {
    userSendDm(d, ctx, 's3', tob.id, '梯子在楼下');
  });
  const d = cloneArchive(later);
  assert.deepEqual(undoInto(d, u), { ok: true });
  assert.ok(d.people[lin.id]);
  assert.equal(d.events.length, later.events.length, '后来的新消息没被撤掉');
  assert.ok(d.events.some(e => e.payload.text === '梯子在楼下'));
});

test('删掉的东西后来又被动过（又和这个人聊上了）：撤不回，不改存档', () => {
  const { a, lin } = base();
  const after = commit(a, d => userDeletePerson(d, lin.id, 'contact'));
  const u = makeUndo(a, after, '删除了联系人 林澈')!;
  const later = commit(after, d => {
    userAddContact(d, ctx, 'c9', lin.id);
  });
  const d = cloneArchive(later);
  const r = undoInto(d, u);
  assert.equal(r.ok, false);
  assert.ok(same(d, later), '撤不回时存档原样');
});

test('编号列表（本地删除）和有 id 的列表（事件）都能改回，删掉的放回原来的位置', () => {
  const { a } = base();
  const e0 = a.events.find(e => e.type === 'dm.send')!;
  const after = commit(a, d => userDeleteMessage(d, e0.id));
  const u = makeUndo(a, after, '删除了一条消息')!;
  const d = cloneArchive(after);
  assert.equal(undoInto(d, u).ok, true);
  assert.deepEqual(d.deletedEvents, []);
  assert.deepEqual(d.trash ?? [], []);

  // 从列表中间删掉一条（像删备忘录），撤销后回到原位
  const b = createArchive('i');
  b.notes = [1, 2, 3].map(n => ({ id: `n${n}`, title: `第${n}条`, text: '', created: n, updated: n })) as Archive['notes'];
  const b2 = commit(b, d2 => (d2.notes = d2.notes!.filter(n => n.id !== 'n2')));
  const b3 = commit(b2, d2 => d2.notes!.push({ id: 'n4', title: '新的', text: '', created: 4, updated: 4 } as never));
  const ub = makeUndo(b, b2, '删除了备忘录')!;
  const db = cloneArchive(b3);
  assert.equal(undoInto(db, ub).ok, true);
  assert.deepEqual(db.notes!.map(n => n.id), ['n1', 'n2', 'n3', 'n4']);
});

test('本来没有的字段：撤销后也不留空壳；存档编号、rev 不跟着变', () => {
  const a = createArchive('i');
  const after = commit(a, d => (d.favs = [{ id: 'f1' } as never]));
  const u = makeUndo(a, after, 'x')!;
  const d = cloneArchive(after);
  undoInto(d, u);
  assert.equal(d.favs, undefined);
  assert.equal(d.rev, after.rev);
  assert.equal(d.archiveId, a.archiveId);
});

test('没改动不留撤销；换了聊天、太久了就不再提供', () => {
  const a = createArchive('i');
  assert.equal(makeUndo(a, commit(a, () => undefined), 'x'), null);
  const after = commit(a, d => (d.notes = []));
  const u = makeUndo(a, after, 'x', 1000)!;
  assert.equal(undoState(u, after, 2000), 'ok');
  assert.equal(undoState(u, after, 1000 + UNDO_KEEP_MS + 1), 'expired');
  assert.equal(undoState(u, createArchive('j'), 2000), 'other-chat');
  assert.equal(undoState(null, after), 'none');
  const other = createArchive('j');
  assert.equal(undoInto(other, u).ok, false);
});
