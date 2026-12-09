import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { cityOf, zoneOf } from '../src/core/climate.ts';
import { parts, timeline, toMinutes, userSetClock, storyNow } from '../src/core/clock.ts';
import { fitTemps, weatherHere, weatherOn } from '../src/core/weather.ts';
import { meetRelation, resolveWhen, toMeet } from '../src/core/dating.ts';
import { chatLines, compileFormat } from '../src/core/storytext.ts';
import { chatLineProposals } from '../src/core/storychat.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const src: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const ctx = (): ApplyContext => ({ chat, source: src, limits: DEFAULT_LIMITS, now: 1 });

test('城市：从地点里认，具体位置不影响天气', () => {
  assert.equal(cityOf('杭州西湖边的咖啡店'), '杭州');
  assert.equal(cityOf('临安城东的茶楼'), '临安城');
  assert.equal(cityOf('学校宿舍'), undefined);
  assert.equal(zoneOf('广州').zone, 'south');
  assert.equal(zoneOf('悉尼').zone, 'southern');
  assert.deepEqual(zoneOf('临安城'), { zone: 'subtropical', guessed: true, why: '按城市名推测' });
  assert.deepEqual(zoneOf('青石镇'), { zone: 'temperate', guessed: true });
  assert.equal(zoneOf('临安城', { 临安城: 'subtropical' }).zone, 'subtropical');
  const a = createArchive('w');
  userSetClock(a, ctx(), 'c1', { minutes: toMinutes('2026-01-10', '09:00')!, place: '哈尔滨 学校宿舍' });
  const w1 = weatherHere(a, chat).days[0]!;
  userSetClock(a, ctx(), 'c2', { minutes: toMinutes('2026-01-10', '12:00')!, place: '食堂' });
  const t = storyNow(a, chat);
  assert.equal(t.city, '哈尔滨', '换了房间，城市沿用');
  assert.deepEqual(weatherHere(a, chat).days[0], w1, '同一城市同一天天气不变');
  assert.ok(w1.hi < 0, '哈尔滨一月很冷');
});

test('正文写了天气：气温跟着调，第二天也受影响', () => {
  assert.ok(fitTemps('暴雪', 15, 8).hi <= 2);
  assert.ok(fitTemps('酷暑', 25, 18).hi >= 33);
  const day = toMinutes('2026-07-10', '10:00')!;
  const w = weatherOn('上海', day, '大暴雨', 'subtropical');
  assert.equal(w.cond, '大暴雨');
  const next = weatherOn('上海', day + 1440, undefined, 'subtropical', '大暴雨');
  assert.match(String(next.cond), /雨|阴|多云/);
  // 正文天气只管那一天
  const a = createArchive('w2');
  userSetClock(a, ctx(), 'c1', { minutes: day, city: '上海', weather: '大暴雨' });
  userSetClock(a, ctx(), 'c2', { minutes: day + 1440, city: '上海' });
  const t = storyNow(a, chat);
  assert.equal(t.weather, undefined);
  assert.equal(t.prevWeather, '大暴雨');
});

test('先聊了几句、后来才设剧情时间：那几句的时间挪到剧情时间之前', () => {
  const a = createArchive('t');
  const lin = userCreatePerson(a, { name: '林澈', summary: 'x' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  userSendDm(a, ctx(), 'd1', lin.id, '在吗');
  const story = toMinutes('2026-03-09', '02:00')!;
  userSetClock(a, ctx(), 'c1', { minutes: story });
  const tl = timeline(a, chat);
  const dm = a.events.find(e => e.type === 'dm.send')!;
  const at = tl.at.get(dm.id)!;
  assert.ok(at < story && story - at < 10, `应该在 02:00 之前一点，实际 ${parts(at).m}-${parts(at).d}`);
});

test('约定换算成具体时间：第二天再看也不会错', () => {
  const mon = toMinutes('2026-03-09', '21:30')!; // 周一
  const p = (m: number | null) => (m === null ? null : `${parts(m).m}-${parts(m).d} ${parts(m).hh}:${String(parts(m).mm).padStart(2, '0')}`);
  assert.equal(p(resolveWhen('明天晚上七点', mon)), '3-10 19:00');
  assert.equal(p(resolveWhen('明晚8点', mon)), '3-10 20:00');
  assert.equal(p(resolveWhen('周六下午', mon)), '3-14 15:00');
  assert.equal(p(resolveWhen('下周三', mon)), '3-18 14:00');
  assert.equal(resolveWhen('随便', mon), null);
  const meet = toMeet({ when: '明天晚上七点', where: '车站' }, mon)!;
  assert.equal(p(meet.t!), '3-10 19:00');
  assert.equal(meetRelation(meet.t!, toMinutes('2026-03-10', '17:20')!), '今天 19:00（还有 1 小时 40 分）');
  assert.match(meetRelation(meet.t!, toMinutes('2026-03-11', '09:00')!), /昨天 19:00（已经过了）/);
  // 模型给了具体日期就用它
  assert.equal(p(toMeet({ when: '那天', where: '车站', date: '2026-03-12', time: '18:30' }, mon)!.t!), '3-12 18:30');
});

test('正文聊天：自定义格式、只在标签里找、没写接收方', () => {
  assert.equal(compileFormat('{内容}'), null);
  const raw = '他说：别等了。\n<手机>\n林澈：到了没\n我：马上\n</手机>\n林澈：这行是对话不是消息';
  const lines = chatLines(raw, [{ tpl: '{发送方}：{内容}', block: '手机' }]);
  assert.deepEqual(lines.map(l => l.content), ['到了没', '马上']);
  const a = createArchive('c');
  const lin = userCreatePerson(a, { name: '林澈', summary: 'x' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  const props = chatLineProposals(a, chat, lines, { user: '小雨', char: '林澈' });
  assert.equal(props.length, 2);
  assert.deepEqual(props.map(p => (p as unknown as { actor: string }).actor), [lin.id, 'user']);
  // 中文类型名、新类型
  assert.equal(chatLines('[视频|林澈|我|猫在打滚]')[0]!.type, 'video');
});
