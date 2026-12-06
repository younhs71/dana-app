#!/usr/bin/env bash
# 두 폰 시험: 자동용 에뮬레이터 2대(5554 하늘이 폰 dana_auto_kid · 5556 엄마 폰 dana_auto_mom)에 시험 APK를 깔고,
# 화면(WebView)을 CDP로 눌러 본다. 앞에서 할 일: 시험 서버 8000번, build.sh.
# 에뮬레이터는 켜 둔 채 다음 시험에도 쓴다(없을 때만 켬). 시험마다 앱만 새로 깐다(설치 + pm clear).
# 수동 시험용(윈도 5570·5572, desk.sh 5558·5560)과 포트·이름이 겹치지 않는다.
#   bash run.sh        시험
#   bash run.sh logs   logcat 앞부분을 ::warning:: 줄로(작업 '정리' 단계에서, 시간 초과로 끊겨도 돈다)
#   bash run.sh warm   자동용 에뮬레이터만 켜 두기(시간 제한 없음 — PC를 켠 뒤 처음 한 번, 처음 켜기는 90초를 넘을 수 있음)
#   bash run.sh stop   자동용 에뮬레이터 끄기(끌 때 빠른 부팅 스냅샷을 저장)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT="$ROOT/build/two-phone"; mkdir -p "$OUT"
CACHE="${DANA_TWO_PHONE_CACHE:-$HOME/.cache/dana-two-phone}"; mkdir -p "$CACHE"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"; [ -n "$SDK" ] || { echo "::error::ANDROID_HOME 없음"; exit 1; }
export PATH="$SDK/cmdline-tools/latest/bin:$SDK/emulator:$SDK/platform-tools:$PATH"
IMG="system-images;android-34;google_apis;x86_64"
APK="$ROOT/apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk"
PKG=com.yoonmaru.dana
KID=emulator-5554; MOM=emulator-5556
BOOT_SEC=${DANA_BOOT_SEC:-90}       # 에뮬레이터 준비 제한
SCENARIO_SEC=${DANA_SCENARIO_SEC:-150} # 시나리오 제한
# 작업이 끝나도 러너가 에뮬레이터·adb를 '남은 프로세스'로 끄지 않게 추적 표시를 뗀다
export RUNNER_TRACKING_ID=''
now() { date +%s; }

logs() {
  for d in $KID $MOM; do
    timeout 10 adb -s $d logcat -d >"$OUT/logcat-$d.txt" 2>/dev/null || true
    grep -E "FATAL EXCEPTION|ANR in|am_proc_died.*dana|lowmemorykiller.*[Kk]ill|WebView.*crash" "$OUT/logcat-$d.txt" 2>/dev/null \
      | head -3 | cut -c1-200 | sed "s/^/::warning::$d logcat: /" || true
  done
}
case "${1:-}" in
  logs) logs; exit 0 ;;
  stop) for d in $KID $MOM; do adb -s $d emu kill >/dev/null 2>&1 || true; done; echo "자동용 에뮬레이터를 껐어요"; exit 0 ;;
esac

booted() { [ "$(timeout 5 adb -s "$1" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; }
start() { # $1 이름 $2 포트 — 이미 켜져 있으면 그대로
  local avd="dana_auto_$1" serial="emulator-$2"
  if timeout 5 adb -s "$serial" get-state >/dev/null 2>&1; then return 0; fi
  if [ ! -d "$SDK/system-images/android-34/google_apis/x86_64" ]; then
    (yes 2>/dev/null | timeout 900 sdkmanager --install "$IMG" "emulator" "platform-tools" >/dev/null) || true
    [ -d "$SDK/system-images/android-34/google_apis/x86_64" ] || { echo "::error::시스템 이미지 설치 실패"; exit 1; }
  fi
  # 가상 폰은 처음 한 번만 만든다(-f로 매번 다시 만들면 빠른 부팅 스냅샷이 지워짐)
  emulator -list-avds 2>/dev/null | grep -qx "$avd" ||
    echo no | timeout 120 avdmanager create avd -n "$avd" -k "$IMG" -d pixel >/dev/null
  # 빠른 부팅: 끌 때 저장한 스냅샷에서 켠다(-no-snapshot 안 씀). 창 없음
  nohup setsid emulator -avd "$avd" -port "$2" -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim \
    -timezone Asia/Seoul -memory 2048 -partition-size 4096 >"$CACHE/emulator-$1.log" 2>&1 </dev/null &
  echo "::notice::$serial 켬(켜 둔 에뮬레이터가 없어서)"
}

[ "${1:-}" = warm ] && BOOT_SEC=600
t0=$(now)
timeout 15 adb start-server >/dev/null 2>&1 || true
start kid 5554; start mom 5556
for d in $KID $MOM; do
  until booted "$d"; do
    if [ $(( $(now) - t0 )) -ge "$BOOT_SEC" ]; then echo "::error::$d 준비 시간 초과(${BOOT_SEC}초)"; logs; exit 1; fi
    sleep 3
  done
done
t1=$(now)
[ "${1:-}" = warm ] && { echo "자동용 에뮬레이터 준비됨($((t1 - t0))초)"; exit 0; }

# 앱만 새로: 같은 디버그 키면 덮어 깔고 데이터 지우기, 안 되면 지우고 새로 깔기
for d in $KID $MOM; do
  timeout 30 adb -s $d shell settings put global window_animation_scale 0 >/dev/null 2>&1 || true
  timeout 30 adb -s $d shell settings put global transition_animation_scale 0 >/dev/null 2>&1 || true
  timeout 30 adb -s $d shell settings put global animator_duration_scale 0 >/dev/null 2>&1 || true
  timeout 30 adb -s $d shell am force-stop $PKG >/dev/null 2>&1 || true
  if ! timeout 60 adb -s $d install -r -t "$APK" >/dev/null 2>&1; then
    timeout 30 adb -s $d uninstall $PKG >/dev/null 2>&1 || true
    timeout 60 adb -s $d install -t "$APK" >/dev/null || { echo "::error::$d 앱 설치 실패"; exit 1; }
  fi
  timeout 30 adb -s $d shell pm clear $PKG >/dev/null
  timeout 15 adb -s $d shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1 || true
  timeout 15 adb -s $d shell appops set $PKG SCHEDULE_EXACT_ALARM allow >/dev/null 2>&1 || true
  timeout 15 adb -s $d logcat -c >/dev/null 2>&1 || true # 이번 시험 logcat만 남게
done
t2=$(now)
echo "::notice::두 에뮬레이터 준비됨(준비 $((t1 - t0))초 · 설치 $((t2 - t1))초)"

# Playwright는 캐시 폴더에 한 번만 받는다(checkout이 작업 폴더를 지우므로)
PW="$CACHE/pw"
[ -f "$PW/node_modules/playwright-core/package.json" ] ||
  (mkdir -p "$PW" && cd "$PW" && npm i --no-save --no-audit --no-fund --prefix "$PW" playwright-core@1.49 >/dev/null)
export DANA_PW_CORE="$PW/node_modules/playwright-core/index.mjs"
set +e
timeout -k 5 "$SCENARIO_SEC" node "$ROOT/scripts/two_phone/e2e.mjs" "$KID" "$MOM" "$PKG" "$OUT"
rc=$?
set -e
t3=$(now)
[ $rc -eq 124 ] && echo "::error::시나리오 시간 초과(${SCENARIO_SEC}초)"
echo "::notice::시간: 준비 $((t1 - t0))초 · 설치 $((t2 - t1))초 · 시나리오 $((t3 - t2))초"
[ $rc -eq 0 ] || logs
exit $rc
