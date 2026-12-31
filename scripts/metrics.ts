// 统计每种调用拼出来的提示词字数，以及 dist 体积（任务 0.3）。
// 用法：node --import tsx scripts/metrics.ts            → 打印表格
//       node --import tsx scripts/metrics.ts --write    → 同时写进 auto/指标.md 的“最新一次”
// 用固定的小存档（3 个人、几条消息、一条朋友圈）和固定的正文、设定，保证每次量出来可比。
// 这是“规则本身有多长”的基准；真实使用时正文、世界书、记忆会再加上去。
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { createArchive, type ChatView } from '../src/core/archive.ts';
import { DEFAULT_LIMITS, userAddContact, userCreatePerson, userSendDm, type ApplyContext } from '../src/core/apply.ts';
import { buildCallPrompt } from '../src/core/calls.ts';
import { buildUpdatePrompt } from '../src/core/context.ts';
import { buildDatingChatPrompt, buildProfilesPrompt, datingOf } from '../src/core/dating.ts';
import { buildGamePrompt, newGame } from '../src/core/games.ts';
import { buildMailPrompt } from '../src/core/mail-prompt.ts';
import { memoPrompt } from '../src/core/memo.ts';
import { buildShopPrompt } from '../src/core/shop-prompt.ts';
import { userPostMoment } from '../src/core/social.ts';
import { buildSquarePrompt } from '../src/core/square-prompt.ts';
import { buildTheirPhonePrompt } from '../src/core/their-phone.ts';
import type { EventSource, Person } from '../src/core/types.ts';

const chat: ChatView = { messages: [0, 1, 2, 3].map(i => ({ mid: 'm' + i, swipe: 0, isUser: i % 2 === 1, isSystem: false, text: '' })) };
const op: EventSource = { kind: 'phone_op', requestId: 'op', anchor: { mid: 'm3' } };
const ctx: ApplyContext = { chat, source: op, limits: DEFAULT_LIMITS, now: 1 };

const a = createArchive('metrics');
const lin = userCreatePerson(a, { name: '林澈', summary: '同桌，话少，篮球队', speechStyle: '短句，不爱用标点' }) as Person;
const zhou = userCreatePerson(a, { name: '周屿', summary: '林澈的发小，话痨', speechStyle: '爱开玩笑，表情多' }) as Person;
const xu = userCreatePerson(a, { name: '许宁', summary: '学姐，学生会副会长', speechStyle: '温柔，句子完整' }) as Person;
let n = 0;
for (const p of [lin, zhou, xu]) userAddContact(a, { ...ctx, now: ++n }, 'c' + n, p.id);
userSendDm(a, { ...ctx, now: ++n }, 'd1', lin.id, '明天早上几点到');
userSendDm(a, { ...ctx, now: ++n }, 'd2', zhou.id, '作业写完没');
userPostMoment(a, { ...ctx, now: ++n }, 'mo1', '下雨了，忘带伞', '', 'all');

const names = { user: '小雨', char: '青川高中' };
const lore = '青川高中：江南小城的重点中学。林澈：高二（3）班，话少。周屿：林澈的发小。许宁：高三，学生会副会长。';
const recentStory = [
  { speaker: '小雨', text: '放学后去了图书馆。' },
  { speaker: '青川高中', text: '雨下得很大。林澈在门口等了一会儿，最后还是把伞塞给了小雨，自己冒雨跑回了宿舍。' },
];
const base = { charName: names.char, userName: names.user, lore, recentStory };

type Row = { name: string; system: number; user: number };
const rows: Row[] = [];
const add = (name: string, p: { system: string; user: string } | null | undefined) => {
  if (p) rows.push({ name, system: [...p.system].length, user: [...p.user].length });
};

add('正文后更新（reply）', buildUpdatePrompt(a, chat, { ...base, mode: 'reply', userInput: '谢谢你的伞', replyText: recentStory[1]!.text }));
add('正文后更新·只看不动', buildUpdatePrompt(a, chat, { ...base, mode: 'reply', userInput: '谢谢你的伞', replyText: recentStory[1]!.text, extractOnly: true }));
add('刷新（refresh）', buildUpdatePrompt(a, chat, { ...base, mode: 'refresh' }));
add('聊天回复（phone_reply 私聊）', buildUpdatePrompt(a, chat, { ...base, mode: 'phone_reply', scopePersonId: lin.id }));
add('朋友圈（phone_reply 动态）', buildUpdatePrompt(a, chat, { ...base, mode: 'phone_reply', scopeMoments: true }));
for (const mode of ['feed', 'trends', 'topic', 'react', 'dm', 'account'] as const)
  add(`广场·${mode}`, buildSquarePrompt(a, chat, { ...base, mode, tag: '期中考试', account: '青川吐槽君', post: '今天的雨好大' }));
