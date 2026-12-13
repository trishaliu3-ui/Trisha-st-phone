import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, loadArchive, type ChatView } from '../src/core/archive.ts';
import {
  applyProposals,
  DEFAULT_LIMITS,
  userAddContact,
  userCreatePerson,
  userDeleteMessage,
  userRevokeEvents,
  userSendDm,
  userSetBlocked,
  type ApplyContext,
} from '../src/core/apply.ts';
import { buildInjection, markCounted } from '../src/core/context.ts';
import { Coordinator, type Generator } from '../src/core/coordinator.ts';
import { parseUpdate } from '../src/core/protocol.ts';
import { Store } from '../src/core/store.ts';
import type { Archive, EventSource, Person } from '../src/core/types.ts';
import { convList, convMessages } from '../src/core/views.ts';

// ---------- 测试夹具 ----------

function chatOf(...msgs: [string, number][]): ChatView {
  return { messages: msgs.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) };
}

const phoneSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const replySrc = (swipe: number): EventSource => ({ kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe } });

function ctx(chat: ChatView, source: EventSource = phoneSrc, userInput?: string): ApplyContext {
  return { chat, source, limits: DEFAULT_LIMITS, now: 1, ...(userInput !== undefined ? { userInput } : {}) };
}

function setup(): { a: Archive; lin: Person; chat: ChatView } {
  const a = createArchive('integ-1');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同班同学' }) as Person;
  const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
  userAddContact(a, ctx(chat), 'op-add', lin.id);
  return { a, lin, chat };
}

const npcMsg = (actor: string, text: string, extra: object = {}) => ({
  ref: 'x',
  type: 'dm.send',
  kind: 'new' as const,
  origin: 'npc_initiative' as const,
  actor,
  to: 'user',
  content: { text },
  ...extra,
});

// ---------- 玩家操作 ----------

test('同一操作 ID 只提交一次；主动重复发送相同文字保留两条', () => {
  const { a, lin, chat } = setup();
  const r1 = userSendDm(a, ctx(chat), 'op-1', lin.id, '到家了吗？');
  const r2 = userSendDm(a, ctx(chat), 'op-1', lin.id, '到家了吗？');
  const r3 = userSendDm(a, ctx(chat), 'op-2', lin.id, '到家了吗？');
  assert.ok(r1.ok && r2.ok && r3.ok);
  assert.equal(r2.ok && r2.duplicate, true);
  assert.equal(convMessages(a, chat, `dm_${lin.id}`).length, 2);
});

test('拉黑只作用于本 App 联系人，并阻止双方私聊', () => {
  const { a, lin, chat } = setup();
  assert.ok(userSetBlocked(a, ctx(chat), 'op-b', lin.id, true).ok);
  assert.equal(userSendDm(a, ctx(chat), 'op-s', lin.id, 'hi').ok, false);
  const r = applyProposals(a, [npcMsg(lin.id, '在吗')], ctx(chat, replySrc(0)));
  assert.equal(r[0]?.outcome, 'rejected');
  assert.match(r[0]?.reason ?? '', /拉黑/);
});

// ---------- 模型提议 ----------

test('模型不能以 npc_initiative 替玩家发消息', () => {
  const { a, lin, chat } = setup();
  const r = applyProposals(a, [{ type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: 'user', to: lin.id, content: { text: '我喜欢你' } }], ctx(chat, replySrc(0)));
  assert.equal(r[0]?.outcome, 'rejected');
});

test('提取的玩家消息必须能在玩家输入中找到原文，否则待补充', () => {
  const { a, lin, chat } = setup();
  const p = (text: string) => ({ type: 'dm.send', kind: 'new' as const, origin: 'extracted' as const, actor: 'user', to: lin.id, content: { text, quote: true } });
  const ok = applyProposals(a, [p('到家了吗？')], ctx(chat, replySrc(0), '我给林澈发：“到家了吗？”'));
  assert.equal(ok[0]?.outcome, 'committed');
  const bad = applyProposals(a, [p('其实我一直喜欢你')], ctx(chat, replySrc(0), '我给林澈发了条消息'));
  assert.equal(bad[0]?.outcome, 'needs_info');
});

