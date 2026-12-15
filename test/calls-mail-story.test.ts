// 任务 2.4：正文里写到的电话、信和邮件收进手机，同一件事只收一次
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { callState, userCallLog } from '../src/core/calls.ts';
import { mailState } from '../src/core/mail.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource = op, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

function setup(): { a: Archive; lin: Person } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  return { a, lin };
}

test('正文里的未接来电：记成未接、带留言、标“正文里”；下一楼再提只记一次', () => {
  const { a, lin } = setup();
  const p = { type: 'call.log', origin: 'extracted', actor: lin.id, call: 'voice', result: 'missed', summary: '他打来两次你都没接', voicemail: '*叹气* 看到回我。' };
  assert.equal(applyProposals(a, [p] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [{ ...p, summary: '刚才他打过电话' }] as never, ctx(reply))[0]!.outcome, 'noop');
  const calls = callState(a, chat).calls;
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.result, 'missed');
  assert.equal(calls[0]!.caller, lin.id);
  assert.equal(calls[0]!.fromStory, true);
  assert.deepEqual(calls[0]!.voicemail, { who: 'them', text: '看到回我。' });
  // 接通的那通是另一件事
  assert.equal(applyProposals(a, [{ ...p, result: 'done', voicemail: undefined, mins: 12 }] as never, ctx(reply))[0]!.outcome, 'committed');
  const done = callState(a, chat).calls.find(c => c.result === 'done')!;
  assert.equal(done.secs, 720);
  assert.equal(done.voicemail, undefined);
});

test('你在手机上刚打过的电话，正文再写一遍不重复记', () => {
  const { a, lin } = setup();
  userCallLog(a, ctx(), 'call1', { caller: 'user', with: lin.id, kind: 'video', result: 'done', secs: 90, lines: [{ who: 'them', text: '喂？' }] });
  const r = applyProposals(a, [{ type: 'call.log', origin: 'extracted', actor: 'user', with: lin.id, call: 'video', summary: '视频聊了一会儿' }] as never, ctx(reply))[0]!;
  assert.equal(r.outcome, 'noop');
  assert.equal(callState(a, chat).calls.length, 1);
});

test('正文里已经发生的通话只能用 call.log；人物主动的 call.log 不收', () => {
  const { a, lin } = setup();
  assert.equal(applyProposals(a, [{ type: 'call.log', origin: 'npc_initiative', actor: lin.id, summary: 'x' }] as never, ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ type: 'call.ring', origin: 'extracted', actor: lin.id, content: { text: '喂' } }] as never, ctx(reply))[0]!.outcome, 'rejected');
});

test('人物在正文里写给你的信：短的转述也收、默认已送到、标“正文里”；再提一遍不重复', () => {
  const { a, lin } = setup();
  const p = { type: 'mail.send', origin: 'extracted', actor: lin.id, style: 'letter', subject: '', content: { text: '下周回来，等我。' } };
  assert.equal(applyProposals(a, [p] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [{ ...p, content: { text: '下周回来, 等我' } }] as never, ctx(reply))[0]!.outcome, 'noop');
  const ms = mailState(a, chat).mails;
  assert.equal(ms.length, 1);
  assert.equal(ms[0]!.fromStory, true);
  assert.equal(ms[0]!.delivered, true);
  // 人物主动写的信还是要够长
  assert.equal(applyProposals(a, [{ ...p, origin: 'npc_initiative', content: { text: '在吗' } }] as never, ctx(reply))[0]!.outcome, 'rejected');
});

test('正文里一封信又被提起（转述的是其中一段）：算同一封', () => {
  const { a, lin } = setup();
  const long = '面试时间改到周四上午十点，地点在三楼会议室，记得带作品集。';
  assert.equal(applyProposals(a, [{ type: 'mail.send', origin: 'extracted', actor: lin.id, style: 'email', subject: '面试改时间', content: { text: long } }] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [{ type: 'mail.send', origin: 'extracted', actor: lin.id, style: 'email', content: { text: '面试时间改到周四上午十点' } }] as never, ctx(reply))[0]!.outcome, 'noop');
  assert.equal(applyProposals(a, [{ type: 'mail.send', origin: 'extracted', actor: lin.id, style: 'email', subject: '面试改时间', content: { text: '换了个说法的同一封' } }] as never, ctx(reply))[0]!.outcome, 'noop');
});

test('你在正文里写的信：正文里有原文才记（书信要走一天），找不到原文不替你编', () => {
  const { a, lin } = setup();
  const text = '见字如面。这边下了第一场雪。';
  const story = `我坐在桌前写：“见字如面。这边下了第一场雪。”然后把信封好寄了出去。`;
  const p = { type: 'mail.send', origin: 'extracted', actor: 'user', to: lin.id, style: 'letter', content: { text } };
  assert.equal(applyProposals(a, [{ ...p, content: { text: '这边一直在下雨，想你。' } }] as never, ctx(reply, { storyText: story }))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [p] as never, ctx(reply, { storyText: story }))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [p] as never, ctx(reply, { storyText: story }))[0]!.outcome, 'noop');
  const m = mailState(a, chat).mails[0]!;
  assert.equal(m.from, 'user');
  assert.equal(m.to, lin.id);
  assert.equal(m.fromStory, true);
  assert.equal(m.arrive - m.at, 24 * 60);
  // 不是正文提取的“你写的信”照旧不收
  assert.equal(applyProposals(a, [{ ...p, origin: 'npc_initiative' }] as never, ctx(reply, { storyText: story }))[0]!.outcome, 'rejected');
});

test('正文里学校寄来的邮件：同一封只收一次', () => {
  const { a } = setup();
  const p = { type: 'mail.send', origin: 'extracted', actor: 'ext', from: { name: '教务处', addr: 'office@school.edu' }, cat: 'school', subject: '期末考试安排', content: { text: '期末考试将于下周一开始。' } };
  assert.equal(applyProposals(a, [p] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(applyProposals(a, [p] as never, ctx(reply))[0]!.outcome, 'noop');
  // 别的机构同样主题的是另一封
  assert.equal(applyProposals(a, [{ ...p, from: { name: '学生会', addr: '' } }] as never, ctx(reply))[0]!.outcome, 'committed');
  assert.equal(mailState(a, chat).mails.length, 2);
});
