#!/usr/bin/env bash
# 시험 서버: 러너 안에서만(SQLite · 임시 키). 실제 서버·데이터와 무관. 에뮬레이터에서 http://10.0.2.2:8000
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT="$ROOT/build/two-phone"; mkdir -p "$OUT"
cd "$ROOT/apps/server"
# 파이썬 환경은 requirements가 같으면 캐시에 둔 것을 다시 쓴다(매번 pip 설치 약 10초 아낌)
CACHE="${DANA_TWO_PHONE_CACHE:-$HOME/.cache/dana-two-phone}"; mkdir -p "$CACHE"
VENV="$CACHE/venv-$(cat requirements.txt <(python3 -V 2>&1) | sha1sum | cut -c1-12)"
if [ ! -x "$VENV/bin/uvicorn" ] || ! "$VENV/bin/python" -c 1 2>/dev/null; then
  rm -rf "$VENV"; python3 -m venv "$VENV"
  "$VENV/bin/pip" install -q -r requirements.txt
fi
export DANA_DATABASE_URL="sqlite:///$OUT/dana.db"
export DANA_LOCAL_KEK="$(python3 -c 'import os,base64;print(base64.b64encode(os.urandom(32)).decode())')"
export DANA_BUNDLE_DIR="$OUT/bundles"
# 같은 포트에 예전 시험 서버가 남아 있으면 먼저 끈다(DB 파일을 새로 만들면 예전 서버가 "읽기 전용 DB" 오류를 냄)
pkill -f "uvicorn dana.main:app --host 0.0.0.0 --port ${DANA_TEST_PORT:-8000}" 2>/dev/null && sleep 1 || true
rm -f "$OUT/dana.db"
"$VENV/bin/alembic" upgrade head >/dev/null
nohup "$VENV/bin/uvicorn" dana.main:app --host 0.0.0.0 --port "${DANA_TEST_PORT:-8000}" >"$OUT/server.log" 2>&1 &
echo $! >"$OUT/server.pid"
for _ in $(seq 1 30); do curl -fs http://127.0.0.1:${DANA_TEST_PORT:-8000}/healthz >/dev/null 2>&1 && break; sleep 1; done
curl -fs http://127.0.0.1:${DANA_TEST_PORT:-8000}/healthz >/dev/null || { echo "::error::시험 서버가 안 뜸"; tail -20 "$OUT/server.log"; exit 1; }
echo "::notice::시험 서버 시작(:${DANA_TEST_PORT:-8000})"
