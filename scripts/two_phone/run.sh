#!/usr/bin/env bash
# 두 폰 시험: 에뮬레이터 2대(5554 하늘이 폰 · 5556 엄마 폰)에 시험 APK를 깔고, 화면(WebView)을 CDP로 눌러 본다.
# 앞에서 할 일: 시험 서버 8000번, build.sh. 결과 줄은 ::notice::/::error:: 로 남겨 PR 화면에서 읽힌다.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT="$ROOT/build/two-phone"; mkdir -p "$OUT"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"; [ -n "$SDK" ] || { echo "::error::ANDROID_HOME 없음"; exit 1; }
export PATH="$SDK/cmdline-tools/latest/bin:$SDK/emulator:$SDK/platform-tools:$PATH"
IMG="system-images;android-34;google_apis;x86_64"
APK="$ROOT/apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk"
PKG=com.yoonmaru.dana
KID=emulator-5554; MOM=emulator-5556

if [ ! -d "$SDK/system-images/android-34/google_apis/x86_64" ]; then
  (yes 2>/dev/null | timeout 900 sdkmanager --install "$IMG" "emulator" "platform-tools" >/dev/null) || true
  [ -d "$SDK/system-images/android-34/google_apis/x86_64" ] || { echo "::error::시스템 이미지 설치 실패"; exit 1; }
fi
start() { # $1 이름 $2 포트
  echo no | timeout 120 avdmanager create avd -f -n "dana_$1" -k "$IMG" -d pixel >/dev/null
  emulator -avd "dana_$1" -port "$2" -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim -no-snapshot \
    -timezone Asia/Seoul -memory 2048 -partition-size 4096 >"$OUT/emulator-$1.log" 2>&1 &
}
finish() {
  for d in $KID $MOM; do
    adb -s $d logcat -d >"$OUT/logcat-$d.txt" 2>/dev/null || true
    grep -E "FATAL EXCEPTION|ANR in|am_proc_died.*dana|lowmemorykiller.*[Kk]ill|WebView.*crash" "$OUT/logcat-$d.txt" 2>/dev/null | head -3 | cut -c1-200 | sed "s/^/::warning::$d logcat: /" || true
    adb -s $d emu kill >/dev/null 2>&1 || true
  done
}
trap finish EXIT
start kid 5554; start mom 5556
boot() {
  adb -s "$1" wait-for-device
  for _ in $(seq 1 240); do [ "$(adb -s "$1" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && return 0; sleep 5; done
  echo "::error::$1 부팅 시간 초과"; exit 1
}
boot $KID; boot $MOM
for d in $KID $MOM; do
  for k in window_animation_scale transition_animation_scale animator_duration_scale; do adb -s $d shell settings put global $k 0; done
  adb -s $d install -r -t "$APK" >/dev/null
  adb -s $d shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true
  adb -s $d shell appops set $PKG SCHEDULE_EXACT_ALARM allow || true
done
echo "::notice::두 에뮬레이터 준비됨($(TZ=Asia/Seoul date '+%T KST'))"
node "$ROOT/scripts/two_phone/e2e.mjs" "$KID" "$MOM" "$PKG" "$OUT"
