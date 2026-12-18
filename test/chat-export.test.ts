// 3.5 导出聊天记录：按会话导出成能读的文本
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, dmConvId, userAddContact, userCreatePerson, userDeleteMessage, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { exportableConvs, exportConv, exportFileNames, safeFileName } from '../src/core/chat-export.ts';
import { userSetClock } from '../src/core/clock.ts';
import { groupConvId, userCreateGroup, userGroupSend } from '../src/core/social.ts';
import type { EventSource, Person } from '../src/core/types.ts';
import { userRecall } from '../src/core/wechat.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm0' } };
const ctx = (source: EventSource = op): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });

function setup() {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同学' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userSetClock(a, ctx(), 'clk', { minutes: Date.UTC(2026, 2, 7, 23, 10) / 60000 });
  return { a, lin };
}

test('私聊：标题、条数、日期、时间、说话人；图片语音表情写成文字', () => {
  const { a, lin } = setup();
  userSendDm(a, ctx(), 'o1', lin.id, '到家了吗');
  userSendDm(a, ctx(), 'o2', lin.id, '楼下的猫', 'image');
  const r = applyProposals(a, [
    { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '刚到' } },
    { ref: 'm2', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { voice: '你明天几点出门' } },
  ] as never, ctx(reply));
  assert.ok(r.every(x => x.outcome === 'committed'), JSON.stringify(r));
  const ex = exportConv(a, chat, dmConvId(lin.id), { now: new Date(2026, 11, 18, 14, 41), version: '0.52.0' })!;
  assert.equal(ex.title, '林澈');
  assert.equal(ex.count, 4);
  const t = ex.text;
  assert.match(t, /^聊天记录：林澈\n/);
  assert.match(t, /共 4 条消息 · 剧情时间 2026年3月7日 星期六/);
  assert.match(t, /导出于 2026-12-18 14:41（SillyPhone Duo 0\.52\.0）/);
  assert.match(t, /—— 2026年3月7日 星期六 ——/);
  assert.match(t, /\d\d:\d\d 我：到家了吗/);
  assert.match(t, /我：\[图片\] 楼下的猫/);
  assert.match(t, /林澈：刚到/);
  assert.match(t, /林澈：\[语音 \d+″\] 你明天几点出门/);
  // 顺序和聊天里一样
  assert.ok(t.indexOf('到家了吗') < t.indexOf('刚到'));
});

test('删掉的不导出；撤回的只写“撤回了一条消息”，不带原文；备注名优先、开头写对方本名', () => {
  const { a, lin } = setup();
  a.contacts[lin.id]!.remark = '同桌';
  const s1 = userSendDm(a, ctx(), 'o1', lin.id, '这句会被删掉');
  const s2 = userSendDm(a, ctx(), 'o2', lin.id, '这句撤回了');
  userSendDm(a, ctx(), 'o3', lin.id, '留下的');
  assert.ok(s1.ok && s2.ok);
  userDeleteMessage(a, (s1 as { eventId: string }).eventId);
  userRecall(a, ctx(), 'rc', (s2 as { eventId: string }).eventId);
  const ex = exportConv(a, chat, dmConvId(lin.id))!;
  assert.equal(ex.title, '同桌');
  assert.match(ex.text, /对方：林澈/);
  assert.doesNotMatch(ex.text, /这句会被删掉/);
  assert.doesNotMatch(ex.text, /这句撤回了/);
  assert.match(ex.text, /〔你撤回了一条消息〕/);
  assert.match(ex.text, /我：留下的/);
  assert.equal(ex.count, 1);
  assert.doesNotMatch(ex.text, /导出于/);
});

test('群聊：成员、系统提示、每个人的名字', () => {
  const { a, lin } = setup();
  const xu = userCreatePerson(a, { name: '许宁安', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c2', xu.id);
  const g = userCreateGroup(a, ctx(), 'g1', '周末爬山', [lin.id, xu.id]);
  assert.ok(g.ok);
  const gid = String(a.events.find(e => e.type === 'group.create')!.payload.group);
  userGroupSend(a, ctx(), 'gs1', gid, '几点集合？');
  const ex = exportConv(a, chat, groupConvId(gid))!;
  assert.match(ex.text, /^聊天记录：周末爬山（群聊）/);
  assert.match(ex.text, /成员：我、林澈、许宁安/);
  assert.match(ex.text, /〔你创建了群聊，成员：林澈、许宁安〕/);
  assert.match(ex.text, /我：几点集合？/);
  assert.equal(ex.count, 1);
});

test('能导出的会话：没消息的不列，最近聊过的在前', () => {
  const { a, lin } = setup();
  const xu = userCreatePerson(a, { name: '许宁安', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c2', xu.id);
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c3', toby.id);
  userSendDm(a, ctx(), 'o1', xu.id, '早');
  userSendDm(a, ctx(), 'o2', lin.id, '在吗');
  userSendDm(a, ctx(), 'o3', lin.id, '借我下笔记');
  const list = exportableConvs(a, chat);
  assert.deepEqual(list.map(x => [x.title, x.count]), [['林澈', 2], ['许宁安', 1]]);
});

test('文件名：去掉不能用的字符、重名加序号', () => {
  assert.equal(safeFileName('a/b:c*?'), 'a_b_c__');
  assert.equal(safeFileName('  '), '聊天');
  assert.deepEqual(exportFileNames([{ title: '林澈' }, { title: '林澈' }, { title: '群' }]), ['林澈.txt', '林澈-2.txt', '群.txt']);
});
