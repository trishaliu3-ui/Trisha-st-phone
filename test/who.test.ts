// 1.1 认人：简称、别名、备注都认；只对得上一个就归给他，几个都对得上才问
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, type ApplyContext } from '../src/core/apply.ts';
import { chatLineProposals } from '../src/core/storychat.ts';
import type { EventSource, Person } from '../src/core/types.ts';
import { autoAliases, findOne, findPerson, normName } from '../src/core/who.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource = op): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });

test('自动简称：分隔符两段、三字中文名的名、复姓；一个字的不要', () => {
  assert.deepEqual(autoAliases('托比·莫兰'), ['托比', '莫兰']);
  assert.deepEqual(autoAliases('Flynn Harlow'), ['Flynn', 'Harlow']);
  assert.deepEqual(autoAliases('许宁安'), ['宁安']);
  assert.deepEqual(autoAliases('欧阳明月'), ['明月']);
  assert.deepEqual(autoAliases('林澈'), []);
  assert.deepEqual(autoAliases('房东王姐'), []);
});

test('统一写法：全角半角、括号、空白、大小写', () => {
  assert.equal(normName('托比 · 莫兰'), normName('托比·莫兰'));
  assert.equal(normName('Ｆｌｙｎｎ'), 'flynn');
  assert.equal(normName('（林澈）'), normName('(林澈)'));
});

test('找人：简称对全名、全名对简称、别名、备注；几个都对得上返回候选', () => {
  const a = createArchive('i');
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  const xu = userCreatePerson(a, { name: '许宁安', summary: '', aliases: ['学姐'] }) as Person;
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  a.contacts[lin.id]!.remark = '同桌';
  assert.equal(findOne(a, '托比'), toby.id);
  assert.equal(findOne(a, '莫兰'), toby.id);
  assert.equal(findOne(a, '托比 · 莫兰'), toby.id);
  assert.equal(findOne(a, '宁安'), xu.id);
  assert.equal(findOne(a, '学姐'), xu.id);
  assert.equal(findOne(a, '同桌'), lin.id);
  assert.equal(findOne(a, '@林澈'), lin.id);
  // 只存了简称“托比”的人，正文写全名也认得
  const b = createArchive('j');
  const t2 = userCreatePerson(b, { name: '托比', summary: '' }) as Person;
  assert.equal(findOne(b, '托比·莫兰'), t2.id);
  // 推出来的简称互相撞不算：“林宁安”不是“许宁安”
  assert.equal(findPerson(a, '林宁安'), null);
  // 两个姓莫兰的人：“莫兰”对不上唯一一个
  const mia = userCreatePerson(a, { name: '米娅·莫兰', summary: '' }) as Person;
  const r = findPerson(a, '莫兰');
  assert.ok(r && 'ambiguous' in r);
  assert.deepEqual(new Set((r as { ambiguous: string[] }).ambiguous), new Set([toby.id, mia.id]));
  assert.equal(findOne(a, '托比'), toby.id);
});

