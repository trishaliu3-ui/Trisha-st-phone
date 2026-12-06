/**
 * 正文清洗和“不用模型就能读出来”的信息。
 * 很多预设会让模型在正文前后输出思考过程（<thinking>、<foundation>……）、状态栏、选项、摘要、伏笔，
 * 这些不是剧情：思考里有作者的计划和秘密，伏笔和内心独白会剧透，发给小手机的模型既浪费额度又会让人物“知道太多”。
 * 这里把它们去掉，只留下正文；同时顺手读出状态栏里的时间、地点，和正文里固定格式的线上聊天。
 */

/** 一定不是剧情的块：思考过程、选项、伏笔、秘密、小剧场、变量更新 */
const DROP_TAGS = ['think', 'thinking', 'foundation', 'ecot', 'cot', 'analysis', 'reasoning', 'branches', 'options', 'seeds', 'secrets', 'secret', 'snow', 'ccd', 'littletheatre', 'bbs', 'prologue', 'ws_prologue', 'updatevariable', 'update_variable', 'tableedit', 'psycho', 'details', 'meow_fm', 'statusblock', 'status_bar'];
/** 名字里带这些词的标签也当成状态栏 / 面板 */
const DROP_NAME = /status|statusbar|hud|calendar|galstatus|activeworld|todo|panel|状态/i;

export interface StoryMeta {
  /** 状态栏 / 摘要里写的时间原文 */
  time?: string;
  place?: string;
  /** 预设输出的剧情摘要（例如 meow_FM 的 plot），已去掉伏笔 */
  summary?: string;
}

function tagBlocks(text: string): { name: string; inner: string; whole: string }[] {
  const out: { name: string; inner: string; whole: string }[] = [];
  const re = /<([A-Za-z_][\w-]*)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push({ name: m[1]!.toLowerCase(), inner: m[2]!, whole: m[0] });
  return out;
}

/** 从状态栏、日历栏、摘要里找时间和地点 */
export function storyMeta(raw: string): StoryMeta {
  const meta: StoryMeta = {};
  const pick = (re: RegExp) => re.exec(raw)?.[1]?.trim();
  meta.time =
    pick(/\[\s*(?:Time|时间|Date|日期)\s*\|\s*([^\]\n]+?)\s*\]/i) ??
    pick(/\[\s*Current\s*\|\s*([^\]\n]+?)\s*\]/i) ??
    pick(/^\s*(?:time|时间)\s*[:：=]\s*(.+)$/im) ??
    undefined;
  if (meta.time) meta.time = meta.time.replace(/☆/g, ' ').replace(/\s*\|\s*/g, ' ');
  meta.place = pick(/\[\s*(?:Location|地点|位置|场景)\s*\|\s*([^\]\n]+?)\s*\]/i) ?? pick(/^\s*(?:scene|location|地点|场景)\s*[:：=]\s*(.+)$/im) ?? undefined;
  const fm = /<meow_FM>([\s\S]*?)<\/meow_FM>/i.exec(raw)?.[1];
  const plot = fm && /plot\s*[:：]\s*([\s\S]*?)(?=\n\s*(?:echo|seeds|serial|time|scene)\s*[:：]|$)/i.exec(fm)?.[1]?.trim();
  if (plot) meta.summary = plot.slice(0, 600);
  for (const k of Object.keys(meta) as (keyof StoryMeta)[]) if (!meta[k]) delete meta[k];
  return meta;
}

/** 只留下剧情正文 */
export function cleanStory(raw: string): string {
  let t = String(raw ?? '');
  // 思考过程没闭合（被截断）时，从开头到闭合标签都去掉
  t = t.replace(/<(think|thinking|foundation|ecot)>[\s\S]*?<\/\1>/gi, '');
  if (!/<(think|thinking|foundation|ecot)\b/i.test(t)) t = t.replace(/^[\s\S]*?<\/(think|thinking|foundation|ecot)>/i, '');
  // 有 <content> 就只要它
  const content = [...t.matchAll(/<content>([\s\S]*?)(?:<\/content>|$)/gi)].map(m => m[1]!).join('\n');
  if (content.trim()) t = content;
  t = t.replace(/<!--[\s\S]*?-->/g, '');
  for (const b of tagBlocks(t)) if (DROP_TAGS.includes(b.name) || DROP_NAME.test(b.name)) t = t.replace(b.whole, '');
  // 没闭合的思考块、代码块里的网页（美化前端）
  t = t.replace(/<(think|thinking|foundation)>[\s\S]*$/i, '');
  t = t.replace(/```(?:html)?[\s\S]*?```/gi, s => (/<\/?(div|style|html|body|script)/i.test(s) ? '' : s));
  t = t.replace(/<\/?(?:content|span|p|br|b|i|em|strong|font|center)[^>]*>/gi, '');
  return t.replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- 正文里固定格式的线上聊天 ----------

export interface ChatLine {
  type: string;
  from: string;
  to: string;
  content: string;
  extra: string;
  time: string;
}

/**
 * 读 [类型|发送方|接收方|内容|附加|时间] 这种一行一条的线上聊天（不少角色卡用它画聊天气泡）。
 * 只认识常见的类型；其他方括号内容不算。
 */
export function chatLines(raw: string): ChatLine[] {
  const out: ChatLine[] = [];
  const TYPES = /^(text|voice|image|sticker|transfer|redpacket|call|location|file|system|typing|文字|语音|图片|表情|转账|红包|通话|位置)$/i;
  for (const line of String(raw ?? '').split('\n')) {
    const m = /^\s*\[([^\[\]\n]+)\]\s*$/.exec(line);
    if (!m) continue;
    const f = m[1]!.split('|').map(x => x.trim());
    if (f.length < 3 || !TYPES.test(f[0]!)) continue;
    const time = f.length >= 5 && /^\d{1,2}:\d{2}$/.test(f.at(-1)!) ? f.pop()! : '';
    out.push({ type: f[0]!.toLowerCase(), from: f[1] ?? '', to: f[2] ?? '', content: f[3] ?? '', extra: f.slice(4).join('|'), time });
  }
  return out;
}
