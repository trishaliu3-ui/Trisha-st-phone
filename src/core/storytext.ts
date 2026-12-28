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

/** 清洗时会整块去掉的标签（兼容检查用来找“谁都没认出来的标签”） */
export function isDroppedTag(name: string): boolean {
  const n = name.toLowerCase();
  return DROP_TAGS.includes(n) || DROP_NAME.test(n);
}

export interface StoryMeta {
  /** 状态栏 / 摘要里写的时间原文 */
  time?: string;
  place?: string;
  /** 预设输出的剧情摘要（例如 meow_FM 的 plot），已去掉伏笔 */
  summary?: string;
  /** 状态栏里的关系阶段 / 好感（[Phase|2|Malfunction]、[好感|60]、[关系|朋友]） */
  stage?: string;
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
  const stage = pick(/\[\s*(?:Phase|Stage|关系阶段|关系|好感度?|Affection|Relationship)\s*\|\s*([^\]\n]+?)\s*\]/i);
  if (stage) meta.stage = stage.replace(/\s*\|\s*/g, ' ').slice(0, 60);
  const fm = /<meow_FM>([\s\S]*?)<\/meow_FM>/i.exec(raw)?.[1];
  const plot = fm && /plot\s*[:：]\s*([\s\S]*?)(?=\n\s*(?:echo|seeds|serial|time|scene)\s*[:：]|$)/i.exec(fm)?.[1]?.trim();
  if (plot) meta.summary = plot.slice(0, 600);
  for (const k of Object.keys(meta) as (keyof StoryMeta)[]) if (!meta[k]) delete meta[k];
  return meta;
}

