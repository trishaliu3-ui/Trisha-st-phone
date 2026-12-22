import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { setClock, toMinutes } from '../src/core/clock.ts';
import { buildSquarePrompt } from '../src/core/square-prompt.ts';
import { squareState, userSqToggle } from '../src/core/square.ts';
import { dueLotteries, drawDueLotteries } from '../src/core/square-due.ts';
import { chainText, cleanVoice, drawLottery, isLive, liveThread, lotteryDue, lotteryResultText, parseLottery, quoteChain, voiceTail } from '../src/core/square-live.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: ['m0', 'm1', 'm2'].map((mid, i) => ({ mid, swipe: 0, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const genSrc: EventSource = { kind: 'refresh', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });
const T0 = toMinutes('2026-03-09', '20:00')!;

function seed() {
  const a = createArchive('i');
  a.sqMe = { name: '夜猫子', handle: 'night_owl' };
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  setClock(a, ctx(), { minutes: T0, source: 'story' });
  const res = applyProposals(
    a,
    [
      { ref: 'a1', type: 'sq.account', account: { handle: 'shop_k', name: '小卖部K', lang: 'zh', followers: 9000, voice: '营销号腔、标题党', stance: '什么都能带货' } } as any,
      { ref: 'a2', type: 'sq.account', account: { handle: 'kk', name: '困困', lang: 'zh', followers: 30 } } as any,
      { ref: 'a3', type: 'sq.account', account: { handle: 'live_t', name: '球场直播员', lang: 'zh', followers: 300 } } as any,
      { ref: 'p1', type: 'sq.post', actor: '$a1', content: { text: '关注+转发抽 2 个宝子送限定周边！' }, ago: 0 } as any,
      { ref: 'p2', type: 'sq.post', actor: '$a2', content: { text: '我们班主任今天又拖堂了' }, ago: 5 } as any,
      { ref: 'p3', type: 'sq.post', actor: '$a3', content: { text: '【文字直播】三中 vs 七中 开始了' }, ago: 3 } as any,
      { ref: 'p4', type: 'sq.post', actor: '$a3', content: { text: '第一节 12:10，三中领先' }, replyTo: '$p3', ago: 2 } as any,
      { ref: 'p5', type: 'sq.post', actor: '$a2', content: { text: '冲啊' }, replyTo: '$p3', ago: 2 } as any,
      { ref: 'p6', type: 'sq.post', actor: '$a3', content: { text: '第二节七中追平了' }, replyTo: '$p4', ago: 1 } as any,
      { ref: 'p7', type: 'sq.post', actor: '$a2', content: { text: '笑死' }, quote: '$p1', ago: 1 } as any,
      { ref: 'p8', type: 'sq.post', actor: '$a1', content: { text: '真的假的' }, quote: '$p7', ago: 0 } as any,
      { ref: 'r1', type: 'sq.repost', actor: '$a2', post: '$p1' } as any,
    ],
    ctx(genSrc),
  );
  return { a, lin, res };
}

test('纯逻辑：认抽奖、开奖固定、文字直播、转发链、口吻', () => {
  assert.deepEqual(parseLottery('关注+转发抽 2 个宝子送限定周边！'), { count: 2, prize: '限定周边' });
  assert.deepEqual(parseLottery('转发抽三位，每人送一杯奶茶'), { count: 3, prize: '一杯奶茶' });
  assert.equal(parseLottery('#抽奖# 送签名照')?.count, 1);
  assert.equal(parseLottery('今天抽 2 个人去打扫卫生'), null);
  assert.equal(parseLottery('转发抽 99 个人'), null);
  assert.equal(lotteryDue(100, 100 + 1439), false);
  assert.equal(lotteryDue(100, 100 + 1440), true);
  const w1 = drawLottery('p1', 'a', ['b', 'c', 'd', 'a', 'e'], 2);
  assert.equal(w1.length, 2);
  assert.ok(!w1.includes('a'));
  assert.deepEqual(drawLottery('p1', 'a', ['b', 'c', 'd', 'a', 'e'], 2), w1);
  assert.deepEqual(drawLottery('p1', 'a', ['b'], 3), ['b']);
  assert.match(lotteryResultText(['困困', '夜猫子'], '周边'), /恭喜 @困困、@夜猫子 获得周边/);
  assert.match(lotteryResultText([], '周边'), /没有人转发/);
  assert.ok(isLive('【文字直播】开始'));
  assert.ok(isLive('直播：现场', []));
  assert.ok(isLive('现场', ['篮球赛直播']));
  assert.ok(!isLive('昨天看了直播'));
  assert.equal(chainText([{ name: 'A', text: '笑死' }, { name: 'B', text: '原帖' }]), '//@A：笑死//@B：原帖');
  assert.deepEqual(cleanVoice('  短句 ', ''), { voice: '短句' });
  assert.equal(voiceTail({ voice: 'v', stance: 's' }), '｜口吻：v｜立场：s');
});