test('模型用简称新建人物：归给已有的人，后面的消息也记到他名下，不出现陌生人', () => {
  const a = createArchive('i');
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', toby.id);
  const r = applyProposals(a, [
    { ref: 'n1', type: 'person.create', kind: 'new', origin: 'extracted', person: { name: '托比', summary: '正文里发来消息的人' } },
    { ref: 'm1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: '$n1', to: 'user', content: { text: '到了吗' } },
  ] as never, ctx(reply));
  assert.equal(r[0]!.outcome, 'noop');
  assert.equal(r[1]!.outcome, 'committed');
  assert.equal(Object.keys(a.people).length, 1);
  const msg = a.events.find(e => e.type === 'dm.send' && e.payload.text === '到了吗')!;
  assert.equal(msg.actor, toby.id);
  assert.notEqual(msg.payload.stranger, true);
});

test('简称对得上两个人：先问（needs_info，列出候选），不乱归', () => {
  const a = createArchive('i');
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  const mia = userCreatePerson(a, { name: '米娅·莫兰', summary: '' }) as Person;
  const r = applyProposals(a, [{ ref: 'n1', type: 'person.create', kind: 'new', origin: 'extracted', person: { name: '莫兰' } }] as never, ctx(reply));
  assert.equal(r[0]!.outcome, 'needs_info');
  const ev = a.events.find(e => e.type === 'person.create' && e.status === 'needs_info')!;
  assert.deepEqual(new Set(ev.payload.candidates as string[]), new Set([toby.id, mia.id]));
  assert.equal(Object.keys(a.people).length, 2);
});

test('固定格式聊天行用简称：认出是已有联系人，不新建陌生人', () => {
  const a = createArchive('i');
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', toby.id);
  const ps = chatLineProposals(a, chat, [{ type: 'text', from: '托比', to: '小雨', content: '在吗', extra: '', time: '' }] as never, { user: '小雨', char: '青川高中' });
  assert.equal(ps.filter(p => p.type === 'person.create').length, 0);
  assert.equal(ps[0]!.actor, toby.id);
});

test('1.2 合并：陌生人“这是……”已有联系人，消息并过去、重复那句作废、多出的人删掉、叫法记成别名', async () => {
  const { userMergePerson } = await import('../src/core/merge.ts');
  const { checkArchive } = await import('../src/core/check.ts');
  const { convMessages } = await import('../src/core/views.ts');
  const { dmConvId, userSendDm } = await import('../src/core/apply.ts');
  const a = createArchive('i');
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', toby.id);
  applyProposals(a, [{ ref: 'm0', type: 'dm.send', kind: 'new', origin: 'extracted', actor: toby.id, to: 'user', content: { text: '我到楼下了（快点）' } }] as never, ctx(reply));
  // 旧版本留下的：简称建成了另一个人（陌生人），同一句话又进来一遍，只是括号变了
  const dupe = userCreatePerson(a, { name: '托比', summary: '正文里发来消息的人' }) as Person;
  a.events.push({ ...a.events.at(-1)!, id: 'ev_dupe', seq: ++a.seq, actor: dupe.id, payload: { to: 'user', text: '我到楼下了(快点)', stranger: true } });
  a.events.push({ ...a.events.at(-1)!, id: 'ev_new', seq: ++a.seq, actor: dupe.id, payload: { to: 'user', text: '外面好冷', stranger: true } });
  userSendDm(a, ctx(), 'u1', dupe.id, '马上');
  assert.ok(checkArchive(a, chat).some(i => /可能是同一个人[\s\S]*这是……/.test(i.text)));
  const r = userMergePerson(a, chat, 'mg1', dupe.id, toby.id);
  assert.equal(r.ok, true);
  assert.equal(a.people[dupe.id], undefined);
  assert.equal(a.convs[dmConvId(dupe.id)], undefined);
  const texts = convMessages(a, chat, dmConvId(toby.id)).map(m => m.text);
  assert.deepEqual(texts.filter(t => /楼下/.test(t)).length, 1);
  assert.ok(texts.includes('外面好冷'));
  assert.ok(texts.includes('马上'));
  assert.equal(a.events.find(e => e.id === 'ev_new')!.payload.stranger, undefined);
  // “托比”本来就是自动简称，不用另记；再来一次是重复操作
  assert.ok(!a.people[toby.id]!.aliases.includes('托比'));
  assert.equal((userMergePerson(a, chat, 'mg1', dupe.id, toby.id) as { duplicate: boolean }).duplicate, true);
  assert.ok(!checkArchive(a, chat).some(i => /可能是同一个人/.test(i.text)));
});

test('1.2 合并：外号记成别名，下次正文直接认出', async () => {
  const { userMergePerson } = await import('../src/core/merge.ts');
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const nick = userCreatePerson(a, { name: '阿澈', summary: '' }) as Person;
  assert.equal(userMergePerson(a, chat, 'mg', nick.id, lin.id).ok, true);
  assert.deepEqual(a.people[lin.id]!.aliases, ['阿澈']);
  assert.equal(findOne(a, '阿澈'), lin.id);
});

test('1.3 去重：括号全角半角、标点不同也算同一句；不管记在哪个名字下；人物的短句照常', () => {
  const a = createArchive('i');
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', toby.id);
  const send = (actor: string, text: string, origin = 'extracted', ref = 'x') =>
    applyProposals(a, [{ ref, type: 'dm.send', kind: 'new', origin, actor, to: 'user', content: { text } }] as never, ctx(reply))[0]!;
  assert.equal(send(toby.id, '我到楼下了（快点）').outcome, 'committed');
  assert.equal(send(toby.id, '我到楼下了(快点)!').outcome, 'noop');
  // 陌生人用另一个名字又发了同一句较长的话
  const stranger = userCreatePerson(a, { name: '楼下那个人', summary: '' }) as Person;
  assert.equal(send(stranger.id, '我到楼下了 (快点)').outcome, 'noop');
  // 人物在手机上连着回“嗯”是正常的
  assert.equal(send(toby.id, '嗯', 'npc_initiative', 'a').outcome, 'committed');
  assert.equal(send(toby.id, '嗯', 'npc_initiative', 'b').outcome, 'committed');
  // 正文里提取到的短句重复才去掉
  assert.equal(send(toby.id, '嗯。', 'extracted', 'c').outcome, 'noop');
});

test('1.3 去重：固定格式聊天行里标点不同的同一句不再记', () => {
  const a = createArchive('i');
  const toby = userCreatePerson(a, { name: '托比·莫兰', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', toby.id);
  applyProposals(a, [{ ref: 'm', type: 'dm.send', kind: 'new', origin: 'extracted', actor: toby.id, to: 'user', content: { text: '明天见（别迟到）' } }] as never, ctx(reply));
  const ps = chatLineProposals(a, chat, [{ type: 'text', from: '托比', to: '小雨', content: '明天见(别迟到)', extra: '', time: '' }] as never, { user: '小雨', char: '青川高中' });
  assert.equal(ps.length, 0);
});

test('1.4 正文里写了你回的原话：照收，标“正文里发的”，可以撤；原话对不上才待确认，消息列表看得到', async () => {
  const { convList, convMessages } = await import('../src/core/views.ts');
  const { dmConvId, userRevokeEvents } = await import('../src/core/apply.ts');
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const zhou = userCreatePerson(a, { name: '周屿', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userAddContact(a, ctx(), 'c2', zhou.id);
  const story = '小雨想了想，回了林澈一句：“明天早上七点，校门口见。”又给周屿发了个表情。';
  const c = { ...ctx(reply), userInput: '我回复他们', storyText: story };
  const r = applyProposals(a, [
    { ref: 'u1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin.id, content: { text: '明天早上七点，校门口见' } },
    { ref: 'u2', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: zhou.id, content: { text: '你作业借我抄一下' } },
  ] as never, c);
  assert.equal(r[0]!.outcome, 'committed');
  assert.equal(r[1]!.outcome, 'needs_info');
  const m = convMessages(a, chat, dmConvId(lin.id)).find(x => x.mine)!;
  assert.equal(m.fromStory, true);
  // 玩家输入里本来就有的，不算“正文里发的”
  const r2 = applyProposals(a, [{ ref: 'u3', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin.id, content: { text: '我回复他们' } }] as never, c);
  assert.equal(r2[0]!.outcome, 'committed');
  assert.notEqual(convMessages(a, chat, dmConvId(lin.id)).find(x => x.text === '我回复他们')!.fromStory, true);
  const list = convList(a, chat);
  assert.equal(list.find(x => x.key === zhou.id)!.pending, 1);
  assert.equal(list.find(x => x.key === lin.id)!.pending, undefined);
  userRevokeEvents(a, chat, [m.eventId], { force: true });
  assert.ok(!convMessages(a, chat, dmConvId(lin.id)).some(x => x.text === '明天早上七点，校门口见'));
});

test('1.5 顺序：你那句还在待确认，TA 的回复先压着；确认后一起出现，说没发过就一起作废', async () => {
  const { convMessages } = await import('../src/core/views.ts');
  const { dmConvId, userConfirmPending, userDiscardPending } = await import('../src/core/apply.ts');
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const zhou = userCreatePerson(a, { name: '周屿', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  userAddContact(a, ctx(), 'c2', zhou.id);
  const c = { ...ctx(reply), userInput: '回消息', storyText: '小雨回了他们。' };
  const r = applyProposals(a, [
    { ref: 'u1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin.id, content: { text: '好啊，明天见' } },
    { ref: 'l1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: lin.id, to: 'user', content: { text: '那说定了，别迟到' } },
    { ref: 'u2', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: zhou.id, content: { text: '不借' } },
    { ref: 'z1', type: 'dm.send', kind: 'new', origin: 'extracted', actor: zhou.id, to: 'user', content: { text: '小气鬼' } },
    { ref: 'z0', type: 'dm.send', kind: 'new', origin: 'npc_initiative', actor: zhou.id, to: 'user', content: { text: '在吗在吗在吗' } },
  ] as never, c);
  assert.deepEqual(r.map(x => x.outcome), ['needs_info', 'needs_info', 'needs_info', 'needs_info', 'needs_info']);
  const lc = () => convMessages(a, chat, dmConvId(lin.id)).filter(m => m.status === 'committed').map(m => m.text);
  const zc = () => convMessages(a, chat, dmConvId(zhou.id)).filter(m => m.status === 'committed').map(m => m.text);
  assert.deepEqual(lc(), []);
  assert.equal(userConfirmPending(a, r[0]!.eventId!, undefined, chat).ok, true);
  assert.deepEqual(lc(), ['好啊，明天见', '那说定了，别迟到']);
  assert.equal(userDiscardPending(a, r[2]!.eventId!), true);
  assert.deepEqual(zc(), []);
  // 没有待确认的时候，人物照常回
  const r2 = applyProposals(a, [{ ref: 'z2', type: 'dm.send', kind: 'new', origin: 'extracted', actor: zhou.id, to: 'user', content: { text: '睡了吗' } }] as never, c);
  assert.equal(r2[0]!.outcome, 'committed');
});

test('1.6 表情：库里没有就挑意思接近的；实在没有显示“[表情：名字]”', async () => {
  const { matchSticker, richFromProposal, richLabel } = await import('../src/core/wechat.ts');
  const lib = [{ id: 's1', meaning: '撒娇' }, { id: 's2', meaning: '哈哈大笑' }, { id: 's3', meaning: '晚安' }] as never[];
  assert.equal((matchSticker('讨好', lib) as { id: string } | undefined)?.id, 's1');
  assert.equal((matchSticker('偷笑', lib) as { id: string } | undefined)?.id, 's2');
  assert.equal(matchSticker('翻白眼', lib), undefined);
  const r = richFromProposal({ sticker: '翻白眼' } as never, lib)!;
  assert.equal(r.kind, 'sticker');
  assert.equal(richLabel({ kind: 'sticker', text: r.text }, false), '[表情：翻白眼]');
});

test('1.7 问题报告里的待确认记录：谁、什么、为什么', async () => {
  const { pendingRecords } = await import('../src/core/check.ts');
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c1', lin.id);
  applyProposals(a, [{ ref: 'u', type: 'dm.send', kind: 'new', origin: 'extracted', actor: 'user', to: lin.id, content: { text: '好' } }] as never, { ...ctx(reply), userInput: '嗯' });
  const p = pendingRecords(a);
  assert.equal(p.length, 1);
  assert.equal(p[0]!.谁, '我 → 林澈');
  assert.match(p[0]!.原因, /原文/);
});
