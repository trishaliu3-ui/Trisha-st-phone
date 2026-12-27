/**
 * 其他 API：可以保存多套配置，按功能选择用酒馆的主 API 还是其中一套（例如用便宜的小模型生成路人帖子和商品）。
 * 每套配置可以选接口格式（OpenAI 兼容、Claude、Gemini）、怎么连（经过酒馆转发 / 浏览器直连）、自定义请求头。
 * 怎么拼请求、怎么读回复、出错怎么说，都在 src/core/api-route.ts；这里只负责真的发出去。
 */
import {
  TAVERN_GENERATE,
  TAVERN_STATUS,
  directModelsRequest,
  directRequest,
  explainFailure,
  formatOf,
  readModels,
  readReply,
  setupProblem,
  tavernGenerateBody,
  tavernStatusBody,
  viaOf,
  type ApiVia,
  type Failure,
  type RouteProfile,
} from '../core/api-route.ts';
import { normalizeApi, type ApiFeatureKey, type ApiProfile, type ApiSettings } from '../settings.ts';

export type ApiFeature = ApiFeatureKey;

/** 酒馆后台要的请求头（带 CSRF）；没有酒馆时（测试页）只给 Content-Type */
function tavernHeaders(): Record<string, string> {
  try {
    const c = (globalThis as { SillyTavern?: { getContext(): { getRequestHeaders?: () => Record<string, string> } } }).SillyTavern?.getContext();
    const h = c?.getRequestHeaders?.();
    if (h) return h;
  } catch {
    /* 没有酒馆 */
  }
  return { 'Content-Type': 'application/json' };
}

function fail(p: RouteProfile, f: Omit<Failure, 'via' | 'format'>): Error {
  return new Error(explainFailure({ ...f, via: viaOf(p), format: formatOf(p) }).message);
}

/** 发一个请求，拿回 JSON；连不上、错误码都变成带中文说明的错误 */
async function send(p: RouteProfile, via: ApiVia, url: string, init: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw new Error(explainFailure({ stage: 'network', via, format: formatOf(p), text: (e as Error).message }).message);
  }
  const text = await res.text().catch(() => '');
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const r = json ? readReply(json as Record<string, unknown>) : { error: text };
    throw new Error(explainFailure({ stage: 'http', via, format: formatOf(p), status: res.status, text: 'error' in r ? r.error || text.slice(0, 200) : text.slice(0, 200) }).message);
  }
  return json;
}

/** 这个功能要用的配置；用主 API 或配置不完整时返回 null */
export function profileFor(api: ApiSettings | undefined, feature: ApiFeature): ApiProfile | null {
  if (!api) return null;
  normalizeApi(api);
  const id = api.use[feature];
  if (!id || id === 'main') return null;
  const p = api.profiles.find(x => x.id === id);
  return p && p.url.trim() && p.model.trim() ? p : null;
}

/** 从接口获取可用模型列表 */
export async function fetchModels(p: RouteProfile): Promise<string[]> {
  if (!p.url.trim()) throw new Error('先填地址');
  const via = viaOf(p);
  let json: unknown;
  const body = via === 'tavern' ? tavernStatusBody(p) : null;
  if (via === 'tavern' && body) {
    json = await send(p, via, TAVERN_STATUS, { method: 'POST', headers: tavernHeaders(), body: JSON.stringify(body) });
  } else if (via === 'tavern') {
    throw new Error('酒馆转发不支持获取 Claude 的模型列表，请手动填写模型名（比如 claude-sonnet-4-5）');
  } else {
    const d = directModelsRequest(p);
    json = await send(p, via, d.url, d.init);
  }
  const list = readModels(json as Record<string, unknown>);
  if (!list.length) {
    const r = readReply(json as Record<string, unknown>);
    if ('error' in r && r.error && r.error !== 'error') throw fail(p, { stage: 'reply', text: r.error });
    throw new Error(via === 'tavern' ? '没拿到模型列表（酒馆没说原因，多半是地址或密钥不对），也可以手动填写模型名' : '接口没有返回模型列表，可以手动填写模型名');
  }
  return list;
}

/** 调用某套配置；失败时抛出带中文说明的错误 */
export async function callProfile(p: ApiProfile, req: { system: string; user: string }): Promise<string> {
  const problem = setupProblem(p);
  if (problem) throw new Error(problem);
  const via = viaOf(p);
  let json: unknown;
  if (via === 'tavern') {
    json = await send(p, via, TAVERN_GENERATE, { method: 'POST', headers: tavernHeaders(), body: JSON.stringify(tavernGenerateBody(p, req)) });
  } else {
    const d = directRequest(p, req);
    json = await send(p, via, d.url, d.init);
  }
  const r = readReply(json as Record<string, unknown>);
  if ('text' in r) return r.text;
  throw fail(p, { stage: 'reply', text: r.error });
}

export async function testProfile(p: ApiProfile): Promise<string> {
  const problem = setupProblem(p);
  if (problem) return problem;
  try {
    const out = await callProfile(p, { system: '只回复两个字：收到', user: '测试' });
    return `连接成功（${viaOf(p) === 'tavern' ? '经过酒馆转发' : '浏览器直连'}）：${out.trim().slice(0, 20) || '（回复是空的）'}`;
  } catch (e) {
    return (e as Error).message;
  }
}