test('广场：口吻立场存下来、抽奖帖和直播帖认出来、直播串、转发链', () => {
  const { a, res } = seed();
  assert.ok(res.every(r => r.outcome === 'committed'), JSON.stringify(res.map(r => r.reason)));
  const st = squareState(a, chat);
  const k = [...st.accounts.values()].find(x => x.handle === 'shop_k')!;
  assert.equal(k.voice, '营销号腔、标题党');
  assert.equal(k.stance, '什么都能带货');
  const posts = [...st.posts.values()];
  const p1 = posts.find(p => p.text.startsWith('关注'))!;
  assert.deepEqual(p1.lottery, { count: 2, prize: '限定周边' });
  const p3 = posts.find(p => p.text.startsWith('【文字直播】'))!;
  assert.ok(p3.live);
  assert.deepEqual(liveThread(st.posts, p3.id).map(p => p.text), ['第一节 12:10，三中领先', '第二节七中追平了']);
  const p8 = posts.find(p => p.text === '真的假的')!;
  assert.deepEqual(quoteChain(st.posts, p8.id).map(p => p.text), ['笑死', p1.text]);
});

test('发了又删：只能删自己的，删了从时间线拿掉、提示词里标着', () => {
  const { a } = seed();
  const st0 = squareState(a, chat);
  const accs = [...st0.accounts.values()];
  const kk = accs.find(x => x.handle === 'kk')!.id;
  const shop = accs.find(x => x.handle === 'shop_k')!.id;
  const p2 = [...st0.posts.values()].find(p => p.text.includes('拖堂'))!.id;
  const r = applyProposals(
    a,
    [
      { type: 'sq.delete', origin: 'npc_initiative', actor: shop, post: p2 } as any,
      { type: 'sq.delete', origin: 'npc_initiative', actor: kk, post: p2 } as any,
    ],
    ctx(genSrc),
  );
  r.push(...applyProposals(a, [{ type: 'sq.delete', origin: 'npc_initiative', actor: kk, post: p2 } as any], ctx(genSrc)));
  assert.deepEqual(r.map(x => x.outcome), ['rejected', 'committed', 'noop'], JSON.stringify(r.map(x => x.reason)));
  const st = squareState(a, chat);
  assert.ok(st.posts.get(p2)!.deleted);
  assert.ok(!st.feed.some(f => f.post === p2));
  const pr = buildSquarePrompt(a, chat, { mode: 'feed', charName: 'c', userName: '小雨', lore: '', recentStory: [] });
  assert.match(pr.user, /【作者已删除】：我们班主任今天又拖堂了/);
  assert.match(pr.user, /｜口吻：营销号腔、标题党｜立场：什么都能带货/);
  assert.match(pr.user, /抽奖帖，抽 2 个，还没开奖/);
});

test('开关：开了才带“像真的社交平台”那段规则（私信也一样）', () => {
  const { a } = seed();
  const off = buildSquarePrompt(a, chat, { mode: 'feed', charName: 'c', userName: '小雨', lore: '', recentStory: [] });
  const on = buildSquarePrompt(a, chat, { mode: 'feed', charName: 'c', userName: '小雨', lore: '', recentStory: [], live: true });
  assert.ok(!off.system.includes('【像真的社交平台】'));
  assert.ok(on.system.includes('【像真的社交平台】'));
  assert.ok(on.system.includes('sq.delete'));
  assert.ok(on.system.indexOf('【像真的社交平台】') < on.system.indexOf('【四 · 输出格式】'));
  const dm = buildSquarePrompt(a, chat, { mode: 'dm', charName: 'c', userName: '小雨', lore: '', recentStory: [], live: true });
  assert.ok(dm.system.includes('【像真的社交平台】'));
  assert.ok(!dm.system.includes('- 热搜：'));
});

test('抽奖：一天后从转发的人里开奖，你转发了也可能中，只开一次', () => {
  const { a } = seed();
  const p1 = [...squareState(a, chat).posts.values()].find(p => p.lottery)!.id;
  userSqToggle(a, ctx(), 'op-rp', 'repost', p1);
  assert.deepEqual(dueLotteries(a, chat), []);
  setClock(a, ctx(), { minutes: T0 + 1441, source: 'story' });
  const due = dueLotteries(a, chat);
  assert.equal(due.length, 1);
  // 转发的只有困困和你，抽 2 个：都中
  assert.equal(due[0]!.winners.length, 2);
  assert.ok(due[0]!.winners.includes('user'));
  const ev = drawDueLotteries(a, ctx());
  assert.equal(ev.length, 1);
  assert.deepEqual(drawDueLotteries(a, ctx()), []);
  const st = squareState(a, chat);
  assert.equal(st.posts.get(p1)!.lottery!.drawn!.length, 2);
  assert.equal(st.notices[0]!.kind, 'draw');
  const pr = buildSquarePrompt(a, chat, { mode: 'feed', charName: 'c', userName: '小雨', lore: '', recentStory: [] });
  assert.match(pr.user, /抽奖已开奖：/);
});

test('删掉的抽奖帖不开奖', () => {
  const { a } = seed();
  const st0 = squareState(a, chat);
  const p1 = [...st0.posts.values()].find(p => p.lottery)!;
  applyProposals(a, [{ type: 'sq.delete', origin: 'npc_initiative', actor: p1.author, post: p1.id } as any], ctx(genSrc));
  setClock(a, ctx(), { minutes: T0 + 2000, source: 'story' });
  assert.deepEqual(dueLotteries(a, chat), []);
});
