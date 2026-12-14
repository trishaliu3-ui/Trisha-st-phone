import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { findAvatarLink, nameForms, sliceFor } from '../src/core/lore-slice.ts';
import { cleanOnline, onlineText } from '../src/core/online.ts';
import { styleAllowance, styleProblem } from '../src/core/style.ts';
import { momentStates, momentViewers } from '../src/core/social.ts';
import { guessWorld } from '../src/core/world-style.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm0' } };
const reply: EventSource = { kind: 'reply', requestId: 'r', anchor: { mid: 'm0', swipe: 0 } };
const ctx = (source: EventSource = op, extra: Partial<ApplyContext> = {}): ApplyContext => ({ chat, source, limits: DEFAULT_LIMITS, now: 1, ...extra });

// 一个写法常见的多人条目（虚构的，只用来测切段）
const LORE = `【线上风格】
统一：昵称都是自己的名字

    白桦·伊万
    - 头像：结霜的叶子，没有自拍
    - 聊天:
      - 回复极短，不用 emoji
      - 几乎不主动发起对话

    周子墨
      - 头像:自拍
    - 聊天:
      - 大量使用爱心 emoji
      - 回复很快

特性:
  - 会随着好感变化
【头像】
白桦：（叶子）https://example.com/a/leaf.jpg
周子墨：（自拍）https://example.com/b/me.png
`;

test('多人条目按人切段；名字简写也认；头像链接', () => {
  const a = sliceFor(LORE, nameForms('白桦·伊万'), nameForms('周子墨'));
  assert.match(a, /回复极短/);
  assert.doesNotMatch(a, /大量使用爱心/);
  assert.doesNotMatch(a, /会随着好感变化/);
  const b = sliceFor(LORE, nameForms('周子墨'), nameForms('白桦·伊万'));
  assert.match(b, /大量使用爱心/);
  assert.doesNotMatch(b, /回复极短/);
  assert.deepEqual(nameForms('白桦·伊万'), ['白桦·伊万', '白桦']);
  assert.equal(findAvatarLink(LORE, nameForms('白桦·伊万')), 'https://example.com/a/leaf.jpg');
  assert.equal(findAvatarLink(LORE, ['没这个人']), undefined);
});

test('手机上的样子：新的几项读得进来，写给模型', () => {
  const o = cleanOnline({ initiative: '几乎不主动', posts: 'rarely', social: '只看不互动', calls: true, postStyle: '书页配一个句号', avatar: '结霜的叶子', typing: '回复极短，不用 emoji，夹俄语短词' })!;
  assert.equal(o.initiative, 'never');
  assert.equal(o.posts, 'rarely');
  assert.equal(o.social, 'lurk');
  assert.equal(o.calls, true);
  const t = onlineText({ name: 'x', online: o } as Person);
  assert.match(t, /几乎不主动/);
  assert.match(t, /动态很少发（书页配一个句号）/);
  assert.match(t, /爱直接打语音或视频/);
});

test('程序按它把关：不主动的人不主动找你（回你可以）；不发动态；只看不互动', () => {
  const a = createArchive('v40');
  const p = userCreatePerson(a, { name: '白桦', summary: 'x' }) as Person;
  userAddContact(a, ctx(), 'c', p.id);
  p.online = { initiative: 'never', posts: 'never', social: 'lurk' };
  const dm = { ref: 'x', type: 'dm.send', kind: 'new' as const, origin: 'npc_initiative' as const, actor: p.id, to: 'user', content: { text: 'Да.' } };
  assert.equal(applyProposals(a, [dm], ctx(reply))[0]!.outcome, 'rejected', '不会主动');
  userSendDm(a, ctx(), 'd', p.id, '在吗');
  assert.equal(applyProposals(a, [{ ...dm, content: { text: 'Хорошо.' } }], ctx(reply))[0]!.outcome, 'committed', '回你可以');
  assert.equal(applyProposals(a, [{ ref: 'm', type: 'moment.post', origin: 'npc_initiative' as const, actor: p.id, content: { text: '。' } }], ctx(reply))[0]!.outcome, 'rejected');
  // 你发的动态：TA 不点赞，但“看过”
  applyProposals(a, [{ ref: 'u', type: 'moment.post', origin: 'extracted' as const, actor: 'user', content: { text: '今天的书' } }], ctx(reply, { storyText: '发了条朋友圈：今天的书' }));
  const mine = momentStates(a, chat).find(m => m.actor === 'user')!;
  assert.equal(applyProposals(a, [{ ref: 'l', type: 'moment.like', origin: 'npc_initiative' as const, actor: p.id, post: mine.id } as never], ctx(reply))[0]!.outcome, 'rejected');
  let seen = 0;
  for (let i = 0; i < 20; i++) seen += momentViewers(a, { ...mine, id: `${mine.id}${i}` }, 0, 60).length;
  assert.ok(seen >= 10 && seen <= 20, `大多会看：${seen}`);
  assert.deepEqual(momentViewers(a, mine, 0, 10), [], '刚发还没人看');
});

