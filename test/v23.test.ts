import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSetBlocked, type ApplyContext } from '../src/core/apply.ts';
import { callBlocker, callState, cleanSpoken, describeCall, RING_MS, userCallLog } from '../src/core/calls.ts';
import { setClock, storyNow, toMinutes } from '../src/core/clock.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import { mailState, userSendMail } from '../src/core/mail.ts';
import { buildMailPrompt } from '../src/core/mail-prompt.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [['m0', 0], ['m1', 0]].map(([mid, swipe], i) => ({ mid: String(mid), swipe: Number(swipe), isUser: i % 2 === 1, isSystem: false, text: '' })) };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const ctx = (source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: Date.now() });

function seed() {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌，话少' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  setClock(a, ctx({ kind: 'reply', requestId: 'm0', anchor: { mid: 'm0', swipe: 0 } }), { minutes: toMinutes('2026-03-09', '12:00')!, source: 'story' });
  return { a, lin };
}

test('外部来信：学校、外文（带翻译）进收件箱；冒充人物列表里的人会被拒绝；邮件发出就到', () => {
  const { a, lin } = seed();
  const r = applyProposals(
    a,
    [
      { type: 'mail.send', origin: 'npc_initiative', actor: 'ext', from: { name: '教务处', addr: 'jwc@s.edu' }, cat: 'school', subject: '调课通知', content: { text: '周四第5-6节调到周六上午，教室不变。' } } as any,
      { type: 'mail.send', origin: 'npc_initiative', actor: 'ext', from: { name: 'Emma', addr: 'e@x.uk' }, cat: 'personal', lang: 'en', subject: 'Hi', content: { text: 'Exams start next week, wish me luck!' }, translation: '下周考试，祝我好运！' } as any,
      { type: 'mail.send', origin: 'npc_initiative', actor: 'ext', from: { name: '林澈' }, content: { text: '冒充的人物来信内容内容' } } as any,
    ],
    ctx({ kind: 'refresh', requestId: 'r', anchor: { mid: 'm1' } }),
  );
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed', 'rejected']);
  const ms = mailState(a, chat).mails;
  assert.equal(ms.filter(m => m.from === 'ext').length, 2);
  assert.equal(ms.find(m => m.ext?.name === 'Emma')?.translation, '下周考试，祝我好运！');
  assert.ok(ms.every(m => m.delivered));
  // 写给任意地址
  assert.equal(userSendMail(a, ctx(), 'o1', { to: 'ext', style: 'email', subject: 'x', body: 'hello', ext: { name: '某公司', addr: 'bad' } }).ok, false);
  assert.ok(userSendMail(a, ctx(), 'o2', { to: 'ext', style: 'email', subject: 'x', body: 'hello', ext: { name: 'Emma', addr: 'e@x.uk' } }).ok);
  assert.ok(mailState(a, chat).mails.find(m => m.from === 'user')?.delivered);
  const inj = buildInjection(a, chat).text;
  assert.match(inj, /教务处（学校/);
  assert.match(inj, /中文意思：下周考试/);
  const pr = buildMailPrompt(a, chat, { charName: 'c', userName: '小雨', lore: '', persona: '高二学生', recentStory: [], mode: 'inbox' });
  assert.match(pr.user, /这些人不在这里写信）】\n林澈/);
  assert.match(pr.system, /不写广告垃圾邮件/);
  void lin;
});

test('电话：通话记录、未接留言、拒接后的消息、来电规则、提供给正文', () => {
  const { a, lin } = seed();
  assert.equal(callBlocker(a, lin.id), null);
  assert.equal(cleanSpoken('*看了眼表* 还在吃饭（笑）'), '还在吃饭');
  const t0 = storyNow(a, chat).minutes;
  userCallLog(a, ctx(), 'c1', { caller: 'user', with: lin.id, kind: 'voice', result: 'done', secs: 190, lines: [{ who: 'them', text: '喂？' }, { who: 'user', text: '吃了吗' }] });
  assert.equal(storyNow(a, chat).minutes - t0, 3, '通话按时长推进剧情时间');
  userCallLog(a, ctx(), 'c2', { caller: 'user', with: lin.id, kind: 'voice', result: 'declined', secs: 0, lines: [], after: '在开会，晚点说' });
  assert.equal(a.events.filter(e => e.type === 'dm.send' && e.actor === lin.id).length, 1);
  userCallLog(a, ctx(), 'c3', { caller: 'user', with: lin.id, kind: 'video', result: 'missed', secs: 0, lines: [], voicemail: { who: 'user', text: '回个电话' } });
  const st = callState(a, chat);
  assert.deepEqual(st.calls.map(c => c.result), ['missed', 'declined', 'done']);
  assert.match(describeCall(st.calls[0]!, () => '林澈'), /林澈没接，\{\{user\}\}留言：“回个电话”/);
  // 来电：一批最多一个；十分钟内不重复
  const src: EventSource = { kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm1' } };
  const r = applyProposals(a, [{ type: 'call.ring', origin: 'npc_initiative', actor: lin.id, call: 'voice', content: { text: '刚在上课，怎么了？' }, voicemail: '有事发消息' } as any, { type: 'call.ring', origin: 'npc_initiative', actor: lin.id, content: { text: '喂' } } as any], ctx(src));
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'rejected']);
  const ring = callState(a, chat).ringing!;
  assert.equal(ring.open, '刚在上课，怎么了？');
  assert.equal(callState(a, chat, Date.now() + RING_MS + 1).expired.length, 1);
  assert.equal(applyProposals(a, [{ type: 'call.ring', origin: 'npc_initiative', actor: lin.id, content: { text: '再打一次' } } as any], ctx(src))[0]!.outcome, 'rejected');
  userCallLog(a, ctx(), 'c4', { caller: lin.id, with: lin.id, kind: 'voice', result: 'missed', secs: 0, lines: [], ring: ring.ringId, voicemail: { who: 'them', text: ring.voicemail } });
  assert.equal(callState(a, chat).ringing, null);
  assert.equal(callState(a, chat, Date.now() + RING_MS + 1).expired.length, 0);
  // 正文里写到的通话
  assert.equal(applyProposals(a, [{ type: 'call.log', origin: 'extracted', actor: lin.id, call: 'voice', summary: '约好周六去图书馆' } as any], ctx({ kind: 'reply', requestId: 'm1', anchor: { mid: 'm1', swipe: 0 } }))[0]!.outcome, 'committed');
  const inj = buildInjection(a, chat).text;
  assert.match(inj, /通话 3 分钟/);
  assert.equal(callState(a, chat).calls[0]!.summary, '约好周六去图书馆');
  assert.match(buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [] }).user, /【通话记录（最近，只有通话的两个人知道）】/);
  userSetBlocked(a, ctx(), 'b', lin.id, true);
  assert.match(callBlocker(a, lin.id) ?? '', /拉黑/);
});