test('想发/不确定 → 待补充；复述 → 引用原事件，不新建', () => {
  const { a, lin, chat } = setup();
  const sent = userSendDm(a, ctx(chat), 'op-1', lin.id, '到家了吗？');
  assert.ok(sent.ok);
  const before = a.events.length;
  const r = applyProposals(
    a,
    [
      { type: 'dm.send', kind: 'unsure', missing: '不确定是否真的发送' },
      { type: 'dm.send', kind: 'refers', refers: sent.ok ? sent.eventId : '', actor: 'user', to: lin.id },
      { type: 'dm.send', kind: 'refers', refers: 'ev_not_exist', actor: 'user', to: lin.id },
    ],
    ctx(chat, replySrc(0)),
  );
  assert.deepEqual(r.map(x => x.outcome), ['needs_info', 'referenced', 'needs_info']);
  assert.equal(a.events.length, before);
});

test('依赖链：新人物 → 加联系人 → 发消息；新建失败时依赖项一并拒绝', () => {
  const { a, chat } = setup();
  const r = applyProposals(
    a,
    [
      { ref: 'n1', type: 'person.create', origin: 'extracted', person: { name: '苏晚', summary: '新室友' } },
      { ref: 'c1', type: 'contact.add', origin: 'extracted', to: '$n1' },
      { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: '$n1', to: 'user', content: { text: '你好呀' } },
    ],
    ctx(chat, replySrc(0)),
  );
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed', 'committed']);

  const r2 = applyProposals(
    a,
    [
      { ref: 'n2', type: 'person.create', origin: 'extracted', person: { name: '' } },
      { ref: 'c2', type: 'contact.add', origin: 'extracted', to: '$n2' },
    ],
    ctx(chat, replySrc(0)),
  );
  assert.equal(r2[1]?.outcome, 'rejected');
  assert.match(r2[1]?.reason ?? '', /依赖/);
});

test('同名人物不重复创建：只对得上一个人就是他（1.1 起不再问）', () => {
  const { a, chat } = setup();
  const r = applyProposals(a, [{ type: 'person.create', origin: 'npc_initiative', person: { name: '林澈' } }], ctx(chat, replySrc(0)));
  assert.equal(r[0]?.outcome, 'noop');
  assert.equal(Object.keys(a.people).length, 1);
});

test('建立联系只接受正文提取，模型不能凭空加好友', () => {
  const { a, chat } = setup();
  const p = userCreatePerson(a, { name: '店员', summary: '' }) as Person;
  const r = applyProposals(a, [{ type: 'contact.add', origin: 'npc_initiative', to: p.id }], ctx(chat, replySrc(0)));
  assert.equal(r[0]?.outcome, 'rejected');
});

test('每批消息数量受上限约束', () => {
  const { a, lin, chat } = setup();
  // 话唠一次最多 6 条（总上限也是 6）；话少的人 2 条
  a.people[lin.id]!.online = { talk: 'chatty' };
  const many = Array.from({ length: 10 }, (_, i) => npcMsg(lin.id, `消息${i}`, { ref: `m${i}` }));
  const r = applyProposals(a, many, ctx(chat, replySrc(0)));
  assert.equal(r.filter(x => x.outcome === 'committed').length, DEFAULT_LIMITS.maxMessages);
  a.people[lin.id]!.online = { talk: 'quiet' };
  const r2 = applyProposals(a, Array.from({ length: 5 }, (_, i) => npcMsg(lin.id, `另一句话${i}`, { ref: `q${i}` })), ctx(chat, replySrc(1)));
  assert.equal(r2.filter(x => x.outcome === 'committed').length, 2);
});

// ---------- 分支、重新生成、计入 ----------