for (const mode of ['home', 'search', 'gift', 'category'] as const)
  add(`好物·${mode}`, buildShopPrompt(a, chat, { ...base, mode, query: '雨伞', person: lin.id, category: '文具' }));
add('电话·接不接', buildCallPrompt(a, chat, { with: lin.id, kind: 'voice', phase: 'pickup', caller: 'user', lines: [], recentStory, names }));
add('电话·通话中', buildCallPrompt(a, chat, { with: lin.id, kind: 'voice', phase: 'talk', caller: 'user', lines: [], recentStory, names }));
add('信笺·收信', buildMailPrompt(a, chat, { ...base, persona: '高二学生', mode: 'inbox' }));
add('翻 TA 的手机', buildTheirPhonePrompt(a, chat, lin.id, { userName: names.user, charName: names.char, lore: base.lore, recentStory, mode: 'secret' }));
const d = datingOf(a);
d.me = { nick: '雨天', age: 24, gender: 'female', want: 'all', bio: '喜欢下雨天', tags: ['看书', '猫'], looking: '认真谈' };
d.profiles.push({ id: 'dp1', nick: '阿砚', gender: 'male', age: 25, dist: 3, bio: '夜猫子', tags: ['摄影'], prompts: [], look: '逆光的侧脸', interest: 0.5, voice: '打字慢，句号结尾', at: 1 });
d.matches.push({ id: 'dp1', msgs: [{ who: 'them', text: '你好。', at: 1 }], read: 1, at: 1 });
add('心动·生成资料', buildProfilesPrompt(a, chat, names, lore, null, recentStory.map(x => x.text).join('\n')));
add('心动·聊天', buildDatingChatPrompt(a, chat, 'dp1', names));
const g = newGame(a, 'truth', lin.id, {});
add('小游戏·真心话', buildGamePrompt(a, chat, g, '出一道真心话问题', '{"q":"问题"}', names));
add('记忆摘要', memoPrompt(a, chat, lin.id));

// dist 体积
const distDir = new URL('../dist/', import.meta.url);
const dist = existsSync(distDir) ? readdirSync(distDir).map(f => ({ f, kb: statSync(new URL(f, distDir)).size / 1024 })) : [];
const version = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')).version as string;

const table = [
  '| 调用 | 规则（system）字数 | 内容（user）字数 | 合计 |',
  '|---|---:|---:|---:|',
  ...rows.map(r => `| ${r.name} | ${r.system} | ${r.user} | ${r.system + r.user} |`),
].join('\n');
const distTable = ['| 文件 | 大小 |', '|---|---:|', ...dist.map(d => `| ${d.f} | ${d.kb.toFixed(1)} KB |`)].join('\n');
const report = `## 版本 ${version}（${new Date().toISOString().slice(0, 10)}）\n\n${table}\n\n${distTable}\n`;
console.log(report);

if (process.argv.includes('--write')) {
  const file = new URL('../auto/指标.md', import.meta.url);
  const head = `# 指标（任务 0.3 的基准，用来对比提示词和体积有没有变好）\n\n` +
    `- 生成：\`node --import tsx scripts/metrics.ts --write\`（先 \`npm run build\`，dist 才是最新的）。\n` +
    `- 提示词用固定的小存档（3 个人、2 条私聊、1 条朋友圈）和固定的短正文、短设定量出来，主要看“规则本身多长”。真实使用时正文、世界书、记忆会再加上去。\n` +
    `- 字数按字符算（一个汉字算 1）。\n` +
    `- 新的一次写在最上面，旧的留着对比。\n\n`;
  const old = existsSync(file) ? readFileSync(file, 'utf8').replace(/^[\s\S]*?(?=## 版本 )/, '') : '';
  const kept = old.startsWith('## 版本 ' + version + '（') ? old.replace(/^## 版本 [\s\S]*?(?=## 版本 |$)/, '') : old;
  writeFileSync(file, head + report + (kept ? '\n' + kept : ''));
}
