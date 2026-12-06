import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
const candidates = ['node_modules/.bin/esbuild', '/opt/npm-tools/node_modules/esbuild/bin/esbuild'];
const esbuild = candidates.find(existsSync) ?? 'esbuild';
const common = ['--bundle', '--target=es2022', '--charset=utf8', '--legal-comments=none'];
execFileSync(esbuild, ['src/index.ts', '--format=esm', '--outfile=dist/index.js', ...common], { stdio: 'inherit' });
execFileSync(esbuild, ['src/ui/style.css', '--outfile=dist/style.css', ...common], { stdio: 'inherit' });