test('回复的事件随回复序号切换失效；玩家手机操作不受影响', () => {
  const { a, lin } = setup();
  const chat0 = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
  userSendDm(a, ctx(chat0), 'op-1', lin.id, '在吗');
  applyProposals(a, [npcMsg(lin.id, '在的')], ctx(chat0, replySrc(0)));
  assert.equal(convMessages(a, chat0, `dm_${lin.id}`).length, 2);
  const chat1 = chatOf(['m0', 0], ['m1', 0], ['m2', 1]); // 重新生成了 m2
  assert.deepEqual(convMessages(a, chat1, `dm_${lin.id}`).map(m => m.text), ['在吗']);
});

test('手机互动只作为新事件注入一次；计入它的回复被重新生成后恢复为未计入', () => {
  const { a, lin } = setup();
  const chat0 = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
  userSendDm(a, ctx(chat0), 'op-1', lin.id, '晚安');
  const dmIds = (ids: string[]) => ids.filter(id => a.events.find(e => e.id === id)?.type === 'dm.send');
  const inj = buildInjection(a, chat0);
  assert.equal(dmIds(inj.newEventIds).length, 1);
  markCounted(a, inj.newEventIds, { mid: 'm4', swipe: 0 });
  const chatAfter = chatOf(['m0', 0], ['m1', 0], ['m2', 0], ['m3', 0], ['m4', 0]);
  assert.equal(buildInjection(a, chatAfter).newEventIds.length, 0);
  assert.match(buildInjection(a, chatAfter).text, /晚安/); // 仍作为历史参考
  const chatRegen = chatOf(['m0', 0], ['m1', 0], ['m2', 0], ['m3', 0], ['m4', 1]);
  assert.equal(dmIds(buildInjection(a, chatRegen).newEventIds).length, 1);
});

test('本地删除只影响显示，不撤销事件；已删内容不作为历史原文注入', () => {
  const { a, lin, chat } = setup();
  const r = userSendDm(a, ctx(chat), 'op-1', lin.id, '秘密');
  assert.ok(r.ok);
  const inj = buildInjection(a, chat);
  markCounted(a, inj.newEventIds, { mid: 'm2', swipe: 0 });
  userDeleteMessage(a, r.ok ? r.eventId : '');
  assert.equal(convMessages(a, chat, `dm_${lin.id}`).length, 0);
  assert.equal(a.revokedEvents.length, 0);
  assert.doesNotMatch(buildInjection(a, chat).text, /秘密/);
});

test('撤销：未计入直接作废；已计入的需要剧情回退，除非强制', () => {
  const { a, lin, chat } = setup();
  const r1 = userSendDm(a, ctx(chat), 'op-1', lin.id, 'A');
  const r2 = userSendDm(a, ctx(chat), 'op-2', lin.id, 'B');
  assert.ok(r1.ok && r2.ok);
  markCounted(a, [r1.ok ? r1.eventId : ''], { mid: 'm2', swipe: 0 });
  const res = userRevokeEvents(a, chat, [r1.ok ? r1.eventId : '', r2.ok ? r2.eventId : '']);
  assert.deepEqual(res.revoked, [r2.ok ? r2.eventId : '']);
  assert.equal(res.needsRollback.length, 1);
});

test('integrity 不一致时分叉为新存档并递增运行代次', () => {
  const a = createArchive('integ-1');
  const same = loadArchive(a, 'integ-1');
  assert.equal(same.kind, 'same');
  const forked = loadArchive(a, 'integ-2');
  assert.equal(forked.kind, 'forked');
  if (forked.kind === 'forked') {
    assert.notEqual(forked.archive.archiveId, a.archiveId);
    assert.equal(forked.archive.lineage[0]?.parentArchiveId, a.archiveId);
    assert.equal(forked.archive.epoch, a.epoch + 1);
  }
  assert.equal(loadArchive({ v: 99 }, 'x').kind, 'unsupported');
});

// ---------- 解析 ----------

test('解析：未闭合标签和损坏 JSON 不提交；代码围栏可解析', () => {
  assert.equal(parseUpdate('<stphone_update>{"v":1,"proposals":[').ok, false);
  assert.equal(parseUpdate('<stphone_update>{bad}</stphone_update>').ok, false);
  const ok = parseUpdate('前文<stphone_update>\n```json\n{"v":1,"proposals":[]}\n```\n</stphone_update>');
  assert.ok(ok.ok);
});

