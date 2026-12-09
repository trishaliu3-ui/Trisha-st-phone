import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { itemsOn, lunarOf, realFestivals, upcoming, userAddCalendar } from '../src/core/calendar.ts';
import { chatTimeLabel, dmReadState, parseStoryTime, parts, setClock, storyNow, timeline, toMinutes, userSetClock } from '../src/core/clock.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import type { EventSource, Person } from '../src/core/types.ts';
import { weatherOn } from '../src/core/weather.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const replySrc: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource = opSrc, c: ChatView = chat): ApplyContext => ({ chat: c, source, limits: DEFAULT_LIMITS, now: 1 });
const M = (d: string, t = '00:00') => toMinutes(d, t)!;

test('解析时间文字：完整日期、中文时间、只有时间时跨天', () => {
  const prev = M('2026-03-07', '21:30');
  assert.equal(parseStoryTime('2026年3月8日 早上7点', prev), M('2026-03-08', '07:00'));
  assert.equal(parseStoryTime('晚上九点半', M('2026-03-07', '08:00')), M('2026-03-07', '21:30'));
  assert.equal(parseStoryTime('凌晨1:20', prev), M('2026-03-08', '01:20'));
  assert.equal(parseStoryTime('3月9日', prev), M('2026-03-09', '21:30'));
  assert.equal(parseStoryTime('下午三点十五分', prev), M('2026-03-08', '15:15'));
  assert.equal(parseStoryTime('天启三年', prev), null);
});

test('时间线：剧情时间跟着楼层；聊天每条消息往前走；手动设置不随回退消失', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  assert.equal(storyNow(a, chat).source, 'real');
  setClock(a, ctx(replySrc), { minutes: M('2026-03-07', '21:30'), source: 'mvu', place: '宿舍' });
  userSendDm(a, ctx(), 'a', lin.id, '睡了吗');
  userSendDm(a, ctx(), 'b', lin.id, '明天见');
  const tl = timeline(a, chat);
  assert.equal(tl.now.minutes, M('2026-03-07', '21:32'));
  assert.equal(tl.now.place, '宿舍');
  const swiped = chatOf(['m0', 0], ['m1', 0], ['m2', 1]);
  assert.equal(storyNow(a, swiped).source, 'real'); // 那条回复被换掉，时间回到未知
  userSetClock(a, ctx(), 'u', { minutes: M('2026-03-01', '12:00') });
  assert.equal(storyNow(a, swiped).source, 'user');
  assert.equal(chatTimeLabel(M('2026-03-06', '20:00'), M('2026-03-07', '21:30')), '昨天 20:00');
  assert.equal(chatTimeLabel(M('2026-03-03', '20:00'), M('2026-03-07', '21:30')), '星期二 20:00');
});

test('模型更新时间、已读不回；提示词里有当前时间和作息规则', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  const r = applyProposals(a, [{ ref: 't', type: 'clock.set', origin: 'extracted', date: '2026-03-07', time: '23:10', weather: '小雨', basis: '' }], ctx(replySrc));
  assert.equal(r[0]!.outcome, 'committed');
  userSendDm(a, ctx(), 'x', lin.id, '在吗');
  assert.equal(dmReadState(a, chat, lin.id).read, false);
  const r2 = applyProposals(a, [{ ref: 'd', type: 'dm.read', actor: lin.id }], ctx(replySrc));
  assert.equal(r2[0]!.outcome, 'committed');
  assert.equal(dmReadState(a, chat, lin.id).read, true);
  const pr = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: '', userName: '小雨', lore: '', recentStory: [] });
  assert.match(pr.user, /当前剧情时间】\n2026年3月7日 星期六 农历正月十九 23:1\d\n天气（正文写的）：今天小雨/);
  assert.match(pr.system, /时间与作息/);
  assert.match(buildInjection(a, chat).text, /林澈 看了 \{\{user\}\} 的消息，暂时没有回复/);
});

