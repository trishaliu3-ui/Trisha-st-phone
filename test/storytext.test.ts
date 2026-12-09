import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatLines, cleanStory, storyMeta } from '../src/core/storytext.ts';
import { parseStoryTime, parts } from '../src/core/clock.ts';

const RAW = `<foundation>
# 确认任务
- Flynn 其实在第 6 阶段会消融（秘密）
</foundation>
<content>
他把手机扔在沙发上。

[text|Flynn|小雨|你在哪里？楼下风很大。|已读|23:14]

[typing|Flynn|小雨|23:16]
</content>
<flynn_status>
[Time|2026.03.09 | 09:30 PM]
[Location|小雨的公寓·客厅]
[Inner|"别走"]
</flynn_status>
<meow_FM>
serial:🪽No.001
time:2026.03.09.星期一☆21:00-21:30
scene:公寓
plot:Flynn 回到公寓，给小雨发消息。
echo:“楼下风很大”
seeds:他会在第三天开始腐烂
</meow_FM>
<branches><details><summary>剧情选项</summary>A. 回消息</details></branches>`;

test('正文清洗：去掉思考、状态栏、伏笔和选项，只留正文；读出时间和聊天格式', () => {
  const s = cleanStory(RAW);
  assert.match(s, /他把手机扔在沙发上/);
  assert.doesNotMatch(s, /秘密|消融|别走|腐烂|剧情选项|Inner/);
  const m = storyMeta(RAW);
  assert.equal(m.place, '小雨的公寓·客厅');
  assert.equal(m.summary, 'Flynn 回到公寓，给小雨发消息。');
  const t = parseStoryTime(m.time!, null)!;
  const p = parts(t);
  assert.deepEqual([p.y, p.m, p.d, p.hh, p.mm], [2026, 3, 9, 21, 30]);
  const lines = chatLines(RAW);
  assert.equal(lines.length, 2);
  assert.deepEqual({ ...lines[0], raw: undefined }, { raw: undefined, type: 'text', from: 'Flynn', to: '小雨', content: '你在哪里？楼下风很大。', extra: '已读', time: '23:14' });
  // 没有 content 标签、思考没写开头
  assert.equal(cleanStory('想了想……</thinking>\n正文第一段'), '正文第一段');
  assert.equal(cleanStory('普通的正文，没有任何标签'), '普通的正文，没有任何标签');
});

import { createArchive, type ChatView } from '../src/core/archive.ts';
import { applyProposals, DEFAULT_LIMITS, userAddContact, userCreatePerson } from '../src/core/apply.ts';
import { chatLineProposals } from '../src/core/storychat.ts';
import type { Person } from '../src/core/types.ts';

test('正文里的聊天格式：联系人和 {{user}} 之间的记进手机，人物之间的不记，不重复', () => {
  const chat: ChatView = { messages: [{ mid: 'm0', swipe: 0, isUser: false, isSystem: false, text: '' }, { mid: 'm1', swipe: 0, isUser: true, isSystem: false, text: '' }, { mid: 'm2', swipe: 0, isUser: false, isSystem: false, text: '' }] };
  const a = createArchive('i');
  const ctx = { chat, source: { kind: 'reply' as const, requestId: 'r', anchor: { mid: 'm2', swipe: 0 } }, limits: { ...DEFAULT_LIMITS, maxMessages: 30 }, now: Date.now(), userInput: '在家' };
  const f = userCreatePerson(a, { name: '芙林', summary: '富二代' }) as Person;
  f.aliases = ['Flynn', 'Red'];
  userAddContact(a, ctx, 'c', f.id);
  const raw = `[text|Flynn|小雨|你在哪里？|已读|23:14]\n[text|小雨|Flynn|在家|23:15]\n[text|Celia|Flynn|你还活着？|23:16]\n[sticker|Flynn|小雨|哭哭|23:17]\n[call|Flynn|小雨|通话时长 3:24|语音通话|23:20]\n[typing|Flynn|小雨|23:21]`;
  const props = chatLineProposals(a, chat, chatLines(raw), { user: '小雨', char: '芙林' });
  assert.deepEqual(props.map(p => p.type), ['dm.send', 'dm.send', 'dm.send', 'call.log']);
  const r = applyProposals(a, props, ctx);
  assert.deepEqual(r.map(x => x.outcome), ['committed', 'committed', 'committed', 'committed']);
  assert.equal(chatLineProposals(a, chat, chatLines(raw), { user: '小雨', char: '芙林' }).filter(p => p.type === 'dm.send').length, 0, '同一句不重复记');
});
