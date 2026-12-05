#!/usr/bin/env bash
# 아이 폰 글꼴(주아)을 아이 화면에 쓰는 글자만 남겨 다시 만든다.
# 아이 화면 글이 바뀌어 kid-glyphs 테스트가 실패하면 이걸 돌린다.
# 필요: npm, python3, fonttools[woff](pip install fonttools brotli)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
web="$here/apps/mobile/web"
tmp="$(mktemp -d)"
(cd "$tmp" && npm pack @expo-google-fonts/jua@0.4.1 >/dev/null && tar xzf ./*.tgz)
python3 - "$web" <<'P'
import sys, pathlib
web = pathlib.Path(sys.argv[1])
import re
t = ''.join((web / f).read_text() for f in ['src/screens/Kid.tsx', 'src/screens/KidSettings.tsx'])
extra = (web / 'src/assets/fonts/kid-extra.txt').read_text()  # 아픈 곳 기본 이름·흔한 몸 낱말·부르는 말(F5)
t = re.sub(r'/\*[\s\S]*?\*/', '', t)  # 주석은 화면에 나오지 않는다
t = re.sub(r'//.*$', '', t, flags=re.M)
ch = {c for c in t + extra if '가' <= c <= '힣'} | set('0123456789:·!?.,~ ')
(web / 'src/assets/fonts/kid-glyphs.txt').write_text(''.join(sorted(ch)))
P
pyftsubset "$tmp/package/400Regular/Jua_400Regular.ttf" --text-file="$web/src/assets/fonts/kid-glyphs.txt" \
  --flavor=woff2 --output-file="$web/src/assets/fonts/Jua-Regular-kid.woff2"
rm -rf "$tmp"