test('节日与农历：春节、中秋、除夕、清明、母亲节', () => {
  assert.equal(lunarOf(M('2026-02-17'))!.day, '初一');
  assert.deepEqual(realFestivals(M('2026-02-17')), ['春节']);
  assert.ok(realFestivals(M('2026-02-16')).includes('除夕'));
  assert.ok(realFestivals(M('2026-09-25')).includes('中秋节'));
  assert.ok(realFestivals(M('2026-04-05')).includes('清明节'));
  assert.ok(realFestivals(M('2026-05-10')).includes('母亲节'));
  assert.ok(realFestivals(M('2026-12-25')).includes('圣诞节'));
});

test('日历：生日、约定、正文里约好的事；接下来 7 天', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  lin.birthday = '03-09';
  setClock(a, ctx(replySrc), { minutes: M('2026-03-07', '10:00'), source: 'story' });
  assert.ok(userAddCalendar(a, ctx(), 'c1', { title: '交论文', date: '2026-03-08' }).ok);
  const r = applyProposals(a, [{ ref: 'a', type: 'calendar.add', origin: 'extracted', title: '一起看比赛', date: '2026-03-09', time: '14:00', members: [lin.id] }], ctx(replySrc));
  assert.equal(r[0]!.outcome, 'committed');
  const days = upcoming(a, chat, storyNow(a, chat).minutes, 7, { real: false }).map(u => `${u.inDays}:${u.item.title}`);
  assert.deepEqual(days, ['1:交论文', '2:林澈的生日', '2:一起看比赛']);
  assert.match(buildInjection(a, chat, { festivals: false }).text, /明天：交论文/);
  assert.equal(itemsOn(a, chat, M('2026-03-09'), { real: false }).length, 2);
});

test('天气：同一天同一地点结果固定；正文写了天气以正文为准', () => {
  const m = M('2026-07-15', '12:00');
  assert.deepEqual(weatherOn('上海', m), weatherOn('上海', m));
  assert.equal(weatherOn('上海', m, '暴雨').cond, '暴雨');
  const w = weatherOn('上海', m);
  assert.ok(w.hi >= w.lo && w.hi > 20);
  assert.equal(parts(m).wd, 3);
});

test('日历：自己添加活动——每周 / 每月重复、地点、参与的人、修改', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const r = userAddCalendar(a, ctx(), 'c1', { title: '篮球训练', date: '2026-03-04', time: '17:00', end: '18:30', place: '体育馆', kind: 'activity', repeat: 'weekly', people: [lin.id] });
  assert.ok(r.ok);
  const on = (d: string) => itemsOn(a, chat, M(d), { real: false }).map(i => i.title);
  assert.deepEqual(on('2026-03-04'), ['篮球训练']);
  assert.deepEqual(on('2026-03-11'), ['篮球训练']);
  assert.deepEqual(on('2026-03-12'), []);
  assert.deepEqual(on('2026-02-25'), []); // 开始之前不重复
  const it = itemsOn(a, chat, M('2026-03-18'), { real: false })[0]!;
  assert.equal(it.place, '体育馆');
  assert.equal(it.end, '18:30');
  assert.deepEqual(it.people, [lin.id]);
  // 修改：同一个 ID 覆盖
  assert.ok(userAddCalendar(a, ctx(), 'c2', { item: it.id, title: '篮球赛', date: '2026-03-05', kind: 'activity', repeat: 'monthly' }).ok);
  assert.deepEqual(on('2026-03-11'), []);
  assert.deepEqual(on('2026-04-05'), ['篮球赛']);
  assert.equal(userAddCalendar(a, ctx(), 'c3', { item: 'nope', title: 'x', date: '2026-03-05' }).ok, false);
  // 正文注入带上地点和人
  setClock(a, ctx(replySrc), { minutes: M('2026-04-04', '09:00'), source: 'story' });
  assert.match(buildInjection(a, chat, { festivals: false }).text, /篮球赛/);
});
