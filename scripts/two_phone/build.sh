#!/usr/bin/env bash
# 두 폰 시험용 APK: 서버 = 이 러너의 시험 서버(에뮬레이터에서 http://10.0.2.2:${DANA_TEST_PORT:-8000}).
# 시험 작업 폴더 안에서만 평문 http(10.0.2.2)·섞인 콘텐츠를 허용한다 — 저장소·배포 APK는 그대로.
# 빨리 하기(12/6 정비 3):
#  - 앱(android) 쪽이 바뀌지 않았으면 gradle 빌드를 하지 않고, 캐시에 둔 직전 시험 APK에 새 화면 묶음(assets/public)만
#    갈아 넣고 디버그 키로 다시 서명한다. 앱 쪽 = apps/mobile/android · 웹 package(-lock).json · capacitor 설정 · 이 파일.
#  - 웹 node_modules는 package-lock이 같으면 캐시에 둔 것을 하드 링크로 가져온다.
#  DANA_FULL_BUILD=1 이면 언제나 gradle로 새로 만든다.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PORT=${DANA_TEST_PORT:-8000}
CACHE="${DANA_TWO_PHONE_CACHE:-$HOME/.cache/dana-two-phone}"; mkdir -p "$CACHE"
WEB="$ROOT/apps/mobile/web"; AND="$ROOT/apps/mobile/android"
APK="$AND/app/build/outputs/apk/debug/app-debug.apk"
now() { date +%s; }
t0=$(now)

# 앱 쪽 지문(git에 올라간 파일 내용 기준)
KEY=$(cd "$ROOT" && { git ls-files -s apps/mobile/android apps/mobile/web/package.json apps/mobile/web/package-lock.json \
  apps/mobile/web/capacitor.config.json scripts/two_phone/build.sh; echo "port=$PORT"; } | sha1sum | cut -c1-12)
CACHED="$CACHE/app-$KEY.apk"

# 1) 웹 의존성
NM="$CACHE/web-nm-$(sha1sum "$WEB/package-lock.json" | cut -c1-12)"
cd "$WEB"
if [ -d "$NM/node_modules" ]; then
  rm -rf node_modules; cp -al "$NM/node_modules" node_modules
else
  npm ci --no-audit --no-fund >/dev/null
  rm -rf "$NM"; mkdir -p "$NM"; cp -al node_modules "$NM/node_modules"
  ls -dt "$CACHE"/web-nm-* 2>/dev/null | tail -n +3 | xargs -r rm -rf
fi

# 2) 화면 묶음(웹)
VITE_API_BASE=http://10.0.2.2:$PORT npx vite build >/dev/null
t1=$(now)

# 3) APK
if [ -z "${DANA_FULL_BUILD:-}" ] && [ -f "$CACHED" ] && [ -f "$HOME/.android/debug.keystore" ]; then
  npx cap copy android >/dev/null # dist → android/app/src/main/assets/public (+ native-bridge.js)
  SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  BT=$(ls -d "$SDK"/build-tools/* 2>/dev/null | sort -V | tail -1)
  [ -x "$BT/apksigner" ] || { echo "build-tools(apksigner)가 없어 새로 빌드"; DANA_FULL_BUILD=1 exec bash "$ROOT/scripts/two_phone/build.sh"; }
  mkdir -p "$(dirname "$APK")"
  python3 - "$CACHED" "$AND/app/src/main/assets/public" "$APK.unaligned" <<'P'
import os, re, sys, zipfile
src, pub, dst = sys.argv[1:]
with zipfile.ZipFile(src) as zi, zipfile.ZipFile(dst, "w") as zo:
    for info in zi.infolist():
        n = info.filename
        if n.startswith("assets/public/") or re.fullmatch(r"META-INF/[^/]+\.(SF|RSA|DSA|EC)|META-INF/MANIFEST\.MF", n):
            continue  # 옛 화면 묶음 · 옛 서명(v1)은 뺀다. META-INF의 다른 파일(services 등)은 그대로
        zo.writestr(info, zi.read(info.filename), compress_type=info.compress_type)
    for base, _, files in os.walk(pub):
        for f in sorted(files):
            p = os.path.join(base, f)
            zo.write(p, "assets/public/" + os.path.relpath(p, pub).replace(os.sep, "/"), zipfile.ZIP_DEFLATED)
P
  "$BT/zipalign" -p -f 4 "$APK.unaligned" "$APK"
  rm -f "$APK.unaligned"
  # 안드로이드 디버그 키(공개된 기본 암호 android) — 시험 APK 전용
  "$BT/apksigner" sign --ks "$HOME/.android/debug.keystore" --ks-pass pass:android --key-pass pass:android \
    --ks-key-alias androiddebugkey --v4-signing-enabled false "$APK"
  echo "::notice::시험 APK: 화면 묶음만 교체(앱 쪽 그대로 $KEY) · $(( $(now) - t0 ))초(웹 $((t1 - t0))초)"
  exit 0
fi

npx cap sync android >/dev/null
cd "$AND"
mkdir -p app/src/main/res/xml
cat > app/src/main/res/xml/e2e_network.xml <<'X'
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">10.0.2.2</domain>
    </domain-config>
</network-security-config>
X
python3 - <<'P'
import json, pathlib, re
m = pathlib.Path("app/src/main/AndroidManifest.xml")
s = m.read_text()
if "networkSecurityConfig" not in s:
    s = re.sub(r"<application\b", '<application android:networkSecurityConfig="@xml/e2e_network"', s, count=1)
    m.write_text(s)
c = pathlib.Path("app/src/main/assets/capacitor.config.json")
j = json.loads(c.read_text())
j.setdefault("android", {})["allowMixedContent"] = True
j["android"]["webContentsDebuggingEnabled"] = True
c.write_text(json.dumps(j))
P
DANA_SERVER_URL=http://10.0.2.2:$PORT ./gradlew --no-daemon -q assembleDebug
cp "$APK" "$CACHED"
ls -t "$CACHE"/app-*.apk 2>/dev/null | tail -n +4 | xargs -r rm -f
echo "::notice::시험 APK: gradle 빌드(앱 쪽 바뀜 $KEY) · $(( $(now) - t0 ))초"
