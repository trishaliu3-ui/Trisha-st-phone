import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const version = JSON.parse(readFileSync('manifest.json', 'utf8')).version;
const candidates = ['node_modules/.bin/esbuild', '/opt/npm-tools/node_modules/esbuild/bin/esbuild'];
const esbuild = candidates.find(existsSync) ?? 'esbuild';
// node build.mjs --release：压缩体积（发布用）
const release = process.argv.includes('--release');
const common = ['--bundle', '--target=es2022', '--charset=utf8', '--legal-comments=none', ...(release ? ['--minify'] : [])];
execFileSync(esbuild, ['src/index.ts', '--format=esm', '--outfile=dist/index.js', `--define:__STPHONE_VERSION__="${version}"`, ...common], { stdio: 'inherit' });
execFileSync(esbuild, ['src/ui/style.css', '--outfile=dist/style.css', ...common], { stdio: 'inherit' });
// 5.4 字号可调：样式表里写死的 px 字号改成跟着 --sp-ts 走（规则见 src/core/text-scale.ts）
// Node 22.18 起能直接读 .ts；读不了就说清楚，别悄悄出一个不能调字号的包
let scaleFontSizes;
try {
  ({ scaleFontSizes } = await import('./src/core/text-scale.ts'));
} catch (e) {
  throw new Error(`build.mjs 读不了 src/core/text-scale.ts（要 Node 22.18 以上）：${e?.message ?? e}`);
}
const cssOut = 'dist/style.css';
writeFileSync(cssOut, scaleFontSizes(readFileSync(cssOut, 'utf8')));
