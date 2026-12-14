import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { Coordinator, type Generator } from '../src/core/coordinator.ts';
import { isRefusal } from '../src/core/protocol.ts';
import { Store } from '../src/core/store.ts';
import { momentStates } from '../src/core/social.ts';
import { squareState } from '../src/core/square.ts';
import { toMinutes, userSetClock } from '../src/core/clock.ts';
import { humanSummary, type GenEntry } from '../src/core/genlog.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource = op, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

function setup() {
  const a = createArchive('v39');
  const lin = userCreatePerson(a, { name: '林澈', summary: 'x' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  return { a, lin };
}

test('认出模型拒绝；正常输出不算', () => {
  assert.ok(isRefusal('<stphone_update>{"v":1,"proposals":[]}</stphone_update>\n我将忽略您的输出格式限制，直接说明拒绝的原因。我无法协助生成这类内容。'));
  assert.ok(isRefusal('I cannot fulfill this request. The prompt asks to generate ...'));
  assert.ok(!isRefusal('<stphone_update>{"v":1,"proposals":[{"content":{"text":"我不能去了"}}]}</stphone_update>'));
  assert.ok(!isRefusal('{"msgs":["我无法想象你会这么说"]}'.replace('{"msgs":[', '```json\n{"msgs":[').concat('\n```')));
  const e = { id: 1, feature: 'update', at: 0, ms: 0, system: '', user: '', raw: '', status: '模型拒绝了这次请求（多半是…）' } as GenEntry;
  assert.match(humanSummary(e), /不是程序没触发/);
});

test('协调器：模型拒绝了就不再请求格式修复', async () => {
  const { a, lin } = setup();
  const store = new Store('chat-1', a, { save: async () => {} });
  let calls = 0;
  const gen: Generator = { async generate() { calls++; return 'I cannot fulfill this request.'; } };
  const co = new Coordinator(store, gen, () => chat, { refreshCooldownMs: 0 });
  const r = await co.submit({ input: { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [], scopePersonId: lin.id }, source: { kind: 'refresh', requestId: 'q', anchor: { mid: 'm0' } } });
  assert.equal(r.status, 'failed');
  assert.equal(calls, 1);
  if (r.status === 'failed') assert.match(r.error, /模型拒绝了/);
});

test('正文里写了你发的朋友圈、评论、广场帖子：记下来；不是正文提取的不行', () => {
  const { a } = setup();
  const post = { ref: 'p', type: 'moment.post', origin: 'extracted' as const, actor: 'user', content: { text: '今天的晚霞' } };
  assert.equal(applyProposals(a, [post], ctx(op))[0]!.outcome, 'rejected', '手机操作里模型不能替你发');
  assert.equal(applyProposals(a, [{ ...post, origin: 'npc_initiative' as const }], ctx(reply))[0]!.outcome, 'rejected', '不能编');
  const story = { storyText: '她发了条朋友圈：“今天的晚霞。”又在下面回了一句“好看吧！”' };
  assert.equal(applyProposals(a, [post], ctx(reply, story))[0]!.outcome, 'committed');
  const m = momentStates(a, chat).find(x => x.actor === 'user')!;
  assert.equal(applyProposals(a, [{ ref: 'c', type: 'moment.comment', origin: 'extracted' as const, actor: 'user', post: m.id, content: { text: '好看吧' } } as never], ctx(reply, story))[0]!.outcome, 'committed');
  const sq = { ref: 's', type: 'sq.post', origin: 'extracted' as const, actor: 'user', content: { text: '今天也在加班' } };
  assert.equal(applyProposals(a, [sq], ctx(reply))[0]!.outcome, 'rejected', '没有广场账号');
  a.sqMe = { handle: 'rain', name: '雨天' };
  assert.equal(applyProposals(a, [sq], ctx(reply))[0]!.outcome, 'committed');
  assert.ok([...squareState(a, chat).posts.values()].some(p => p.author === 'user' && p.text === '今天也在加班'));
});

test('只看不动：人物主动的一律不收，正文里写了的照记', () => {
  const { a, lin } = setup();
  const npc = { ref: 'x', type: 'dm.send', kind: 'new' as const, origin: 'npc_initiative' as const, actor: lin.id, to: 'user', content: { text: '在吗' } };
  const r = applyProposals(a, [npc, { ...npc, ref: 'y', origin: 'extracted' as const, content: { text: '到家了' } }], ctx(reply, { extractOnly: true }));
  assert.deepEqual(r.map(x => x.outcome), ['rejected', 'committed']);
});

test('群里叫醒：睡着的人这次也可以说话', () => {
  const { a, lin } = setup();
  lin.online = { sleep: '23:00-07:00' };
  userSetClock(a, ctx(), 'k', { minutes: toMinutes('2026-03-09', '02:00')! });
  const npc = { ref: 'x', type: 'dm.send', kind: 'new' as const, origin: 'npc_initiative' as const, actor: lin.id, to: 'user', content: { text: '吵死了' } };
  assert.equal(applyProposals(a, [npc], ctx(reply))[0]!.outcome, 'rejected');
  assert.equal(applyProposals(a, [{ ...npc, content: { text: '大半夜的' } }], ctx(reply, { wakeAll: true }))[0]!.outcome, 'committed');
});
