// 3.6 收起后的小手机：待确认标记、来电、小图标的样子
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { launcherFace, pendingLine, pendingNudge, pendingSpots, pendingTotal, updateDoneNote, type PendingSpot } from '../src/core/collapsed.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }, { mid: 'm1', swipe: 0, isUser: true, isSystem: false, text: '' }, { mid: 'm2', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource = op, userInput?: string): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...(userInput !== undefined ? { userInput } : {}) });

test('没有待确认时是空的；正文里你回的话对不上原文时，那个会话算一处待确认', () => {
  const a = createArchive('c1');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同学' }) as Person;
  userAddContact(a, ctx(), 'add', lin.id);
  assert.deepEqual(pendingSpots(a, chat), []);
  const r = applyProposals(a, [{ type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin.id, content: { text: '其实我一直在等你', quote: true } }] as never, ctx(reply, '我给林澈发了条消息'));
  assert.equal(r[0]?.outcome, 'needs_info');
  const spots = pendingSpots(a, chat);
  assert.equal(spots.length, 1);
  assert.equal(spots[0]!.kind, 'conv');
  assert.equal(spots[0]!.title, '林澈');
  assert.equal(spots[0]!.n, 1);
  assert.equal(spots[0]!.group, false);
  assert.ok(spots[0]!.key);
});

test('一句话说清楚在等什么；几处时说还有几处', () => {
  const one: PendingSpot[] = [{ kind: 'conv', key: 'dm:p1', title: '林澈', n: 2 }];
  assert.equal(pendingTotal(one), 2);
  assert.equal(pendingLine(one), '正文里你好像回了林澈 2 句，点开确认要不要记进手机');
  const many: PendingSpot[] = [...one, { kind: 'moments', title: '朋友圈', n: 1 }, { kind: 'pay', title: '钱包', n: 3 }];
  assert.equal(pendingTotal(many), 6);
  assert.match(pendingLine(many), /还有 2 处/);
  assert.equal(pendingLine([{ kind: 'pay', title: '钱包', n: 1 }]), '正文里写到你花了 1 笔钱，点开确认要不要记进手机');
  assert.equal(pendingLine([]), '');
});

test('小图标：未读红标、待确认黄标、在响、正在更新；数字超过 99 写 99+', () => {
  const idle = launcherFace({ unread: 0, pending: 0 });
  assert.deepEqual([idle.badge, idle.pend, idle.tone], ['', '', 'idle']);
  assert.equal(idle.title, 'SillyPhone Duo · 特蕾莎小手机（Alt+P）');
  const f = launcherFace({ unread: 120, pending: 2 });
  assert.equal(f.badge, '99+');
  assert.equal(f.pend, '2');
  assert.match(f.title, /2 条待确认/);
  assert.match(f.title, /120 条未读/);
  const ring = launcherFace({ unread: 1, pending: 0, ringing: { name: '林澈', video: true }, busy: '正在从正文更新…' });
  assert.equal(ring.tone, 'ring');
  assert.match(ring.title, /^林澈邀请你视频通话/);
  assert.equal(launcherFace({ unread: 0, pending: 0, busy: '正在从正文更新…' }).tone, 'busy');
});

test('待确认变多才弹横幅，同一批只弹一次', () => {
  const spots: PendingSpot[] = [{ kind: 'conv', key: 'dm:p1', title: '林澈', n: 1 }];
  assert.deepEqual(pendingNudge(0, spots), { title: '1 条待确认', text: '正文里你好像回了林澈 1 句，点开确认要不要记进手机' });
  assert.equal(pendingNudge(1, spots), null);
  assert.equal(pendingNudge(3, spots), null);
  assert.equal(pendingNudge(0, []), null);
  assert.equal(pendingNudge(1, [...spots, { kind: 'moments', title: '朋友圈', n: 1 }])?.title, '2 条待确认');
});

test('收起时更新好了：有新东西才弹，说新增了什么', () => {
  assert.deepEqual(updateDoneNote('从正文更新：新增 2 条（私聊消息、朋友圈）'), { app: '从正文更新', title: '手机更新好了', text: '新增 2 条（私聊消息、朋友圈）' });
  assert.equal(updateDoneNote('新增 1 条消息')?.text, '新增 1 条消息');
  assert.equal(updateDoneNote('暂无新内容'), null);
  assert.equal(updateDoneNote('正文后更新结果已过期，已丢弃'), null);
  assert.equal(updateDoneNote('收到 1 封信，在“信笺”里看看'), null);
});

test('快速回复回谁（3.7c）：最后一句是对方说的、最新的那个；你回过了就不算；免打扰的不算', async () => {
  const { quickReplyTarget } = await import('../src/core/collapsed.ts');
  const { userSendDm } = await import('../src/core/apply.ts');
  const a = createArchive('c1');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同学' }) as Person;
  const xu = userCreatePerson(a, { name: '许宁安', summary: '学姐' }) as Person;
  userAddContact(a, ctx(), 'add-lin', lin.id);
  userAddContact(a, ctx(), 'add-xu', xu.id);
  assert.equal(quickReplyTarget(a, chat), null);
  applyProposals(a, [{ type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '在吗' } }] as never, ctx(reply));
  applyProposals(a, [{ type: 'dm.send', origin: 'npc_initiative', actor: xu.id, to: 'user', content: { text: '明天社团活动别忘了' } }] as never, ctx(reply));
  const t = quickReplyTarget(a, chat);
  assert.equal(t?.title, '许宁安');
  assert.equal(t?.last, '明天社团活动别忘了');
  assert.equal(t?.group, false);
  // 回了许宁安：轮到林澈
  userSendDm(a, ctx(), 'op-r1', xu.id, '记得', 'text');
  assert.equal(quickReplyTarget(a, chat)?.title, '林澈');
  // 林澈免打扰：没人要回
  a.contacts[lin.id]!.muted = true;
  assert.equal(quickReplyTarget(a, chat), null);
});
