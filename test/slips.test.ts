import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, storyDeletedIds, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { lateNight, readSlip, regretDeleteAt, slipDelayMs } from '../src/core/slips.ts';
import { dueSlips, nextSlipIn, openSlips, settleSlips } from '../src/core/slips-due.ts';
import { momentStates, userCreateGroup } from '../src/core/social.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { convMessages } from '../src/core/views.ts';
import { recalledMap } from '../src/core/wechat.ts';

const chat: ChatView = { messages: ['m0', 'm1', 'm2'].map((mid, i) => ({ mid, swipe: 0, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const repSrc: EventSource = { kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (extra: Partial<ApplyContext> = {}, source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1000, ...extra });
const on = (extra: Partial<ApplyContext> = {}) => ctx({ humanSlips: true, ...extra }, repSrc);

function setup(time = '20:00'): { a: Archive; lin: Person; zhou: Person; gid: string } {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const zhou = userCreatePerson(a, { name: '周屿', summary: '' }) as Person;
  for (const [i, p] of [lin, zhou].entries()) userAddContact(a, ctx(), `c${i}`, p.id);
  setClock(a, ctx(), { minutes: toMinutes('2026-03-09', time)!, source: 'story' });
  userCreateGroup(a, ctx(), 'g', '三班', [lin.id, zhou.id]);
  const gid = String(a.events.find(e => e.type === 'group.create')!.payload.group);
  return { a, lin, zhou, gid };
}

test('纯逻辑：深夜、延迟、读 slip、第二天睡醒的时间', () => {
  assert.equal(lateNight(23 * 60), true);
  assert.equal(lateNight(3 * 60), true);
  assert.equal(lateNight(6 * 60), false);
  assert.equal(lateNight(21 * 60 + 59), false);
  for (const s of ['a', 'b', 'c']) {
    const t = slipDelayMs('typo', s);
    assert.ok(t >= 4000 && t <= 12000);
    const r = slipDelayMs('regret', s);
    assert.ok(r >= 40000 && r <= 110000);
  }
  const base = { where: 'dm' as const, text: '明天见咯', minuteOfDay: 20 * 60, seed: 'x' };
  assert.equal(readSlip('typo', base), null); // 打错字要有改好的那句
  assert.equal(readSlip('typo', { ...base, fix: '明天见咯' }), null); // 改好的和原来一样不算
  assert.deepEqual(readSlip('typo', { ...base, fix: '明天见啦' })?.fix, '明天见啦');
  assert.equal(readSlip('typo', { ...base, msgKind: 'voice', fix: 'x' }), null);
  assert.equal(readSlip('wrong', base)?.kind, 'wrong');
  assert.equal(readSlip({ kind: 'wrong', fix: '发错了' }, base)?.fix, '发错了');
  assert.equal(readSlip('regret', base), null); // 不是深夜
  assert.equal(readSlip('regret', { ...base, minuteOfDay: 1 * 60 })?.kind, 'regret');
  assert.equal(readSlip('regret', { ...base, minuteOfDay: null }), null);
  assert.equal(readSlip('typo', { ...base, where: 'moment', fix: 'x', minuteOfDay: 60 }), null); // 朋友圈只有深夜冲动
  assert.equal(readSlip('regret', { ...base, where: 'moment', minuteOfDay: 60 })?.afterMs, undefined);
  assert.equal(readSlip('乱写', base), null);
  // 23:30 发的、作息 00:30-07:30：第二天 7:30 删；凌晨 6:00 发的：至少过 3 小时，按第二天
  const d = 10 * 1440;
  assert.equal(regretDeleteAt(d + 23 * 60 + 30, '00:30-07:30'), d + 1440 + 7 * 60 + 30);
  assert.equal(regretDeleteAt(d + 2 * 60), d + 8 * 60);
  assert.equal(regretDeleteAt(d + 6 * 60), d + 1440 + 8 * 60);
});

test('打错字：先显示打错的，到点撤回、再发改好的；只收一次', () => {
  const { a, lin } = setup();
  const res = applyProposals(a, [{ ref: 'm1', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '我到楼下了，你下来吧吧' }, slip: 'typo', fix: '我到楼下了，你下来吧' }], on());
  assert.equal(res[0]!.outcome, 'committed');
  const e = a.events.find(x => x.id === res[0]!.eventId)!;
  assert.equal((e.payload.slip as { kind: string }).kind, 'typo');
  assert.equal(openSlips(a, chat).length, 1);
  const wait = nextSlipIn(a, chat, 1000)!;
  assert.ok(wait >= 4000 && wait <= 12000);
  assert.equal(dueSlips(a, chat, 1000 + wait - 1).length, 0);
  const made = settleSlips(a, ctx(), 1000 + wait);
  assert.deepEqual(made.map(x => x.type), ['msg.recall', 'dm.send']);
  assert.equal(made[1]!.payload.text, '我到楼下了，你下来吧');
  assert.equal(made[1]!.payload.fixOf, e.id);
  assert.ok(recalledMap(a, chat).has(e.id));
  assert.equal(settleSlips(a, ctx(), 1000 + wait + 99999).length, 0);
  const msgs = convMessages(a, chat, `dm_${lin.id}`);
  assert.deepEqual(msgs.slice(-2).map(m => m.text), ['“林澈”撤回了一条消息', '我到楼下了，你下来吧']);
  // 给模型看的：撤回那条写着“打错字了”
  const pr = buildUpdatePrompt(a, chat, { mode: 'phone_reply', charName: 'c', userName: '小雨', lore: '', recentStory: [], scopePersonId: lin.id });
  assert.match(pr.user, /撤回了一条消息（原内容：我到楼下了，你下来吧吧，打错字了/);
});

test('关着开关、一批第二次、最近手滑过：去掉 slip，消息照发', () => {
  const { a, lin, zhou } = setup();
  const r0 = applyProposals(a, [{ ref: 'm1', type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '在吗在吗' }, slip: 'wrong' }], ctx({}, repSrc));
  assert.equal(r0[0]!.outcome, 'committed');
  assert.equal(a.events.find(x => x.id === r0[0]!.eventId)!.payload.slip, undefined);
  const r1 = applyProposals(a, [
    { ref: 'm1', type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '周末那个事别跟她说' }, slip: 'wrong', fix: '发错了' },
    { ref: 'm2', type: 'dm.send', origin: 'npc_initiative', actor: zhou.id, to: 'user', content: { text: '明天打球吗' }, slip: 'wrong' },
  ], on());
  assert.deepEqual(r1.map(x => x.outcome), ['committed', 'committed']);
  assert.ok(a.events.find(x => x.id === r1[0]!.eventId)!.payload.slip);
  assert.equal(a.events.find(x => x.id === r1[1]!.eventId)!.payload.slip, undefined);
  // 林澈刚手滑过，下一批不再手滑
  const r2 = applyProposals(a, [{ ref: 'm3', type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '刚才那条别看' }, slip: 'wrong' }], on());
  assert.equal(a.events.find(x => x.id === r2[0]!.eventId)!.payload.slip, undefined);
  // 发错：撤回、补一句
  const made = settleSlips(a, ctx(), 10 ** 9);
  assert.deepEqual(made.map(x => [x.type, x.payload.text ?? '']), [['msg.recall', ''], ['dm.send', '发错了']]);
});

