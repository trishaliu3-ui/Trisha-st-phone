// 模拟环境的“网页服务”：用 Playwright 的请求拦截，直接从硬盘读项目文件回给页面。
// 这样不需要在后台起 http.server。
// 想用原来的方式（先起 `python3 -m http.server 8765`）：设环境变量 HARNESS_HTTP=1。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const ORIGIN = 'http://127.0.0.1:8765';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.txt': 'text/plain',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.map': 'application/json',
};

/** 把 http://127.0.0.1:8765/... 的请求换成读文件。target 是 page 或 context。 */
async function serve(target) {
  if (process.env.HARNESS_HTTP === '1') return;
  await target.route(ORIGIN + '/**', async route => {
    const url = new URL(route.request().url());
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(ROOT, '.' + rel);
    if (!file.startsWith(ROOT + path.sep)) return route.fulfill({ status: 403, body: 'forbidden' });
    let body;
    try { body = fs.readFileSync(file); } catch { return route.fulfill({ status: 404, body: 'not found' }); }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    return route.fulfill({ status: 200, body, headers: { 'content-type': type, 'cache-control': 'no-store' } });
  });
}

module.exports = { serve, ORIGIN, ROOT };
