import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson } from '../src/core/apply.ts';
import { buildInjection, buildUpdatePrompt } from '../src/core/context.ts';
import { buildDatingChatPrompt, buildProfilesPrompt, cleanProfiles, datingOf, datingSummary, swipe } from '../src/core/dating.ts';
import { analyzeSamples, describeFeel, lineAt, parseLyrics, parseMusicLink, songShareDesc } from '../src/core/music.ts';
import { buildMailPrompt } from '../src/core/mail-prompt.ts';
import { userSendMail } from '../src/core/mail.ts';
import type { Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }, { mid: 'm1', swipe: 0, isUser: true, isSystem: false, text: '' }] };
const ctx = () => ({ chat, source: { kind: 'phone_op' as const, requestId: 'op', anchor: { mid: 'm1' } }, limits: DEFAULT_LIMITS, now: Date.now() });

test('歌词：LRC 跟着唱、纯文本也能看；平台链接；听感描述', () => {
  const l = parseLyrics('[ti:晴天]\n[ar:某歌手]\n[00:12.50]第一句\n[00:15.00][01:02.00]副歌\n[00:20.3]第二句');
  assert.equal(l.synced, true);
  assert.equal(l.title, '晴天');
  assert.deepEqual(l.lines.map(x => x.text), ['第一句', '副歌', '第二句', '副歌']);
  assert.equal(lineAt(l.lines, 16), 1);
  assert.equal(lineAt(l.lines, 5), -1);
  const p = parseLyrics('第一行\n\n第二行');
  assert.equal(p.synced, false);
  assert.equal(p.lines.length, 2);
  assert.equal(parseMusicLink('https://music.163.com/#/song?id=186016')?.embed, 'https://music.163.com/outchain/player?type=2&id=186016&auto=0&height=66');
  assert.equal(parseMusicLink('https://open.spotify.com/track/abc123')?.platform, 'Spotify');
  assert.equal(parseMusicLink('https://y.qq.com/n/ryqq/songDetail/xyz')?.embed, undefined);
  assert.equal(parseMusicLink('不是链接'), null);
  // 120 BPM 的鼓点
  const rate = 8000;
  const data = new Float32Array(rate * 20);
  for (let i = 0; i < data.length; i++) {
    const beat = (i % (rate / 2)) < 400;
    data[i] = (beat ? 0.8 : 0.05) * Math.sin(i / 3);
  }
  const f = analyzeSamples(data, rate);
  assert.ok(Math.abs(f.bpm - 120) < 8, `bpm ${f.bpm}`);
  assert.match(describeFeel(f), /BPM/);
  const desc = songShareDesc({ title: '晴天', artist: '某歌手', feel: f }, ['一', '二', '三', '四', '五', '六', '七', '八', '九']);
  assert.ok(!desc.includes('九'), '最多分享 8 句');
});

test('约会：匿名、成年、真名不能当网名、熟人只在打开时出现；配对由兴趣决定；只告诉正文', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  const d = datingOf(a);
  d.me = { nick: '雨天', age: 22, gender: 'female', want: 'all', bio: '喜欢猫', tags: ['猫'], looking: '交朋友' };
  const raw = { profiles: [
    { nick: '晚风', gender: 'male', age: 24, dist: 3, bio: '夜跑', tags: ['跑步'], prompts: [{ q: '周末通常在做什么', a: '睡觉' }], look: '戴帽子', voice: '短句', interest: 0.9, person: lin.id },
    { nick: '小未成年', age: 16, bio: '' },
    { nick: '林澈', age: 20 },
  ] };
  const ps = cleanProfiles(a, raw);
  assert.deepEqual(ps.map(p => p.nick), ['晚风']);
  assert.equal(ps[0]!.person, undefined, '程序没挑中 TA 时，模型写了也不会挂上人物');
  d.known = true;
  const ps2 = cleanProfiles(a, { profiles: [{ ...raw.profiles[0], nick: '晚风2' }] }, Date.now(), lin.id);
  assert.equal(ps2[0]!.person, lin.id);
  d.profiles.push(...ps, ...ps2);
  assert.equal(swipe(d, ps[0]!.id, 'like', 0.5), true);
  assert.equal(swipe(d, ps2[0]!.id, 'pass', 0), false);
  assert.equal(d.matches.length, 1);
  d.matches[0]!.msgs.push({ who: 'me', text: '你好', at: 1 });
  const pr = buildDatingChatPrompt(a, chat, ps[0]!.id, { user: '小雨', char: 'c' })!;
  assert.match(pr.user, /网名：雨天/);
  assert.doesNotMatch(pr.user, /小雨/, '对方不知道 {{user}} 的名字');
  assert.match(buildProfilesPrompt(a, chat, { user: '小雨', char: 'c' }, '', lin.id).user, /这次可以考虑的一个剧情人物/);
  assert.doesNotMatch(buildProfilesPrompt(a, chat, { user: '小雨', char: 'c' }, '').user, /剧情人物/);
  assert.match(datingSummary(a, id => a.people[id]!.name).join('\n'), /只有 \{\{user\}\} 自己知道/);
  // 约会软件不会出现在给人物的更新提示里
  const up = buildUpdatePrompt(a, chat, { mode: 'refresh', charName: 'c', userName: '小雨', lore: '', recentStory: [] });
  assert.doesNotMatch(up.user, /雨天|晚风/);
  assert.match(up.user, /【隐私】/);
  assert.match(buildInjection(a, chat).text, /隐私：手机里的内容默认只有当事人知道/);
});

test('隐私：学校、公司的邮件生成看不到联系人写给 {{user}} 的信', () => {
  const a = createArchive('i');
  const lin = userCreatePerson(a, { name: '林澈', summary: '同桌' }) as Person;
  userAddContact(a, ctx(), 'c', lin.id);
  userSendMail(a, ctx(), 'm', { to: lin.id, style: 'email', subject: '秘密的事', body: '只告诉你' });
  const pr = buildMailPrompt(a, chat, { charName: 'c', userName: 'u', lore: '', persona: '', recentStory: [], mode: 'inbox' });
  assert.doesNotMatch(pr.user, /秘密的事/);
});
