#!/usr/bin/env bash
# 시험용 아이폰 앱을 만들어 켜 둔 시뮬레이터에 넣는다. 배포하는 앱과 다른 것은 넷뿐이다:
# 서버 주소(VITE_API_BASE · DANA_SERVER_URL), 새 화면 묶음의 공개키, 화면을 조종하는 page.js, 맥 안 주소에 http 허용.
set -euo pipefail
cd "$(dirname "$0")/../../web"
npm ci --no-audit --no-fund
npx vite build
sed -i '' 's#<head>#<head><script src="http://localhost:8787/page.js"></script>#' dist/index.html
# 맥 안에 시험 서버가 있으면(body) 새 화면 묶음도 하나 올려, 진짜 앱처럼 켜자마자 받고 다음에 그 화면으로 켜지는지 본다
WEB_KEY=""
if [ -x "$RUNNER_TEMP/venv/bin/python" ]; then
  WEB_KEY=$(DANA_DATABASE_URL="sqlite:///$RUNNER_TEMP/dana.db" DANA_BUNDLE_DIR="$RUNNER_TEMP/bundles" \
    "$RUNNER_TEMP/venv/bin/python" ../ios/ci/bundle.py dist)
fi
cd ../ios/App
node prepare.mjs
command -v xcodegen >/dev/null || brew install xcodegen
xcodegen generate
/usr/libexec/PlistBuddy -c 'Add :NSAppTransportSecurity dict' -c 'Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true' App/Info.plist
# 서명은 '-'(열쇠 없는 시뮬레이터용): 아예 끄면 키체인을 못 쓴다
xcodebuild -project Dana.xcodeproj -scheme Dana -configuration Debug -sdk iphonesimulator \
  -destination "id=$(cat "$RUNNER_TEMP/udid")" -derivedDataPath "$RUNNER_TEMP/dd" \
  CODE_SIGN_IDENTITY=- DANA_SERVER_URL="$DANA_SERVER_URL" DANA_WEB_PUBLIC_KEY="$WEB_KEY" -quiet build
xcrun simctl install booted "$RUNNER_TEMP/dd/Build/Products/Debug-iphonesimulator/Dana.app"
