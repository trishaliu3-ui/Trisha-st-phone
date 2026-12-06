/**
 * 备用 API：OpenAI 兼容的 /chat/completions 接口。
 * 用户可以按功能选择用酒馆的主 API 还是这个备用 API（例如用便宜的小模型生成路人帖子和商品）。
 */
import type { Settings } from '../settings.ts';

export type ApiFeature = keyof Settings['api']['use'];

function endpoint(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/.test(u)) return u;
  return /\/v\d+$/.test(u) ? `${u}/chat/completions` : `${u}/v1/chat/completions`;
}

export function altReady(api: Settings['api']): boolean {
  return !!(api.url.trim() && api.model.trim());
}

/** 调用备用 API；失败时抛出带中文说明的错误 */
export async function callAlt(api: Settings['api'], req: { system: string; user: string }, signal?: AbortSignal): Promise<string> {
  if (!altReady(api)) throw new Error('备用 API 还没填地址和模型');
  let res: Response;
  try {
    res = await fetch(endpoint(api.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(api.key ? { Authorization: `Bearer ${api.key}` } : {}) },
      body: JSON.stringify({
        model: api.model,
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: req.user },
        ],
        temperature: 0.9,
      }),
      ...(signal ? { signal } : {}),
    });
  } catch (e) {
    // 浏览器直接请求被拦（跨域）时 fetch 会直接失败
    throw new Error(`连不上备用 API（${(e as Error).message}）。可能是地址错了，或这家服务不允许从浏览器直接调用（跨域限制）`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`备用 API 返回 ${res.status}${res.status === 401 ? '：密钥不对' : res.status === 404 ? '：地址或模型名不对' : ''}${text ? `（${text.slice(0, 120)}）` : ''}`);
  }
  const j = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null;
  const out = j?.choices?.[0]?.message?.content;
  if (typeof out !== 'string') throw new Error('备用 API 的返回格式看不懂（需要 OpenAI 兼容格式）');
  return out;
}

export async function testApi(api: Settings['api']): Promise<string> {
  try {
    const out = await callAlt(api, { system: '只回复两个字：收到', user: '测试' });
    return `连接成功：${out.trim().slice(0, 20)}`;
  } catch (e) {
    return (e as Error).message;
  }
}
