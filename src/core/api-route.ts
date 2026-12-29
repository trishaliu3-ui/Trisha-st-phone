/**
 * 5.0 其他 API 的纯逻辑：三种接口格式（OpenAI 兼容、Claude、Gemini）、两种走法（经过酒馆转发、浏览器直连）、
 * 自定义请求头、读回复、读模型列表、出错时说清楚是哪里的问题。
 * 不发请求、不碰页面，方便单元测试；真正的 fetch 在 src/host/api.ts。
 *
 * 酒馆后台接口（核实记录见 docs/host-notes.md 的“其他 API 经过酒馆转发”）：
 * - POST /api/backends/chat-completions/generate：
 *   OpenAI 兼容用 chat_completion_source = 'custom' + custom_url + custom_include_headers（YAML 文本，JSON 也算 YAML）；
 *   Claude 用 'claude' + reverse_proxy + proxy_password；Gemini 用 'makersuite' + reverse_proxy + proxy_password。
 *   三种都回 OpenAI 的样子 { choices: [{ message: { content } }] }，出错回 { error: true } 或 { error: { message } }。
 * - POST /api/backends/chat-completions/status：拿模型列表（custom、makersuite 支持；claude 不支持）。
 */
import { isContextOverflow } from './prompt-fit.ts';

export type ApiFormat = 'openai' | 'claude' | 'gemini';
export type ApiVia = 'tavern' | 'direct';

export interface RouteProfile {
  url: string;
  key: string;
  model: string;
  /** 接口格式，没写就是 OpenAI 兼容（老配置） */
  format?: ApiFormat;
  /** 怎么连，没写就是浏览器直连（老配置原来就是这样连的） */
  via?: ApiVia;
  /** 自定义请求头，一行一个“名字: 值” */
  headers?: string;
}

export interface ChatReq {
  system: string;
  user: string;
}

export const FORMAT_LABEL: Record<ApiFormat, string> = {
  openai: 'OpenAI 兼容',
  claude: 'Claude',
  gemini: 'Gemini',
};

export const VIA_LABEL: Record<ApiVia, string> = {
  tavern: '经过酒馆转发',
  direct: '浏览器直连',
};

/** 每种格式地址的样子，给设置页做提示 */
export const URL_HINT: Record<ApiFormat, string> = {
  openai: 'https://example.com/v1',
  claude: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com',
};

export const TAVERN_GENERATE = '/api/backends/chat-completions/generate';
export const TAVERN_STATUS = '/api/backends/chat-completions/status';

const TEMPERATURE = 0.9;
/** Claude 必须给回复长度上限；Gemini 经过酒馆时也会带上 */
const MAX_TOKENS = 4096;

export function formatOf(p: { format?: ApiFormat }): ApiFormat {
  return p.format === 'claude' || p.format === 'gemini' ? p.format : 'openai';
}

export function viaOf(p: { via?: ApiVia }): ApiVia {
  return p.via === 'tavern' ? 'tavern' : 'direct';
}

/** 从官方地址猜格式；认不出返回 null（大部分反代都是 OpenAI 兼容） */
export function guessFormat(url: string): ApiFormat | null {
  const u = url.trim().toLowerCase();
  if (!u) return null;
  if (/anthropic\.com/.test(u) || /\/messages\/?$/.test(u)) return 'claude';
  if (/generativelanguage\.googleapis\.com/.test(u) || /:generatecontent\/?$/.test(u) || /\/v1beta(\/|$)/.test(u)) return 'gemini';
  return null;
}

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** 自定义请求头：一行一个“名字: 值”，空行和 # 开头的行跳过；写错的行放进 bad */
export function parseHeaders(text: string | undefined): { headers: Record<string, string>; bad: string[] } {
  const headers: Record<string, string> = {};
  const bad: string[] = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf(':');
    const name = i > 0 ? line.slice(0, i).trim() : '';
    if (!name || !HEADER_NAME.test(name)) {
      bad.push(line);
      continue;
    }
    headers[name] = line.slice(i + 1).trim();
  }
  return { headers, bad };
}

function hasHeader(h: Record<string, string>, name: string): boolean {
  return Object.keys(h).some(k => k.toLowerCase() === name.toLowerCase());
}

/** 按格式整理地址：用户贴整条接口地址、多个斜杠、带不带版本号都行 */
export function apiRoot(format: ApiFormat, url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  if (format === 'gemini') {
    u = u.replace(/\/models(\/.*)?$/, '').replace(/\/v\d+[a-z0-9]*$/i, '');
    return u.replace(/\/+$/, '');
  }
  // 换了格式但地址没改时也能用：几种接口的结尾都去掉
  u = u.replace(/\/(chat\/completions|completions|messages|models)$/, '').replace(/\/+$/, '');
  return /\/v\d+[a-z]*$/.test(u) ? u : `${u}/v1`;
}

