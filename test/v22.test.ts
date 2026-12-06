import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { billRows, monthKey, monthSummary } from '../src/core/bills.ts';
import { busyLine, userAddCalendar } from '../src/core/calendar.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import { aiMove, chainOk, emptyBoard, isWin, levelFor, N } from '../src/core/games.ts';
import { mailState, userSendMail } from '../src/core/mail.ts';
import { userInitWallet, userSendTransfer } from '../src/core/social.ts';
import { similarity, styleProblem } from '../src/core/style.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0], ['m3', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const ctx = (source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });
const M = (d: string, t = '00:00') => toMinutes(d, t)!;
const clock = (a: ReturnType<typeof createArchive>, mid: string, d: string, t: string) => setClock(a, ctx({ kind: 'reply', requestId: mid, anchor: { mid, swipe: 0 } }), { minutes: M(d, t), source: 'story' });

function seed() {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌，好胜，篮球队' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  clock(a, 'm0', '2026-03-09', '10:00'); // 周一
  return { a, lin };
}

test('风格检查：动作描写、重复、过长、表情太多的消息会被丢掉；共用规则写进提示词', () => {
  const { a, lin } = seed();
  assert.equal(styleProblem('*笑了笑* 好啊', []), '有动作描写（手机消息不写 *动作*）');
  assert.match(styleProblem('今天的作业写完了吗记得交', ['今天的作业写完了吗，记得交']) ?? '', /重复/);
  assert.equal(styleProblem('好', []), null);
  assert.ok(similarity('明天见呀', '明天见呀') > 0.9);
  userSendDm(a, ctx(), 's1', lin.id, '在吗');
  const r = applyProposals(
    a,
    [
      { type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '在，怎么了' } },
      { type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '在，怎么了？' } },
      { type: 'dm.send', origin: 'npc_initiative', actor: lin.id, to: 'user', content: { text: '（揉了揉头发）没事' } },
    ],
    ctx({ kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm1' } }),
  );
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'rejected', 'rejected']);
  // “不像 TA”的注意事项会带进提示词
  a.people[lin.id]!.donts = ['TA 不会撒娇'];
  const p = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: '林澈', userName: '小雨', lore: '', recentStory: [] });
  assert.match(p.system, /共用规则/);
  assert.match(p.user, /注意事项：TA 不会撒娇/);
});

test('课表 / 排班：每周重复，人物此刻在上课会写进提示词', () => {
  const { a, lin } = seed();
  assert.equal(userAddCalendar(a, ctx(), 'k1', { title: '数学', date: '2026-03-09', time: '09:30', kind: 'class', repeat: 'weekly', owner: lin.id }).ok, false); // 没有结束时间
  assert.ok(userAddCalendar(a, ctx(), 'k2', { title: '数学', date: '2026-03-09', time: '09:30', end: '10:15', place: '高二3班', kind: 'class', repeat: 'weekly', owner: lin.id }).ok);
  assert.ok(userAddCalendar(a, ctx(), 'k3', { title: '篮球训练', date: '2026-03-09', time: '16:30', end: '18:00', kind: 'class', repeat: 'weekly', owner: lin.id }).ok);
  assert.match(busyLine(a, chat, lin.id, M('2026-03-09', '10:00')), /此刻在上课「数学」@高二3班，到 10:15/);
  assert.match(busyLine(a, chat, lin.id, M('2026-03-16', '12:00')), /接下来 16:30/); // 下周一同样
  assert.equal(busyLine(a, chat, lin.id, M('2026-03-10', '10:00')), ''); // 周二没课
  const p = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: '林澈', userName: '小雨', lore: '', recentStory: [] });
  assert.match(p.user, /此刻在上课「数学」/);
});

test('信件：邮件马上到，书信按剧情时间走；没送到前提示词不给内容', () => {
  const { a, lin } = seed();
  assert.ok(userSendMail(a, ctx(), 'e1', { to: lin.id, style: 'email', subject: '作业', body: '数学卷子第三题怎么做' }).ok);
  assert.ok(userSendMail(a, ctx(), 'l1', { to: lin.id, style: 'letter', subject: '给你', body: '那天谢谢你借我伞。', distance: 'far' }).ok);
  clock(a, 'm2', '2026-03-09', '10:30');
  let ms = mailState(a, chat).mails;
  assert.equal(ms.find(m => m.style === 'email')!.delivered, true);
  assert.equal(ms.find(m => m.style === 'letter')!.delivered, false);
  const inj = buildInjection(a, chat).text;
  assert.match(inj, /数学卷子第三题/);
  assert.doesNotMatch(inj, /借我伞/);
  clock(a, 'm3', '2026-03-12', '11:00');
  ms = mailState(a, chat).mails;
  assert.equal(ms.find(m => m.style === 'letter')!.delivered, true);
  // 人物回信
  const r = applyProposals(a, [{ type: 'mail.send', origin: 'npc_initiative', actor: lin.id, style: 'letter', days: 2, subject: '回信', content: { text: '伞不用还了，下次下雨记得自己带。' } } as any], ctx({ kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm3' } }));
  assert.equal(r[0]!.outcome, 'committed');
  assert.equal(mailState(a, chat).mails[0]!.to, 'user');
});

test('五子棋：判断连五；AI 会堵住冲四；按人设定认真程度', () => {
  const b = emptyBoard();
  for (let x = 3; x < 7; x++) b[7 * N + x] = 1; // 玩家横着连了四个
  const ai = aiMove(b, 2, () => 0.5);
  assert.ok(ai === 7 * N + 2 || ai === 7 * N + 7);
  b[7 * N + 7] = 1;
  assert.ok(isWin(b, 7 * N + 7));
  assert.equal(levelFor({ summary: '好胜的篮球队长' } as Person), 3);
  assert.equal(levelFor({ summary: '温柔的学姐' } as Person), 1);
  assert.equal(chainOk('idiom', '一心一意', '意气风发'), null);
  assert.match(chainOk('idiom', '一心一意', '风和日丽') ?? '', /开头/);
  assert.match(chainOk('poem', undefined, '春眠不觉晓', '月') ?? '', /月/);
});

test('账单：读钱包流水，不重复；按月统计', () => {
  const { a, lin } = seed();
  userInitWallet(a, ctx(), 'w', '500', '¥');
  userSendTransfer(a, ctx(), 't', lin.id, '20', '奶茶');
  applyProposals(a, [{ type: 'transfer.respond', origin: 'npc_initiative', actor: lin.id, transfer: a.events.find(e => e.type === 'transfer.send')!.payload.transfer as string, action: 'accept' } as any], ctx({ kind: 'phone_reply', requestId: 'r', anchor: { mid: 'm1' } }));
  a.bills = { items: [{ id: 'b1', amount: -1500, cat: '餐饮', note: '食堂', at: M('2026-03-09', '12:00') }] };
  const rows = billRows(a, chat);
  assert.equal(rows.filter(r => r.label === '初始余额').length, 0);
  const sum = monthSummary(rows, monthKey(M('2026-03-09')));
  assert.equal(sum.out, 2000 + 1500);
  assert.deepEqual(sum.cats.map(c => c[0]).sort(), ['转账', '餐饮'].sort());
});
