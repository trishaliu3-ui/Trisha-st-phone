#!/bin/sh
# 打两个包：发布版（酒馆只需要这些）和源码版（自己留底、以后接着改）
set -e
V=$(node -p "require('./package.json').version")
OUT=${1:-/mnt/user-data/outputs}
node build.mjs --release
rm -f "$OUT/sillyphone-duo-$V.zip" "$OUT/sillyphone-duo-$V-source.zip"
zip -rq "$OUT/sillyphone-duo-$V.zip" manifest.json dist README.md
node build.mjs
zip -rq "$OUT/sillyphone-duo-$V-source.zip" . -x "node_modules/*" "shots/*" "test/harness/st/*" "test/harness/st.html" ".git/*" "test/harness/fakeapi/*"
ls -la "$OUT/sillyphone-duo-$V.zip" "$OUT/sillyphone-duo-$V-source.zip"
