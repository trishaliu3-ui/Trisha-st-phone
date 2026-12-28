/**
 * 5.1 兼容清单（docs/兼容清单.md）里每一项的单元测试。
 * 人名都是自己编的（林澈、小雨）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatLines, cleanStory, dropMarkedElements, storyMeta, stripThinking } from '../src/core/storytext.ts';
import { detectPreset } from '../src/core/preset-adapters.ts';
import { unknownTags } from '../src/core/compat.ts';
import { mvuByPath, mvuClockOf, mvuFindKey, mvuPlain } from '../src/core/mvu-read.ts';
import { findBubbleRenderer } from '../src/core/bubble-detect.ts';

// ---------- 1. 带思维链或思考标签的预设 ----------

test('思维链：各种思考标签、大小写、多段、被截断、只有结尾标签，都只留下正文', () => {
  assert.equal(cleanStory('<THINKING>计划：让林澈说出秘密</THINKING>\n林澈推开门。'), '林澈推开门。');
  assert.equal(cleanStory('<think>一</think>第一段\n<think>二</think>第二段'), '第一段\n第二段');
  assert.equal(cleanStory('<analysis>分析</analysis>\n<reasoning>推理</reasoning>\n正文'), '正文');
  // 输出断在思考中间：正文后面跟着没闭合的思考
  assert.equal(cleanStory('林澈推开门。\n<thinking>下一步应该'), '林澈推开门。');
  // 预设把开头标签放在提示词里，回复只有结尾标签
  assert.equal(cleanStory('先想想他会怎么说……\n</think>\n林澈推开门。'), '林澈推开门。');
  // 思考里写着正文格式的聊天行，不能记进手机
  const raw = '<thinking>[text|林澈|小雨|草稿：要不要道歉]</thinking>\n[text|林澈|小雨|到楼下了|21:00]';
  assert.deepEqual(
    chatLines(stripThinking(raw)).map(l => l.content),
    ['到楼下了'],
  );
  assert.deepEqual(detectPreset(['<think>x</think>正文']).map(d => d.id), ['thinking']);
});

// ---------- 2. HTML 状态栏 ----------

const HTML_STATUS = `<div class="story">林澈把伞递给小雨。</div>
<div class="status-bar">
  <div class="row">时间：21:30</div>
  <div class="row"><span>好感：60</span></div>
</div>
<style>.status-bar{color:red}</style>`;

test('HTML 状态栏：class 像状态栏的元素整块去掉（嵌套也行），样式去掉，正文外面包的 div 只去标签', () => {
  const s = cleanStory(HTML_STATUS);
  assert.equal(s, '林澈把伞递给小雨。');
  // id 也算；表格面板
  assert.equal(cleanStory('正文。\n<table id="hud"><tr><td>HP 100</td></tr></table>'), '正文。');
  // 没闭合（输出断了）就去到结尾
  assert.equal(dropMarkedElements('正文。<div class="panel"><div>心情'), '正文。');
  // 普通的 class 不动
  assert.equal(dropMarkedElements('<p class="talk">你好</p>'), '<p class="talk">你好</p>');
  // 脚本整块去掉
  assert.equal(cleanStory('<script>alert(1)</script>他笑了。'), '他笑了。');
  // 代码块里的美化网页照旧去掉
  assert.equal(cleanStory('他笑了。\n```html\n<div class="card">卡片</div>\n```'), '他笑了。');
  const ids = detectPreset([HTML_STATUS]).map(d => d.id);
  assert.ok(ids.includes('status-tags') && ids.includes('inline-html'));
  // 这些都是排版标签，兼容检查不把它们当“没认出”
  assert.deepEqual(unknownTags([HTML_STATUS]), []);
});

test('方括号状态栏：时间、地点、关系阶段读出来，正文里的状态块去掉', () => {
  const raw = '林澈到了。\n<status>\n[时间|2026-03-09 21:30]\n[地点|学校门口]\n[关系|朋友]\n</status>';
  const m = storyMeta(raw);
  assert.equal(m.time, '2026-03-09 21:30');
  assert.equal(m.place, '学校门口');
  assert.equal(m.stage, '朋友');
  assert.equal(cleanStory(raw), '林澈到了。');
});

// ---------- 3. 改正文格式的正则 ----------

test('正则改过的正文：聊天行外面包了 HTML 也认得；改成自定义格式时用自己的格式', () => {
  const wrapped = '<p>[text|林澈|小雨|在吗|21:00]</p>\n<div class="msg">[语音|小雨|林澈|马上到|21:01]</div>';
  const lines = chatLines(wrapped);
  assert.deepEqual(lines.map(l => [l.type, l.from, l.content]), [['text', '林澈', '在吗'], ['voice', '小雨', '马上到']]);
  // 正则把格式改成了“林澈→小雨：……”，并包在 <msgs> 里
  const custom = '正文。\n<msgs>\n林澈→小雨：下雨了\n</msgs>\n林澈→小雨：这句在外面';
  const own = chatLines(custom, [{ tpl: '{发送方}→{接收方}：{内容}', block: 'msgs' }]);
  assert.deepEqual(own.map(l => l.content), ['下雨了']);
  // 正则把聊天行改成了只有文字的气泡（字段都没了）：认不出来是正常的，不会乱记
  assert.deepEqual(chatLines('<div class="bubble">在吗</div>'), []);
});

// ---------- 4. 酒馆助手和 MVU ----------

const MVU = {
  世界: { 当前时间: ['21:30', '24 小时制'], 当前日期: ['2026-03-09', ''], 当前地点: ['学校门口', ''], 天气: '小雨' },
  角色: [{ 林澈: { 好感: [60, ''], 时间: '不该读到这里' } }],
  城市: ['青川', ''],
};

test('MVU：[值, 说明] 取值，按路径读，没填路径按常见键名找（越浅越先）', () => {
  assert.equal(mvuPlain(['21:30', '说明']), '21:30');
  assert.equal(mvuPlain({ a: 1 }), null);
  assert.equal(mvuByPath(MVU, '世界.当前地点'), '学校门口');
  assert.equal(mvuByPath(MVU, '角色.林澈.好感'), '60', '路径中间是数组时进第一项');
  assert.equal(mvuByPath(MVU, '世界.没有这个'), null);
  assert.equal(mvuFindKey(MVU, /^(当前时间|时间)$/), '21:30');
  assert.deepEqual(mvuClockOf(MVU, {}), { text: '2026-03-09 21:30', place: '学校门口', city: '青川', weather: '小雨' });
  // 填了时间路径就不再自己拼日期
  assert.equal(mvuClockOf(MVU, { time: '世界.当前时间' })?.text, '21:30');
  assert.equal(mvuClockOf({ 好感: 1 }, {}), null, '没有时间就当没读到');
  assert.equal(mvuClockOf(null, {}), null);
  // 变量树里有环也不会卡住
  const loop: Record<string, unknown> = { 时间: '08:00' };
  loop.self = loop;
  assert.equal(mvuClockOf(loop, {})?.text, '08:00');
});

test('MVU 变量更新块：正文里去掉，兼容检查认得', () => {
  const raw = '林澈到了。\n<UpdateVariable>\n_.set("世界.当前时间", "21:30");\n</UpdateVariable>';
  assert.equal(cleanStory(raw), '林澈到了。');
  assert.ok(detectPreset([raw]).some(d => d.id === 'variable-update'));
  assert.deepEqual(unknownTags([raw]), []);
});

// ---------- 6. 用户的气泡脚本 ----------

test('别的气泡脚本：世界书条目、正则、酒馆助手脚本都认得；关掉的不算；设置里有环也不卡', () => {
  assert.equal(findBubbleRenderer(['线上聊天格式'], {}), '世界书「线上聊天格式」');
  assert.equal(findBubbleRenderer([], { regex: [{ scriptName: '聊天气泡美化', disabled: true }] }), null);
  assert.equal(findBubbleRenderer([], { regex: [{ scriptName: '去空行' }, { scriptName: '线上消息气泡' }] }), '正则「线上消息气泡」');
  const th: Record<string, unknown> = { scripts: { list: [{ name: '小气泡', enabled: true, content: '...' }] } };
  th.back = th;
  assert.equal(findBubbleRenderer([], { 'tavern_helper': th }), '脚本「小气泡」');
  assert.equal(findBubbleRenderer([], { 'tavern_helper': { scripts: [{ name: '小气泡', enabled: false, content: '' }] } }), null);
  // 键名和脚本无关的设置不翻
  assert.equal(findBubbleRenderer([], { other: { name: '聊天气泡', content: '' } }), null);
  assert.equal(findBubbleRenderer([], null), null);
});

// ---------- 7. 其他小手机插件 ----------

test('其他小手机插件：它们自己的标签不去掉、在兼容检查里算“没认出”，提醒用户导出问题报告', () => {
  const raw = '林澈看了眼手机。\n<phone_ui>\n林澈：在吗\n</phone_ui>';
  // 不知道里面是不是剧情，宁可留着
  assert.match(cleanStory(raw), /林澈：在吗/);
  assert.deepEqual(unknownTags([raw]), [{ name: 'phone_ui', count: 1 }]);
});
