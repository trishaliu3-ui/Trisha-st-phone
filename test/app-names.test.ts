// 任务 3.3：App 改名——世界书里的名字、按世界观的建议、交给正文的一行
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appNamesLine, appNamesPattern, loreAppNames, suggestedName } from '../src/core/app-names.ts';
import { WORLD_NAMES } from '../src/core/world-style.ts';

test('世界书里写明的 App 名字能认出来', () => {
  const lore = '【设定】这座城市的年轻人都用社交平台「回音」发动态。聊天软件叫鸽信，大家几乎不打电话。\n学校邮箱：云笺\n《心跳信号》是本地最火的交友软件。';
  const got = loreAppNames(lore);
  assert.equal(got.square, '回音');
  assert.equal(got.messages, '鸽信');
  assert.equal(got.mail, '云笺');
  assert.equal(got.dating, '心跳信号');
});

test('英文名、冒号写法', () => {
  const got = loreAppNames('Social media: Chirp is where everyone posts. 购物平台：ShopNow，');
  assert.equal(got.square, 'Chirp');
  assert.equal(got.shop, 'ShopNow');
});

test('没写名字的描述不乱认', () => {
  const got = loreAppNames('他很少看社交平台，也不怎么用聊天软件。手机里只有一个音乐软件和相册。');
  assert.deepEqual(got, {});
});

test('建议名字：世界书优先，其次按世界观；和默认一样的不算', () => {
  assert.deepEqual(suggestedName('square', '回声广场', { square: '回音' }, 'western'), { name: '回音', from: 'lore' });
  assert.deepEqual(suggestedName('square', '回声广场', {}, 'western'), { name: 'Feed', from: 'world' });
  assert.equal(suggestedName('square', '回声广场', {}, 'modern'), null);
  assert.equal(suggestedName('mail', '信笺', { mail: '信笺' }, 'modern'), null);
});

test('按世界观的建议覆盖所有 App（设置除外），名字不超过 8 个字', () => {
  const ids = ['phone', 'messages', 'square', 'shop', 'wallet', 'calendar', 'weather', 'reader', 'photos', 'favorites', 'notes', 'search', 'mail', 'games', 'music', 'dating'];
  for (const kind of ['western', 'ancient'] as const) {
    for (const id of ids) assert.ok(WORLD_NAMES[kind][id], `${kind} ${id}`);
    for (const n of Object.values(WORLD_NAMES[kind])) assert.ok(n.length <= 8, n);
  }
});

test('交给正文的一行：只列改过的；没改过就是空串', () => {
  const apps = [
    { id: 'square', name: 'Feed', defaultName: '回声广场' },
    { id: 'shop', name: '好物', defaultName: '好物' },
    { id: 'dating', name: '红线', defaultName: '心动' },
  ];
  const line = appNamesLine(apps);
  assert.match(line, /「Feed」是公开社交平台/);
  assert.match(line, /「红线」是匿名约会软件/);
  assert.doesNotMatch(line, /好物」是/);
  assert.equal(appNamesLine([{ id: 'shop', name: '好物', defaultName: '好物' }]), '');
  const re = appNamesPattern(apps)!;
  assert.ok(re.test('她在feed上刷到一条帖子'));
  assert.ok(!re.test('她在广场上刷到'));
  assert.equal(appNamesPattern([{ name: '好物', defaultName: '好物' }]), null);
});

test('改过名字时，交给正文和更新器的内容里有“App 的叫法”；没改过不带', async () => {
  const { createArchive } = await import('../src/core/archive.ts');
  const { buildInjection, buildUpdatePrompt } = await import('../src/core/context.ts');
  const { namedApps } = await import('../src/core/app-names.ts');
  const chat = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }] };
  const a = createArchive('i');
  const line = appNamesLine(namedApps({ square: { name: 'Feed' }, dating: { name: '红线' } }));
  assert.match(line, /「Feed」/);
  assert.equal(appNamesLine(namedApps({})), '');
  assert.match(buildInjection(a, chat, { appNames: line }).text, /【手机 App 的叫法】[\s\S]*「Feed」是公开社交平台/);
  assert.doesNotMatch(buildInjection(a, chat, {}).text, /App 的叫法/);
  const input = { mode: 'reply' as const, charName: 'c', userName: '小雨', lore: '', recentStory: [], userInput: '', replyText: '' };
  assert.match(buildUpdatePrompt(a, chat, { ...input, appNames: line }).user, /【手机 App 的叫法】\n这部手机上的 App 叫法：「Feed」/);
  assert.doesNotMatch(buildUpdatePrompt(a, chat, input).user, /App 的叫法/);
});
