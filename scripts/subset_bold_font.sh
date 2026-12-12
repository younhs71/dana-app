#!/usr/bin/env bash
# 나눔스퀘어라운드 굵은 판(700 Bold · 800 ExtraBold)을 Regular 줄인 판과 같은 글자만 남겨 woff2로 만든다.
# B0 · APP-CMN-02(디자인 지시문 D-3). 글자 목록 = NanumSquareRound-Regular-sub.woff2의 글자(KS X 1001 한글 2,350자 + 영문·숫자·기호).
# 필요: npm, python3, fonttools[woff](pip install fonttools brotli)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
fonts="$here/apps/mobile/web/src/assets/fonts"
tmp="$(mktemp -d)"
(cd "$tmp" && npm pack @kfonts/nanum-square-round@0.2.0 >/dev/null && tar xzf ./*.tgz)
python3 - "$fonts/NanumSquareRound-Regular-sub.woff2" "$tmp/unicodes.txt" <<'P'
import sys
from fontTools.ttLib import TTFont
cps = sorted(TTFont(sys.argv[1]).getBestCmap())
open(sys.argv[2], 'w').write(','.join(f'U+{c:04X}' for c in cps))
P
for w in B:Bold EB:ExtraBold; do
  pyftsubset "$tmp/package/src/NanumSquareRound${w%%:*}.ttf" --unicodes-file="$tmp/unicodes.txt" \
    --layout-features='*' --no-hinting --desubroutinize --flavor=woff2 --output-file="$fonts/NanumSquareRound-${w##*:}-sub.woff2"
done
rm -rf "$tmp"
