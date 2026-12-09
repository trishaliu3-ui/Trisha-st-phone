import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, projectArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userConfirmPending, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { friendRequests, groupStates, userCreateGroup, userKickFromGroup, userLeaveGroup, userRenameGroup, userRespondFriendRequest, userSendFriendRequest } from '../src/core/social.ts';
import { Store } from '../src/core/store.ts';
import type { EventSource, Person } from '../src/core/types.ts';
import { convMessages } from '../src/core/views.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat0 = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
const chat1 = chatOf(['m0', 0], ['m1', 0], ['m2', 1]);
const op: EventSource = { kind: 'phone_op', requestId: 'o', anchor: { mid: 'm1' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource, chat: ChatView, userInput?: string): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...(userInput ? { userInput } : {}) });

test('正文里认识的新人物和联系人，随那条回复被重新生成而消失，切回来又出现', async () => {
  const a = createArchive('i');
  let chat = chat0;
  const store = new Store('k', a, { save: async () => {} }, () => chat);
  await store.commit(d => ({
    changed: true,
    value: applyProposals(
      d,
      [
        { ref: 'n', type: 'person.create', origin: 'extracted', person: { name: '苏晚', summary: '新室友' } },
        { ref: 'c', type: 'contact.add', origin: 'extracted', to: '$n' },
      ],
      ctx(reply, chat),
    ),
  }));
  assert.equal(Object.keys(projectArchive(store.state, chat0).contacts).length, 1);
  chat = chat1; // 重新生成了 m2
  const p1 = projectArchive(store.state, chat1);
  assert.equal(Object.keys(p1.people).length, 0);
  assert.equal(Object.keys(p1.contacts).length, 0);
  // 在新回复里再次提交别的东西，不能把失效的人物永久删掉
  await store.commit(d => ({ changed: true, value: userCreatePerson(d, { name: '手动', summary: '' }) }));
  assert.equal(Object.keys(projectArchive(store.state, chat0).contacts).length, 1);
  // 失效期间，模型不能给“已不存在”的联系人发私聊
  const pid = Object.values(store.state.people).find(p => p.name === '苏晚')!.id;
  const r = await store.commit(d => ({ changed: false, value: applyProposals(d, [{ type: 'dm.send', origin: 'npc_initiative', actor: pid, to: 'user', content: { text: 'hi' } }], ctx(reply, chat1)) }));
  assert.equal(r[0]?.outcome, 'rejected');
});

test('好友申请：玩家发出 → 人物接受后才成为联系人；不能重复申请', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  assert.ok(userSendFriendRequest(a, ctx(op, chat0), 'q1', lin.id, '我是新同学').ok);
  assert.equal(userSendFriendRequest(a, ctx(op, chat0), 'q2', lin.id, '').ok, false);
  assert.equal(a.contacts[lin.id], undefined);
  const r = applyProposals(a, [{ type: 'contact.respond', actor: lin.id, action: 'accept' }, { type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '你好' } }], ctx(reply, chat0));
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed']);
  assert.ok(a.contacts[lin.id]);
  assert.equal(friendRequests(a, chat0)[0]?.status, 'accepted');
});

test('人物发来的好友申请由玩家决定；忽略后不会成为联系人', () => {
  const a = createArchive('i');
  const su = userCreatePerson(a, { name: '苏晚', summary: '' }) as Person;
  applyProposals(a, [{ type: 'contact.request', actor: su.id, content: { text: '加个好友呀' } }], ctx(reply, chat0));
  const req = friendRequests(a, chat0)[0]!;
  assert.equal(req.to, 'user');
  assert.ok(userRespondFriendRequest(a, ctx(op, chat0), 'x', req.eventId, false).ok);
  assert.equal(a.contacts[su.id], undefined);
  assert.equal(userRespondFriendRequest(a, ctx(op, chat0), 'y', req.eventId, true).ok, false);
});

test('群：群主才能移出成员；改名；被移出的人不能再发言；剧情里建的群玩家不是群主', () => {
  const a = createArchive('i');
  const p = ['甲', '乙', '丙'].map(n => userCreatePerson(a, { name: n, summary: '' }) as Person);
  for (const x of p) userAddContact(a, ctx(op, chat0), `c${x.id}`, x.id);
  userCreateGroup(a, ctx(op, chat0), 'g', '小组', p.map(x => x.id));
  const gid = [...groupStates(a, chat0).keys()][0]!;
  assert.ok(userKickFromGroup(a, ctx(op, chat0), 'k', gid, [p[0]!.id]).ok);
  assert.ok(userRenameGroup(a, ctx(op, chat0), 'rn', gid, '新小组').ok);
  const g = groupStates(a, chat0).get(gid)!;
  assert.equal(g.name, '新小组');
  assert.ok(!g.members.includes(p[0]!.id));
  const r = applyProposals(a, [{ type: 'group.send', group: gid, actor: p[0]!.id, content: { text: '我还在吗' } }], ctx(reply, chat0));
  assert.equal(r[0]?.outcome, 'rejected');
  const sys = convMessages(a, chat0, `grp_${gid}`).filter(m => m.kind === 'system').map(m => m.text);
  assert.ok(sys.some(t => t.includes('移出')) && sys.some(t => t.includes('新小组')));

  applyProposals(a, [{ ref: 'q', type: 'group.create', origin: 'extracted', name: '班级群', members: [p[1]!.id, p[2]!.id] }], ctx(reply, chat0));
  const other = [...groupStates(a, chat0).values()].find(x => x.name === '班级群')!;
  assert.equal(userKickFromGroup(a, ctx(op, chat0), 'k2', other.id, [p[1]!.id]).ok, false);
});

test('正文里提到的群消息待确认：确认时还在群里才发送', () => {
  const a = createArchive('i');
  const p = ['甲', '乙'].map(n => userCreatePerson(a, { name: n, summary: '' }) as Person);
  for (const x of p) userAddContact(a, ctx(op, chat0), `c${x.id}`, x.id);
  userCreateGroup(a, ctx(op, chat0), 'g', '小组', p.map(x => x.id));
  const gid = [...groupStates(a, chat0).keys()][0]!;
  const r = applyProposals(a, [{ type: 'group.send', origin: 'extracted', group: gid, actor: 'user', content: { text: '明天几点集合', quote: true } }], ctx(reply, chat0, '我在群里问了句'));
  assert.equal(r[0]?.outcome, 'needs_info');
  userLeaveGroup(a, ctx(op, chat0), 'l', gid);
  assert.equal(userConfirmPending(a, r[0]!.eventId!, undefined, chat0).ok, false);
});
