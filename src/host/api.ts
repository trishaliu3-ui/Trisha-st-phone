/**
 * 其他 API：OpenAI 兼容的接口（/models、/chat/completions）。
 * 可以保存多套配置，按功能选择用酒馆的主 API 还是其中一套（例如用便宜的小模型生成路人帖子和商品）。
 */
import { normalizeApi, type ApiFeatureKey, type ApiProfile, type ApiSettings } from '../settings.ts';

export type ApiFeature = ApiFeatureKey;

function base(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  u = u.replace(/\/chat\/completions$/, '').replace(/\/models$/, '');
  return /\/v\d+[a-z]*$/.test(u) ? u : `${u}/v1`;
}

function headers(p: { key: string }): Record<string, string> {
  return { 'Content-Type': 'application/json', ...(p.key ? { Authorization: `Bearer ${p.key}` } : {}) };
}

function netError(e: unknown): Error {
  return new Error(`连不上（${(e as Error).message}）。可能是地址错了，或这家服务不允许从浏览器直接调用（跨域限制）`);
}

async function httpError(res: Response): Promise<Error> {
  const text = await res.text().catch(() => '');
  return new Error(`返回 ${res.status}${res.status === 401 || res.status === 403 ? '：密钥不对或没有权限' : res.status === 404 ? '：地址或模型名不对' : ''}${text ? `（${text.slice(0, 120)}）` : ''}`);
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
export async function fetchModels(p: { url: string; key: string }): Promise<string[]> {
  let res: Response;
  try {
    res = await fetch(`${base(p.url)}/models`, { headers: headers(p) });
  } catch (e) {
    throw netError(e);
  }
  if (!res.ok) throw await httpError(res);
  const j = (await res.json().catch(() => null)) as { data?: { id?: string }[]; models?: { id?: string; name?: string }[] } | null;
  const list = (j?.data ?? j?.models ?? []).map(m => String((m as { id?: string; name?: string }).id ?? (m as { name?: string }).name ?? '')).filter(Boolean);
  if (!list.length) throw new Error('接口没有返回模型列表，可以手动填写模型名');
  return [...new Set(list)].sort();
}

/** 调用某套配置；失败时抛出带中文说明的错误 */
export async function callProfile(p: ApiProfile, req: { system: string; user: string }): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${base(p.url)}/chat/completions`, {
      method: 'POST',
      headers: headers(p),
      body: JSON.stringify({ model: p.model, messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }], temperature: 0.9 }),
    });
  } catch (e) {
    throw netError(e);
  }
  if (!res.ok) throw await httpError(res);
  const j = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null;
  const out = j?.choices?.[0]?.message?.content;
  if (typeof out !== 'string') throw new Error('返回格式看不懂（需要 OpenAI 兼容格式）');
  return out;
}

export async function testProfile(p: ApiProfile): Promise<string> {
  if (!p.url.trim()) return '先填地址';
  if (!p.model.trim()) return '先选或填一个模型';
  try {
    const out = await callProfile(p, { system: '只回复两个字：收到', user: '测试' });
    return `连接成功：${out.trim().slice(0, 20)}`;
  } catch (e) {
    return (e as Error).message;
  }
}