test('群里发错、打了字没发：群里撤回给模型看得到，typing.abandon 只在开着时收', () => {
  const { a, lin, zhou, gid } = setup();
  const off = applyProposals(a, [{ ref: 't0', type: 'typing.abandon', actor: lin.id }], ctx({}, repSrc));
  assert.equal(off[0]!.outcome, 'rejected');
  const r = applyProposals(a, [{ ref: 'g1', type: 'group.send', origin: 'npc_initiative', actor: zhou.id, group: gid, content: { text: '老师今天又拖堂了烦死' }, slip: 'wrong', fix: '发错群了' }], on());
  assert.equal(r[0]!.outcome, 'committed');
  settleSlips(a, ctx(), 10 ** 9);
  const pr = buildUpdatePrompt(a, chat, { mode: 'phone_reply', charName: 'c', userName: '小雨', lore: '', recentStory: [], scopeGroupId: gid });
  assert.match(pr.user, /老师今天又拖堂了烦死（已撤回，发错地方了/);
  assert.match(pr.user, /周屿：发错群了/);
  // 打了字没发：还没聊过天的不算；私聊、群里都行（不同的人），聊天里不留东西
  assert.equal(applyProposals(a, [{ ref: 't9', type: 'typing.abandon', actor: lin.id }], on())[0]!.outcome, 'rejected');
  userSendDm(a, ctx(), 'u1', lin.id, '在干嘛');
  const t = applyProposals(a, [{ ref: 't1', type: 'typing.abandon', actor: lin.id }], on());
  assert.equal(t[0]!.outcome, 'committed');
  const t2 = applyProposals(a, [{ ref: 't2', type: 'typing.abandon', actor: lin.id, group: gid }], on());
  assert.equal(t2[0]!.outcome, 'rejected'); // 林澈刚犹豫过
  const before = convMessages(a, chat, `dm_${lin.id}`).length;
  assert.equal(convMessages(a, chat, `dm_${lin.id}`).length, before);
  const pr2 = buildUpdatePrompt(a, chat, { mode: 'phone_reply', charName: 'c', userName: '小雨', lore: '', recentStory: [], scopePersonId: lin.id });
  assert.match(pr2.user, /林澈 打了字又没发出去/);
});

