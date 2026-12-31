#!/usr/bin/env bash
# 시뮬레이터를 누르는 손가락(ios/touch). finger.sh build → finger.sh run
set -euo pipefail
cd "$(dirname "$0")/../touch"
TEST=(-project Touch.xcodeproj -scheme Touch -destination "id=$(cat "$RUNNER_TEMP/udid")" -derivedDataPath "$RUNNER_TEMP/touch")
if [ "$1" = build ]; then
  xcodegen generate
  xcodebuild build-for-testing "${TEST[@]}" -quiet
else
  exec xcodebuild test-without-building "${TEST[@]}"
fi