// ---------- 存储 ----------

test('写盘失败时保持原状态；过期凭证的结果被丢弃', async () => {
  const { a, lin, chat } = setup();
  let fail = true;
  const store = new Store('chat-1', a, { save: async () => { if (fail) throw new Error('disk'); } });
  await assert.rejects(store.commit(d => ({ changed: true, value: userSendDm(d, ctx(chat), 'op-x', lin.id, 'hi') })));
  assert.equal(store.state.events.filter(e => e.type === 'dm.send').length, 0);
  fail = false;
  const t = store.ticket();
  await store.commit(d => {
    d.epoch += 1; // 模拟恢复存档，新运行代次
    return { changed: true, value: null };
  });
  await assert.rejects(store.commit(d => ({ changed: true, value: userSendDm(d, ctx(chat), 'op-y', lin.id, 'late') }), t), /过期/);
});

// ---------- 协调器 ----------

function fakeGen(outputs: string[]): Generator & { calls: number } {
  const g = {
    calls: 0,
    async generate() {
      const out = outputs[Math.min(g.calls, outputs.length - 1)] ?? '';
      g.calls += 1;
      await new Promise(r => setTimeout(r, 5));
      return out;
    },
  };
  return g;
}

test('协调器：同范围请求合并、格式错误修复一次、空结果不写盘', async () => {
  const { a, lin, chat } = setup();
  let saves = 0;
  const store = new Store('chat-1', a, { save: async () => void saves++ });
  const good = `<stphone_update>${JSON.stringify({ v: 1, proposals: [npcMsg(lin.id, '刚下课')] })}</stphone_update>`;
  const gen = fakeGen(['oops', good]);
  const co = new Coordinator(store, gen, () => chat, { refreshCooldownMs: 0 });
  const spec = { input: { mode: 'refresh' as const, charName: 'c', userName: 'u', lore: '', recentStory: [], scopePersonId: lin.id }, source: { kind: 'refresh' as const, requestId: 'q', anchor: { mid: 'm2' } } };
  const [r1, r2] = await Promise.all([co.submit(spec), co.submit(spec)]);
  assert.equal(r1, r2);
  assert.equal(r1.status, 'done');
  assert.equal(gen.calls, 2);
  assert.equal(saves, 1);
  assert.equal(convList(store.state, chat)[0]?.unread, 1);

  const empty = new Coordinator(store, fakeGen(['<stphone_update>{"v":1,"proposals":[]}</stphone_update>']), () => chat, { refreshCooldownMs: 0 });
  assert.equal((await empty.submit(spec)).status, 'empty');
  assert.equal(saves, 1);
});

test('协调器：刷新冷却', async () => {
  const { a, chat } = setup();
  const store = new Store('chat-1', a, { save: async () => {} });
  let now = 0;
  const co = new Coordinator(store, fakeGen(['<stphone_update>{"v":1,"proposals":[]}</stphone_update>']), () => chat, { refreshCooldownMs: 15000, now: () => now });
  const spec = { input: { mode: 'refresh' as const, charName: 'c', userName: 'u', lore: '', recentStory: [] }, source: { kind: 'refresh' as const, requestId: 'q', anchor: null } };
  await co.submit(spec);
  assert.equal((await co.submit(spec)).status, 'failed');
  now = 16000;
  assert.equal((await co.submit(spec)).status, 'empty');
});

test('从正文提取的消息视为已被该正文计入，NPC 主动消息仍是新事件', () => {
  const { a, lin } = setup();
  const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
  applyProposals(
    a,
    [
      { type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin.id, to: 'user', content: { text: '正文里写的' } },
      npcMsg(lin.id, '之后主动发的'),
    ],
    ctx(chat, replySrc(0)),
  );
  const inj = buildInjection(a, chat);
  assert.equal(inj.newEventIds.filter(id => a.events.find(e => e.id === id)?.type === 'dm.send').length, 1);
  assert.doesNotMatch(inj.text.split('【手机：近期')[0] ?? '', /正文里写的/);
});
