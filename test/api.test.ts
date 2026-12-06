import assert from 'node:assert/strict';
import { test } from 'node:test';
import { profileFor } from '../src/host/api.ts';
import { normalizeApi, type ApiSettings } from '../src/settings.ts';

test('API 配置：旧的单套备用 API 迁移成配置；按功能选择；删掉的配置回到主 API', () => {
  const old = { url: 'https://x.ai/v1', key: 'k', model: 'm1', use: { update: 'alt', square: 'main', shop: 'alt', people: 'main' } } as unknown as ApiSettings;
  const api = normalizeApi(old);
  assert.equal(api.profiles.length, 1);
  assert.equal(api.use.update, 'p_old');
  assert.equal(api.use.square, 'main');
  assert.equal((api as { url?: string }).url, undefined);
  assert.equal(profileFor(api, 'update')?.model, 'm1');
  assert.equal(profileFor(api, 'square'), null);
  api.profiles[0]!.model = '';
  assert.equal(profileFor(api, 'update'), null); // 没选模型时退回主 API
  api.profiles = [];
  normalizeApi(api);
  assert.equal(api.use.shop, 'main');
});
