// 大存档性能测试：npx tsx test/perf/bench.ts
import { createArchive, type ChatView } from '../../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, applyProposals } from '../../src/core/apply.ts';
import { buildInjection, buildUpdatePrompt } from '../../src/core/context.ts';
import { convList, convMessages, totalUnread } from '../../src/core/views.ts';
import { timeline } from '../../src/core/clock.ts';
import { shopState } from '../../src/core/shop.ts';
import { mailState } from '../../src/core/mail.ts';
import { callState } from '../../src/core/calls.ts';
import { squareState } from '../../src/core/square.ts';
import { momentStates, walletState } from '../../src/core/social.ts';
import type { Person } from '../../src/core/types.ts';

const N = Number(process.argv[2] ?? 6000);
const MSGS = Number(process.argv[3] ?? 1500);
const chat: ChatView = { messages: Array.from({ length: MSGS }, (_, i) => ({ mid: `m${i}`, swipe: 0, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const a = createArchive('i');
const people: Person[] = [];
for (let i = 0; i < 12; i++) {
  const ctx = { chat, source: { kind: 'phone_op' as const, requestId: 'op', anchor: { mid: 'm1' } }, limits: DEFAULT_LIMITS, now: Date.now() };
  const p = userCreatePerson(a, { name: `人物${i}`, summary: '测试' }) as Person;
  userAddContact(a, ctx, `c${i}`, p.id);
  people.push(p);
}
for (let i = 0; i < N; i++) {
  const mid = `m${Math.floor((i / N) * MSGS)}`;
  const ctx = { chat, source: { kind: 'reply' as const, requestId: 'r', anchor: { mid, swipe: 0 } }, limits: { ...DEFAULT_LIMITS, maxMessages: 99 }, now: Date.now() };
  const p = people[i % people.length]!;
  if (i % 3 === 0) userSendDm(a, ctx, `s${i}`, p.id, `第 ${i} 条消息，随便说点什么`);
  else applyProposals(a, [{ type: 'dm.send', origin: 'npc_initiative', actor: p.id, to: 'user', content: { text: `回复 ${i}：今天天气不错啊${i}` } } as never], ctx);
}
console.log('events', a.events.length);
const t = (name: string, f: () => unknown) => {
  const s = performance.now();
  f();
  console.log(name.padEnd(24), (performance.now() - s).toFixed(1), 'ms');
};
t('timeline', () => timeline(a, chat));
t('convList', () => convList(a, chat));
t('totalUnread', () => totalUnread(a, chat));
t('convMessages(1)', () => convMessages(a, chat, `dm_${people[0]!.id}`));
t('shopState', () => shopState(a, chat));
t('mailState', () => mailState(a, chat));
t('callState', () => callState(a, chat));
t('squareState', () => squareState(a, chat));
t('momentStates', () => momentStates(a, chat));
t('walletState', () => walletState(a, chat));
t('buildInjection', () => buildInjection(a, chat));
t('buildUpdatePrompt', () => buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: 'u', lore: '', recentStory: [] }));
t('JSON size KB', () => console.log((JSON.stringify(a).length / 1024).toFixed(0)));
