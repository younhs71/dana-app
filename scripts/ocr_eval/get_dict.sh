#!/usr/bin/env bash
# OCR 검증용 약 이름 사전 받기: 운영 서버 GET /v1/drugs/dict → <파일>(gzip 풀린 JSON)
#   bash scripts/ocr_eval/get_dict.sh <저장할 파일> [서버 주소, 기본 = 앱과 같은 운영 서버]
# 기기 토큰이 필요해서 '시험용 기기'를 하나 등록한다(POST /v1/devices, 앱 처음 설치와 같음).
# 토큰은 이 스크립트 안 변수에만 두고 화면·파일·로그에 남기지 않는다. 사전은 공개 허가 목록이라 개인정보 없음.
set -euo pipefail
out=${1:?저장할 파일}
base=${2:-https://dana-api.yoonmaru.com}  # 앱 build.gradle SERVER_URL 기본값과 같음
base=${base%/}
tok=$(curl -fsS -X POST -H 'X-Dana-App: n0.w0.b0' "$base/v1/devices" | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
curl -fsS --compressed -H "Authorization: Bearer $tok" "$base/v1/drugs/dict" -o "$out"
unset tok
python3 - "$out" <<'P'
import json, sys
d = json.load(open(sys.argv[1], encoding='utf-8'))
items = d['items']
print(f"사전 {len(items)}줄 · 만료·취하 {sum(1 for r in items if r[4])} · 보험 코드 있음 {sum(1 for r in items if r[3])} · 기준 {d['updated_at']}")
P
