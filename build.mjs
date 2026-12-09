import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
const version = JSON.parse(readFileSync('manifest.json', 'utf8')).version;
const candidates = ['node_modules/.bin/esbuild', '/opt/npm-tools/node_modules/esbuild/bin/esbuild'];
const esbuild = candidates.find(existsSync) ?? 'esbuild';
// node build.mjs --release：压缩体积（发布用）
const release = process.argv.includes('--release');
const common = ['--bundle', '--target=es2022', '--charset=utf8', '--legal-comments=none', ...(release ? ['--minify'] : [])];
execFileSync(esbuild, ['src/index.ts', '--format=esm', '--outfile=dist/index.js', `--define:__STPHONE_VERSION__="${version}"`, ...common], { stdio: 'inherit' });
execFileSync(esbuild, ['src/ui/style.css', '--outfile=dist/style.css', ...common], { stdio: 'inherit' });
