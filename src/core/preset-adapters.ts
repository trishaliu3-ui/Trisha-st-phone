/**
 * 5.0b 预设特征适配层（纯逻辑）：认出正文里有哪些预设留下的写法，各自怎么处理。
 *
 * 真正的清洗还在 storytext.ts（cleanStory / storyMeta / stripThinking / chatLines），那里已经有很多测试护着；
 * 这里把“认得哪些写法、怎么处理”登记成一个个小适配器，给兼容检查（5.0c）和问题报告用。
 * 以后遇到新预设：在 storytext 加处理，在这里加一个适配器说明它。
 */

export interface PresetAdapter {
  id: string;
  label: string;
  /** 小手机怎么处理它（给人看） */
  handling: string;
  detect(text: string): boolean;
}

const hasTag = (names: string[]) => {
  const re = new RegExp(`<(?:${names.join('|')})(?:\\s[^>]*)?>`, 'i');
  return (t: string) => re.test(t);
};

export const PRESET_ADAPTERS: PresetAdapter[] = [
  {
    id: 'thinking',
    label: '思维链 / 思考标签',
    handling: '整块去掉（没闭合的也去掉），不发给小手机的模型',
    detect: t => hasTag(['think', 'thinking', 'foundation', 'ecot', 'cot', 'analysis', 'reasoning'])(t) || /^[\s\S]{0,4000}?<\/(?:think|thinking)>/i.test(t),
  },
  {
    id: 'content-wrapper',
    label: '正文包在 <content> 里',
    handling: '只读 <content> 里面的',
    detect: hasTag(['content']),
  },
  {
    id: 'status-tags',
    label: 'HTML / 标签状态栏、面板',
    handling: '去掉；里面的时间、地点、关系阶段先读出来',
    detect: t =>
      hasTag(['statusblock', 'status_bar', 'status', 'statusbar', 'hud', 'calendar', 'galstatus', 'panel', 'activeworld'])(t) ||
      /<[\w-]*状态[\w-]*>/.test(t) ||
      /<[A-Za-z][\w-]*\s[^>]*\b(?:class|id)\s*=\s*["'][^"']*(?:status|hud|panel|状态)[^"']*["']/i.test(t.replace(/```[\s\S]*?```/g, '')),
  },
  {
    id: 'inline-html',
    label: '直接写在正文里的网页（样式、脚本、排版标签）',
    handling: '样式和脚本整块去掉，排版标签去掉、文字留下',
    detect: t => /<(?:style|script)\b[^>]*>/i.test(t.replace(/```[\s\S]*?```/g, '')) || /<(?:div|table|section)\b[^>]*>/i.test(t.replace(/```[\s\S]*?```/g, '')),
  },
  {
    id: 'bracket-status',
    label: '方括号状态栏（[时间|…]、[地点|…]、[好感|…]）',
    handling: '读出时间、地点、关系阶段',
    detect: t => /\[\s*(?:Time|时间|Date|日期|Location|地点|位置|场景|Phase|Stage|关系|好感度?)\s*\|/i.test(t),
  },
  {
    id: 'frontend-html',
    label: '代码块里的美化网页',
    handling: '去掉',
    detect: t => /```(?:html)?[\s\S]*?<\/?(?:div|style|html|body|script)[\s\S]*?```/i.test(t),
  },
  {
    id: 'variable-update',
    label: '变量更新块（MVU 等）',
    handling: '去掉；变量本身从楼层变量读',
    detect: hasTag(['updatevariable', 'update_variable', 'tableedit']),
  },
  {
    id: 'spoiler-blocks',
    label: '选项、伏笔、秘密、小剧场',
    handling: '去掉，免得人物知道太多',
    detect: hasTag(['branches', 'options', 'seeds', 'secrets', 'secret', 'littletheatre', 'bbs', 'details', 'psycho']),
  },
  {
    id: 'plot-summary',
    label: '预设自带的剧情摘要（meow_FM）',
    handling: '读出 plot 当摘要，伏笔去掉',
    detect: hasTag(['meow_fm']),
  },
  {
    id: 'html-comment',
    label: 'HTML 注释',
    handling: '去掉',
    detect: t => /<!--[\s\S]*?-->/.test(t),
  },
];

/** 这些楼层里出现了哪些预设写法，各几层 */
export function detectPreset(texts: string[]): { id: string; label: string; handling: string; count: number }[] {
  return PRESET_ADAPTERS.map(a => ({ id: a.id, label: a.label, handling: a.handling, count: texts.filter(t => a.detect(t)).length })).filter(x => x.count > 0);
}