/** class / id 里写着这些词的元素是状态栏、面板（直接写在正文里的 HTML 状态栏） */
const MARK_ATTR = /\b(?:class|id)\s*=\s*(["'])([^"']*)\1/i;

/** 去掉 class / id 像状态栏、面板的整个元素（同名标签嵌套也能配对；没闭合就去到结尾） */
export function dropMarkedElements(text: string): string {
  let t = text;
  const open = /<([A-Za-z][\w-]*)\b([^>]*)>/g;
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = open.exec(t)) && guard++ < 200) {
    const attr = MARK_ATTR.exec(m[2] ?? '');
    if (!attr || !DROP_NAME.test(attr[2]!)) continue;
    const name = m[1]!.toLowerCase();
    const start = m.index;
    const pair = new RegExp(`<(/?)${name}\\b[^>]*>`, 'gi');
    pair.lastIndex = start + m[0].length;
    let depth = 1;
    let end = t.length;
    let p: RegExpExecArray | null;
    while ((p = pair.exec(t))) {
      if (p[0].endsWith('/>')) continue;
      depth += p[1] ? -1 : 1;
      if (!depth) {
        end = p.index + p[0].length;
        break;
      }
    }
    t = t.slice(0, start) + t.slice(end);
    open.lastIndex = start;
  }
  return t;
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
  // 直接写在正文里的网页：样式、脚本整块去掉；class / id 像状态栏、面板的元素整块去掉
  t = t.replace(/<(style|script)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
  t = dropMarkedElements(t);
  for (const b of tagBlocks(t)) if (DROP_TAGS.includes(b.name) || DROP_NAME.test(b.name)) t = t.replace(b.whole, '');
  // 没闭合的思考块、代码块里的网页（美化前端）
  t = t.replace(/<(think|thinking|foundation)>[\s\S]*$/i, '');
  t = t.replace(/```(?:html)?[\s\S]*?```/gi, s => (/<\/?(div|style|html|body|script)/i.test(s) ? '' : s));
  t = t.replace(/<\/?(?:content|span|p|br|b|i|em|strong|font|center)\b[^>]*>/gi, '');
  // 排版用的结构标签（美化过的正文常包一层 div、表格）：去掉标签、留下文字
  t = t.replace(/<\/?(?:div|section|article|header|footer|main|table|thead|tbody|tr|td|th|ul|ol|li|small|big|u|s|del|ins|mark|sup|sub|h[1-6]|blockquote|ruby|rt|rp|hr|img)\b[^>]*>/gi, m => (/^<\/?(?:div|section|article|header|footer|main|table|tr|ul|ol|li|h[1-6]|blockquote|hr)\b/i.test(m) ? '\n' : ''));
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
  /** 正文里的原文（一整行），用来在正文里找到它、原位画成气泡 */
  raw: string;
}

/** 自定义的正文聊天格式：一行的样子（用 {发送方} 这类占位），可以只在某个标签里找 */
export interface ChatFormat {
  tpl: string;
  /** 只在 <这个标签> … </这个标签> 里找；空 = 整段正文 */
  block?: string;
}

const LINE_TYPES = /^(text|sms|短信|voice|image|photo|video|sticker|emoji|transfer|redpacket|call|videocall|location|file|gift|recall|pat|system|typing|文字|文本|消息|语音|图片|照片|视频|表情|表情包|转账|红包|通话|语音通话|视频通话|位置|定位|文件|礼物|撤回|拍一拍|系统)$/i;

const TYPE_ALIAS: Record<string, string> = {
  文字: 'text', 文本: 'text', 消息: 'text', 短信: 'sms', 语音: 'voice', 图片: 'image', 照片: 'image', photo: 'image', 视频: 'video', 表情: 'sticker', 表情包: 'sticker', emoji: 'sticker',
  转账: 'transfer', 红包: 'redpacket', 通话: 'call', 语音通话: 'call', 视频通话: 'call', videocall: 'call', 位置: 'location', 定位: 'location', 文件: 'file', 礼物: 'gift', 撤回: 'recall', 拍一拍: 'pat', 系统: 'system',
};
const normType = (t: string) => {
  const k = t.trim().toLowerCase();
  return TYPE_ALIAS[t.trim()] ?? TYPE_ALIAS[k] ?? k;
};

/** 占位名 → 字段 */
const SLOT: Record<string, keyof Omit<ChatLine, 'raw'>> = {
  类型: 'type', type: 'type', 发送方: 'from', 发送者: 'from', 发送人: 'from', 说话人: 'from', 谁: 'from', from: 'from', sender: 'from', 名字: 'from',
  接收方: 'to', 接收者: 'to', 接收人: 'to', 对象: 'to', to: 'to', receiver: 'to', 群: 'to', 群名: 'to',
  内容: 'content', 消息: 'content', 文字: 'content', content: 'content', text: 'content', msg: 'content',
  附加: 'extra', 备注: 'extra', extra: 'extra', 时间: 'time', time: 'time',
};

/** 自定义格式 → 一行的正则和字段顺序；写错了返回 null */
export function compileFormat(tpl: string): { re: RegExp; keys: (keyof Omit<ChatLine, 'raw'>)[] } | null {
  const t = tpl.trim();
  const parts = t.split(/(\{[^{}]+\})/).filter(Boolean);
  const keys: (keyof Omit<ChatLine, 'raw'>)[] = [];
  let src = '';
  parts.forEach((p, i) => {
    const m = /^\{\s*([^{}]+?)\s*\}$/.exec(p);
    const k = m ? SLOT[m[1]!.toLowerCase()] ?? SLOT[m[1]!] : undefined;
    if (m && k) {
      keys.push(k);
      src += i === parts.length - 1 ? '(.+)' : '(.+?)';
    } else src += p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  if (!keys.includes('content') || !keys.includes('from')) return null;
  return { re: new RegExp(`^\\s*${src}\\s*$`), keys };
}

function blockText(raw: string, block?: string): string {
  const b = block?.replace(/[<>/\s]/g, '');
  if (!b) return raw;
  const esc = b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...raw.matchAll(new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${esc}\\s*>`, 'gi'))].map(m => m[1]!).join('\n');
}

/** 一条一条的 [ … ]：一条消息里有换行时，括号会跨好几行（最多 8 行） */
function bracketItems(text: string): string[] {
  const lines = text.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\s*\[[^\[\]]*\]\s*$/.test(l)) {
      out.push(l);
      continue;
    }
    if (!/^\s*\[[^\[\]]*\|/.test(l) || l.includes(']')) continue;
    let acc = l;
    for (let k = 1; k <= 8 && i + k < lines.length; k++) {
      const n = lines[i + k]!;
      if (n.includes('[')) break;
      acc += `\n${n}`;
      if (/\]\s*$/.test(n)) {
        out.push(acc);
        i += k;
        break;
      }
    }
  }
  return out;
}

/**
 * 读正文里一行一条的线上聊天。
 * - 默认认识 [类型|发送方|接收方|内容|附加|时间] 这种（不少角色卡、气泡脚本用它）；只认识常见的类型，其他方括号内容不算。
 * - 你也可以在设置里写自己用的格式，例如 “{发送方}→{接收方}：{内容}”，并指定只在某个标签里找。
 */
export function chatLines(raw: string, formats: ChatFormat[] = []): ChatLine[] {
  const out: ChatLine[] = [];
  // 行外包着的 HTML 标签不算（<p>[文字|…]</p>、<div class="msg">…</div>）
  const unwrap = (src: string) =>
    src
      .split('\n')
      .map(l => (/^\s*</.test(l) || /\[[^\]]*\|/.test(l) ? l.replace(/<\/?[a-zA-Z][^>]*>/g, '') : l))
      .join('\n');
  const text = unwrap(String(raw ?? ''));
  for (const line of bracketItems(text)) {
    const m = /^\s*\[([^\[\]]+)\]\s*$/.exec(line);
    if (!m) continue;
    const f = m[1]!.split('|').map(x => x.trim());
    if (f.length < 3 || !LINE_TYPES.test(f[0]!)) continue;
    const time = f.length >= 5 && /^\d{1,2}:\d{2}$/.test(f.at(-1)!) ? f.pop()! : '';
    out.push({ type: normType(f[0]!), from: f[1] ?? '', to: f[2] ?? '', content: f[3] ?? '', extra: f.slice(4).join('|'), time, raw: line.trim() });
  }
  for (const fmt of formats) {
    const c = compileFormat(fmt.tpl);
    if (!c) continue;
    // 先按原文找标签块（标签单独一行时，去 HTML 那一步会把它去掉），再去掉行外的 HTML
    for (const line of (fmt.block ? unwrap(blockText(String(raw ?? ''), fmt.block)) : text).split('\n')) {
      const m = c.re.exec(line);
      if (!m) continue;
      if (out.some(o => o.raw === line.trim())) continue;
      const l: ChatLine = { type: 'text', from: '', to: '', content: '', extra: '', time: '', raw: line.trim() };
      c.keys.forEach((k, i) => (l[k] = (m[i + 1] ?? '').trim()));
      l.type = normType(l.type || 'text');
      if (!l.content) continue;
      out.push(l);
    }
  }
  return out;
}

/** 只去掉思考过程（聊天行可能写在 <content> 外面，不能用 cleanStory） */
export function stripThinking(raw: string): string {
  return String(raw ?? '')
    .replace(/<(think|thinking|foundation|ecot|cot|analysis|reasoning)>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}