function geminiModel(model: string): string {
  return model.trim().replace(/^models\//, '');
}

function chatMessages(req: ChatReq): { role: string; content: string }[] {
  return [
    { role: 'system', content: req.system },
    { role: 'user', content: req.user },
  ];
}

export interface DirectCall {
  url: string;
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string };
}

/** 浏览器直连：每种格式自己的地址、请求头、请求体；自定义请求头放最后，能覆盖前面的 */
export function directRequest(p: RouteProfile, req: ChatReq): DirectCall {
  const format = formatOf(p);
  const root = apiRoot(format, p.url);
  const extra = parseHeaders(p.headers).headers;
  const key = p.key.trim();
  if (format === 'claude') {
    return {
      url: `${root}/messages`,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          // Claude 官方接口要这一行才允许网页直接调用
          'anthropic-dangerous-direct-browser-access': 'true',
          ...(key ? { 'x-api-key': key } : {}),
          ...extra,
        },
        body: JSON.stringify({ model: p.model.trim(), max_tokens: MAX_TOKENS, temperature: TEMPERATURE, system: req.system, messages: [{ role: 'user', content: req.user }] }),
      },
    };
  }
  if (format === 'gemini') {
    return {
      url: `${root}/v1beta/models/${encodeURIComponent(geminiModel(p.model))}:generateContent`,
      init: {
        method: 'POST',
        // 密钥放请求头，不放进地址，免得出现在浏览器记录里
        headers: { 'Content-Type': 'application/json', ...(key ? { 'x-goog-api-key': key } : {}), ...extra },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.system }] },
          contents: [{ role: 'user', parts: [{ text: req.user }] }],
          generationConfig: { temperature: TEMPERATURE },
        }),
      },
    };
  }
  return {
    url: `${root}/chat/completions`,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}), ...extra },
      body: JSON.stringify({ model: p.model.trim(), messages: chatMessages(req), temperature: TEMPERATURE }),
    },
  };
}