test('深夜冲动：消息一两分钟后撤回；朋友圈第二天睡醒删掉，跟着剧情时间', () => {
  const { a, lin, zhou } = setup('23:40');
  a.people[zhou.id]!.online = { sleep: '01:00-08:30' };
  const r = applyProposals(a, [
    { ref: 'p1', type: 'moment.post', origin: 'npc_initiative', actor: zhou.id, content: { text: '有些话说出口就收不回了' }, slip: 'regret' },
  ], on());
  assert.equal(r[0]!.outcome, 'committed');
  const post = r[0]!.eventId!;
  assert.equal(dueSlips(a, chat, 10 ** 9).length, 0); // 还没到第二天
  assert.equal(nextSlipIn(a, chat, 0), null); // 朋友圈不按秒算
  setClock(a, ctx(), { minutes: toMinutes('2026-03-10', '08:40')!, source: 'story' });
  const made = settleSlips(a, ctx(), 10 ** 9);
  assert.deepEqual(made.map(x => x.type), ['post.delete']);
  assert.equal(made[0]!.actor, zhou.id);
  assert.ok(storyDeletedIds(a, chat).has(post));
  assert.ok(!momentStates(a, chat, { story: true }).some(m => m.id === post));
  const pr = buildUpdatePrompt(a, chat, { mode: 'phone_reply', charName: 'c', userName: '小雨', lore: '', recentStory: [], scopePersonId: zhou.id });
  assert.equal(pr.user.includes('{{user}} 删掉了自己的'), false);
  // 消息：不是深夜就没有 slip
  const r2 = applyProposals(a, [{ ref: 'm1', type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '其实我一直' }, slip: 'regret' }], on());
  assert.equal(a.events.find(x => x.id === r2[0]!.eventId)!.payload.slip, undefined);
});

test('提示词：开着才带手滑规则，只看不动、只有朋友圈时不带', () => {
  const { a, lin } = setup();
  const base = { mode: 'phone_reply' as const, charName: 'c', userName: '小雨', lore: '', recentStory: [], scopePersonId: lin.id };
  assert.equal(buildUpdatePrompt(a, chat, base).system.includes('人物会手滑'), false);
  assert.equal(buildUpdatePrompt(a, chat, { ...base, humanSlips: true }).system.includes('人物会手滑'), true);
  assert.equal(buildUpdatePrompt(a, chat, { ...base, humanSlips: true, extractOnly: true }).system.includes('人物会手滑'), false);
  const m = { mode: 'phone_reply' as const, charName: 'c', userName: '小雨', lore: '', recentStory: [], scopeMoments: true, humanSlips: true };
  assert.equal(buildUpdatePrompt(a, chat, m).system.includes('人物会手滑'), false);
});
