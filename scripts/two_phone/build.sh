#!/usr/bin/env bash
# 두 폰 시험용 APK: 서버 = 이 러너의 시험 서버(에뮬레이터에서 http://10.0.2.2:${DANA_TEST_PORT:-8000}).
# 시험 작업 폴더 안에서만 평문 http(10.0.2.2)·섞인 콘텐츠를 허용한다 — 저장소·배포 APK는 그대로.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT/apps/mobile/web"
npm ci --no-audit --no-fund >/dev/null
VITE_API_BASE=http://10.0.2.2:${DANA_TEST_PORT:-8000} npx vite build >/dev/null
npx cap sync android >/dev/null
cd "$ROOT/apps/mobile/android"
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
DANA_SERVER_URL=http://10.0.2.2:${DANA_TEST_PORT:-8000} ./gradlew --no-daemon -q assembleDebug
ls -la app/build/outputs/apk/debug/*.apk