test('风格检查跟人设：爱用表情的不拦，夹外语的放宽长度', () => {
  const heavy = { typing: '语气亲昵，大量使用爱心、闪光 emoji' };
  assert.equal(styleAllowance(heavy).emoji, true);
  assert.equal(styleAllowance({ typing: '不使用任何表情符号（emoji）' }).emoji, false);
  const msg = '好可爱💖✨💖✨';
  assert.ok(styleProblem(msg, [], 'chat', 160));
  assert.equal(styleProblem(msg, [], 'chat', 160, heavy), null);
  const en = 'Hiii! Just saw your post, that cafe looks so cute! We should totally go together sometime, okay?';
  assert.equal(styleProblem(en, [], 'chat', 60), null, '外文字数多，自动放宽');
  assert.ok(styleProblem(en, [], 'chat', 40));
  const mixed = '今天那个 lecture 真的 boring 死了，我在后排睡着了被 professor 点名，丢人丢到家了好吗，下次再也不坐后排了，真的真的再也不了';
  assert.ok(styleProblem(mixed, [], 'chat', 45));
  assert.equal(styleProblem(mixed, [], 'chat', 45, { typing: '中英夹杂' }), null);
});

test('按世界观建议叫法', () => {
  assert.equal(guessWorld('故事发生在英国的一所寄宿学校，学生们用 Instagram 和 iMessage 聊天。'), 'western');
  assert.equal(guessWorld('京城里，王爷带着侍卫回到府邸，陛下召见。江湖传言四起。'), 'ancient');
  assert.equal(guessWorld('杭州的一所高中，同桌每天一起回家。'), 'modern');
});

import { splitMessage } from '../src/core/long-msg.ts';

test('太长的消息拆成几条连发，不再整条丢掉；认真的长消息可以整段发', () => {
  const a = createArchive('long');
  const p = userCreatePerson(a, { name: '白桦', summary: 'x' }) as Person;
  userAddContact(a, ctx(), 'c', p.id);
  p.online = { talk: 'quiet' }; // 一条最多 60 字、一次最多 2 条
  const long = '我知道你生气了。那天的事是我不对，我不该那样说你，也不该不回你消息。其实我后来想了很久，一直想找机会跟你说清楚，可每次打开对话框又不知道怎么开口。你要是还愿意的话，明天下课我在老地方等你。';
  const dm = { ref: 'x', type: 'dm.send', kind: 'new' as const, origin: 'npc_initiative' as const, actor: p.id, to: 'user', content: { text: long } };
  userSendDm(a, ctx(), 'd', p.id, '你还在生气吗');
  const r = applyProposals(a, [dm], ctx(reply));
  assert.ok(r.length >= 2 && r.every(x => x.outcome === 'committed'), JSON.stringify(r));
  const texts = a.events.filter(e => e.type === 'dm.send' && e.actor === p.id).map(e => String(e.payload.text));
  assert.equal(texts.join(''), long.replace(/\s/g, ''));
  assert.ok(texts.every(t => t.length <= 60));
  // 拦下模式
  const r2 = applyProposals(a, [{ ...dm, ref: 'y', content: { text: long + '真的。' } }], ctx(reply, { longMode: 'reject' }));
  assert.equal(r2[0]!.outcome, 'rejected');
  // 认真的长消息：整段
  const b = createArchive('long2');
  const q = userCreatePerson(b, { name: '周', summary: 'x' }) as Person;
  userAddContact(b, ctx(), 'c', q.id);
  q.online = { talk: 'quiet' };
  const r3 = applyProposals(b, [{ ...dm, actor: q.id, long: true } as never], ctx(reply));
  assert.equal(r3.length, 1);
  assert.equal(r3[0]!.outcome, 'committed');
  assert.ok(splitMessage('短的', 10).length === 1);
});