/** 浏览器直连拿模型列表 */
export function directModelsRequest(p: RouteProfile): DirectCall {
  const format = formatOf(p);
  const root = apiRoot(format, p.url);
  const extra = parseHeaders(p.headers).headers;
  const key = p.key.trim();
  if (format === 'claude') {
    return {
      url: `${root}/models`,
      init: { method: 'GET', headers: { 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', ...(key ? { 'x-api-key': key } : {}), ...extra } },
    };
  }
  if (format === 'gemini') {
    return { url: `${root}/v1beta/models`, init: { method: 'GET', headers: { ...(key ? { 'x-goog-api-key': key } : {}), ...extra } } };
  }
  return { url: `${root}/models`, init: { method: 'GET', headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...extra } } };
}

/**
 * 经过酒馆转发时发给酒馆后台的请求体。
 * OpenAI 兼容走酒馆的“自定义”来源：酒馆默认会带上它自己保存的“自定义”密钥，
 * 所以这里总是自己写 Authorization（没填密钥就写空），免得把你主连接的密钥发到这个地址去。
 */
export function tavernGenerateBody(p: RouteProfile, req: ChatReq): Record<string, unknown> {
  const format = formatOf(p);
  const root = apiRoot(format, p.url);
  const extra = parseHeaders(p.headers).headers;
  const key = p.key.trim();
  const common = { model: format === 'gemini' ? geminiModel(p.model) : p.model.trim(), messages: chatMessages(req), temperature: TEMPERATURE, stream: false };
  if (format === 'openai') {
    const headers = hasHeader(extra, 'authorization') ? extra : { Authorization: key ? `Bearer ${key}` : '', ...extra };
    return { ...common, chat_completion_source: 'custom', custom_url: root, custom_include_headers: JSON.stringify(headers) };
  }
  // Claude、Gemini：酒馆用 reverse_proxy 当地址、proxy_password 当密钥；自定义请求头只有较新的酒馆认（additional_parameters）
  return {
    ...common,
    chat_completion_source: format === 'claude' ? 'claude' : 'makersuite',
    reverse_proxy: root,
    proxy_password: key,
    max_tokens: MAX_TOKENS,
    use_sysprompt: true,
    ...(Object.keys(extra).length ? { additional_parameters: { include_headers: JSON.stringify(extra) } } : {}),
  };
}

/** 经过酒馆拿模型列表的请求体；酒馆不支持的（Claude）返回 null，改用直连或手动填 */
export function tavernStatusBody(p: RouteProfile): Record<string, unknown> | null {
  const format = formatOf(p);
  const root = apiRoot(format, p.url);
  const extra = parseHeaders(p.headers).headers;
  const key = p.key.trim();
  if (format === 'openai') {
    const headers = hasHeader(extra, 'authorization') ? extra : { Authorization: key ? `Bearer ${key}` : '', ...extra };
    return { chat_completion_source: 'custom', custom_url: root, custom_include_headers: JSON.stringify(headers) };
  }
  if (format === 'gemini') return { chat_completion_source: 'makersuite', reverse_proxy: root, proxy_password: key };
  return null;
}

type Json = Record<string, unknown> | unknown[] | null | undefined;

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** 从回复里取文字。三种格式、酒馆包过的样子都认；看不懂或是报错时给 error（原文，之后交给 explainFailure） */
export function readReply(json: Json): { text: string } | { error: string } {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { error: '' };
  const j = json as Record<string, unknown>;
  const choices = j.choices as { message?: { content?: unknown }; text?: unknown }[] | undefined;
  if (Array.isArray(choices) && choices.length) {
    const c = choices[0]!;
    const content = c.message?.content;
    if (typeof content === 'string') return { text: content };
    if (Array.isArray(content)) return { text: content.map(x => str((x as { text?: unknown }).text)).join('') };
    if (typeof c.text === 'string') return { text: c.text };
  }
  if (Array.isArray(j.content)) {
    const text = (j.content as { type?: string; text?: unknown }[]).filter(x => !x.type || x.type === 'text').map(x => str(x.text)).join('');
    if (text || j.type === 'message') return { text };
  }
  const cand = (j.candidates as { content?: { parts?: { text?: unknown; thought?: boolean }[] } }[] | undefined)?.[0];
  if (cand?.content?.parts) return { text: cand.content.parts.filter(x => !x.thought).map(x => str(x.text)).join('') };
  const err = j.error;
  if (err && typeof err === 'object') {
    const e = err as { message?: unknown; code?: unknown; type?: unknown };
    return { error: [str(e.message), str(e.code), str(e.type)].filter(Boolean).join(' ') || 'error' };
  }
  if (err === true) return { error: str(j.message) || 'error' };
  if (typeof err === 'string') return { error: err };
  const block = (j.promptFeedback as { blockReason?: unknown } | undefined)?.blockReason;
  if (block) return { error: `blocked ${str(block)}` };
  return { error: '' };
}

/** 从模型列表回复里取名字：OpenAI 的 data[].id、Gemini 的 models[].name（去掉 models/）、直接是数组的也认 */
export function readModels(json: Json): string[] {
  const j = json as Record<string, unknown> | unknown[] | null | undefined;
  const list: unknown[] = Array.isArray(j) ? j : Array.isArray((j as Record<string, unknown>)?.data) ? ((j as Record<string, unknown>).data as unknown[]) : Array.isArray((j as Record<string, unknown>)?.models) ? ((j as Record<string, unknown>).models as unknown[]) : [];
  const names = list
    .map(m => (typeof m === 'string' ? m : str((m as { id?: unknown })?.id) || str((m as { name?: unknown })?.name)))
    .map(s => s.replace(/^models\//, '').trim())
    .filter(Boolean);
  return [...new Set(names)].sort();
}

export type FailKind = 'setup' | 'cors' | 'tavern' | 'url' | 'key' | 'model' | 'quota' | 'context' | 'server' | 'format' | 'blocked' | 'unknown';

export interface Failure {
  /** network：请求根本没发出去或没回来；http：回了错误码；reply：回了但看不懂或里面是报错 */
  stage: 'network' | 'http' | 'reply';
  via: ApiVia;
  format: ApiFormat;
  status?: number;
  /** 报错原文（网络错误的 message、回复的文字） */
  text?: string;
}

const KIND_TIP: Record<FailKind, string> = {
  setup: '',
  cors: '可以把“怎么连”改成“经过酒馆转发”再试',
  tavern: '看看酒馆是不是开着、网络通不通',
  url: '检查地址（要能在电脑上打开的那种，带 https://）',
  key: '检查密钥有没有复制全、有没有过期',
  model: '换个模型名，或点“获取模型”从列表里选',
  quota: '等一会儿再试，或换一个密钥',
  context: '换一个上下文更长的模型，或者在设置里少带些资料（比如“手机少带正文原文”）',
  server: '一般过一会儿就好',
  format: '检查“接口格式”是不是选对了',
  blocked: '这次的内容被对方拦下了，换个模型或改改人设和尺度设置',
  unknown: '',
};

function has(text: string, re: RegExp): boolean {
  return re.test(text);
}

/** 把出错分成几类，用中文说清楚是地址、密钥、模型名、浏览器直连被拦、还是酒馆后台的问题 */
export function explainFailure(f: Failure): { kind: FailKind; message: string } {
  const raw = String(f.text ?? '').trim();
  const t = raw.toLowerCase();
  const tail = raw && raw !== 'error' ? `（${raw.slice(0, 120)}）` : '';
  const say = (kind: FailKind, head: string, withTail = true): { kind: FailKind; message: string } => ({ kind, message: `${head}${withTail ? tail : ''}${KIND_TIP[kind] ? `。${KIND_TIP[kind]}` : ''}` });

  if (f.stage === 'network') {
    if (f.via === 'direct') return say('cors', '连不上：浏览器直连被拦了（多半是这家服务不允许网页直接调用，也就是跨域限制），也可能是地址写错了');
    return say('tavern', '连不上酒馆后台');
  }
  // 先按报错文字认，再按状态码认
  if (has(t, /custom_auth|reserved for the core key picker/)) return say('tavern', '酒馆新版的连接管理不接受这样转发', true);
  if (has(t, /csrf|invalid csrf/)) return say('tavern', '酒馆后台拒绝了请求（页面可能过期了，刷新酒馆再试）');
  if (has(t, /econnrefused|enotfound|eai_again|getaddrinfo|invalid url|fetch failed|certificate|self[- ]signed|etimedout|socket hang up/)) return say('url', '对方地址连不上');
  if (isContextOverflow(raw)) return say('context', '提示太长，超过了模型能读的长度（上下文）');
  if (has(t, /insufficient_quota|quota|rate.?limit|too many requests|resource_exhausted|余额|额度/)) return say('quota', '额度用完了或请求太频繁');
  if (has(t, /invalid.{0,12}(api.?)?key|api.?key.{0,20}(invalid|not valid|missing)|unauthori[sz]ed|authentication|permission|forbidden|incorrect api key|permission_denied|unauthenticated/)) return say('key', '密钥不对或没有权限');
  if (has(t, /model.{0,40}(not.?found|does not exist|not exist|not supported|unknown|invalid|无效|不存在)|no such model|unknown model|invalid model|模型.{0,6}(不存在|无效)/)) return say('model', '模型名不对');
  if (has(t, /blocked|safety|content.?filter|content_policy/)) return say('blocked', '对方因为内容拦下了这次请求');

  const s = f.status ?? 0;
  if (s === 401 || s === 403) return say('key', '密钥不对或没有权限');
  if (s === 404) return say('url',f.via === 'tavern' ? '地址或模型名不对（也可能酒馆版本太旧，没有这个转发接口）' : '地址或模型名不对');
  if (s === 429) return say('quota', '额度用完了或请求太频繁');
  if (s === 400) return say('format', '对方说请求不对（常见原因：模型名不对、接口格式选错）');
  if (f.via === 'tavern' && s === 500 && (!raw || raw === 'error')) {
    return { kind: 'tavern', message: '酒馆转发时对方返回了错误，但酒馆没把原因传回来。去酒馆后台的窗口看报错，或者检查密钥和模型名' };
  }
  if (s >= 500) return say('server', `对方服务出错（${s}）`);
  if (f.stage === 'reply') {
    if (!raw) return say('format', `返回的内容看不懂（选的是 ${FORMAT_LABEL[f.format]} 格式）`, false);
    return say('unknown', '对方返回了错误');
  }
  return say('unknown', s ? `返回 ${s}` : '出错了');
}

/** 发请求前先看看配置齐不齐；齐了返回 null */
export function setupProblem(p: RouteProfile): string | null {
  if (!p.url.trim()) return '先填地址';
  if (!/^https?:\/\//i.test(p.url.trim())) return '地址要以 http:// 或 https:// 开头';
  if (!p.model.trim()) return '先选或填一个模型';
  if (formatOf(p) === 'claude' && !p.key.trim() && !hasHeader(parseHeaders(p.headers).headers, 'x-api-key')) return 'Claude 格式要填密钥';
  const bad = parseHeaders(p.headers).bad;
  if (bad.length) return `自定义请求头这一行看不懂：${bad[0]!.slice(0, 40)}（要写成“名字: 值”）`;
  return null;
}
