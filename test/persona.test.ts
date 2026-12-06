import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, projectArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userRevokeEvents, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import { personaHistory, personaOf, userEditPersona } from '../src/core/persona.ts';
import type { EventSource, Person } from '../src/core/types.ts';
import { convMessages } from '../src/core/views.ts';

const chatOf = (...m: [string, number][]): ChatView => ({ messages: m.map(([mid, swipe], i) => ({ mid, swipe, isUser: i % 2 === 1, isSystem: false, text: '' })) });
const chat = chatOf(['m0', 0], ['m1', 0], ['m2', 0]);
const opSrc: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm1' } };
const replySrc: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm2', swipe: 0 } };
const ctx = (source: EventSource = opSrc): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1 });

test('人设随剧情变化：跟着楼层走，切换回复后恢复；需要依据；可撤销', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '冷淡寡言的同桌', speechStyle: '短句' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  const bad = applyProposals(a, [{ ref: 'e', type: 'person.evolve', actor: lin.id, person: { summary: '开始在意小雨' } }], ctx(replySrc));
  assert.equal(bad[0]!.outcome, 'rejected');
  const r = applyProposals(a, [{ ref: 'e', type: 'person.evolve', actor: lin.id, person: { summary: '嘴上冷淡，其实很在意小雨' }, basis: '雨天送伞' }], ctx(replySrc));
  assert.equal(r[0]!.outcome, 'committed');
  assert.equal(personaOf(a, chat, lin.id).summary, '嘴上冷淡，其实很在意小雨');
  assert.equal(personaOf(a, chat, lin.id).speechStyle, '短句');
  assert.equal(projectArchive(a, chat).people[lin.id]!.summary, '嘴上冷淡，其实很在意小雨');
  assert.equal(a.people[lin.id]!.summary, '冷淡寡言的同桌'); // 原始设定不动
  const swiped = chatOf(['m0', 0], ['m1', 0], ['m2', 1]);
  assert.equal(personaOf(a, swiped, lin.id).summary, '冷淡寡言的同桌');
  const prompt = buildUpdatePrompt(projectArchive(a, chat), chat, { mode: 'refresh', charName: '', userName: '小雨', lore: '', recentStory: [], memory: '第3章：两人和好' });
  assert.match(prompt.user, /其实很在意小雨/);
  assert.match(prompt.user, /长期记忆[\s\S]*两人和好/);
  const h = personaHistory(a, chat, lin.id);
  assert.equal(h.length, 1);
  assert.equal(h[0]!.before.summary, '冷淡寡言的同桌');
  userRevokeEvents(a, chat, [h[0]!.eventId], { force: true });
  assert.equal(personaOf(a, chat, lin.id).summary, '冷淡寡言的同桌');
});

test('手动修改人设：不挂楼层，回退剧情也保留；之后的自动变化接着它', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: 'A' }) as Person;
  assert.ok(userEditPersona(a, ctx(), 'x', lin.id, { summary: 'B' }).ok);
  const early = chatOf(['m0', 0]);
  assert.equal(personaOf(a, early, lin.id).summary, 'B');
  applyProposals(a, [{ ref: 'e', type: 'person.evolve', actor: lin.id, person: { summary: 'C' }, basis: '剧情' }], ctx(replySrc));
  assert.equal(personaOf(a, chat, lin.id).summary, 'C');
  assert.deepEqual(personaHistory(a, chat, lin.id).map(c => c.origin), ['npc_initiative', 'user']);
});

test('分享：卡片进入会话，注入里带上分享内容；人物也能分享', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  const share = { source: 'link', title: '猫咪为什么喜欢纸箱', desc: '研究发现纸箱让猫有安全感' };
  assert.ok(userSendDm(a, ctx(), 's', lin.id, share.title, 'share', { share }).ok);
  const m = convMessages(a, chat, `dm_${lin.id}`)[0]!;
  assert.equal(m.kind, 'share');
  assert.equal(m.share!.desc, '研究发现纸箱让猫有安全感');
  assert.match(buildInjection(a, chat).text, /分享·链接「猫咪为什么喜欢纸箱」：研究发现纸箱让猫有安全感/);
  const chatShare = { source: 'chat', title: '聊天记录', desc: '', items: [{ name: '苏晚', text: '今晚火锅？' }] };
  userSendDm(a, ctx(), 's2', lin.id, '聊天记录', 'share', { share: chatShare });
  assert.match(buildInjection(a, chat).text, /苏晚：今晚火锅？/);
  const r = applyProposals(a, [{ ref: 'z', type: 'dm.send', actor: lin.id, to: 'user', content: { share: { title: '篮球赛直播', desc: '今晚八点' } } }], ctx(replySrc));
  assert.equal(r[0]!.outcome, 'committed');
  assert.equal(convMessages(a, chat, `dm_${lin.id}`).at(-1)!.share!.title, '篮球赛直播');
});

test('已故 / 失踪的人：不能加为联系人，不能在手机上行动', () => {
  const a = createArchive('i');
  const ghost = userCreatePerson(a, { name: '林父', summary: '', status: 'dead' }) as Person;
  assert.equal(userAddContact(a, ctx(), 'c', ghost.id).ok, false);
  const r = applyProposals(a, [{ ref: 'm', type: 'moment.post', actor: ghost.id, content: { text: '…' } }, { ref: 'k', type: 'contact.add', origin: 'extracted', to: ghost.id }], ctx(replySrc));
  assert.deepEqual(r.map(x => x.outcome), ['rejected', 'rejected']);
  const prompt = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: '', userName: '小雨', lore: '', recentStory: [] });
  assert.match(prompt.user, /林父｜已故/);
});

test('删除人物：只删联系人保留资料；彻底删除后不再出现在提示词和群成员里', async () => {
  const { userDeletePerson } = await import('../src/core/apply.ts');
  const { userCreateGroup, groupStates } = await import('../src/core/social.ts');
  const a = createArchive('i');
  const x = userCreatePerson(a, { name: '错误人物', summary: '' }) as Person;
  const y = userCreatePerson(a, { name: '林澈', summary: '' }) as Person;
  const z = userCreatePerson(a, { name: '苏晚', summary: '' }) as Person;
  for (const p of [x, y, z]) userAddContact(a, ctx(), `c${p.id}`, p.id);
  userCreateGroup(a, ctx(), 'g', '', [x.id, y.id, z.id]);
  userSendDm(a, ctx(), 'm', x.id, '你好');
  assert.ok(userDeletePerson(a, x.id, 'contact'));
  assert.ok(a.people[x.id] && !a.contacts[x.id]);
  assert.ok(a.convs[`dm_${x.id}`]!.hidden);
  assert.ok(userDeletePerson(a, x.id, 'all'));
  assert.equal(a.people[x.id], undefined);
  assert.deepEqual([...groupStates(a, chat).values()][0]!.members, [y.id, z.id]);
  const u = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: '', userName: '小雨', lore: '', recentStory: [] }).user;
  assert.doesNotMatch(u.split('【群聊】')[0]!, /错误人物|未知/);
});
