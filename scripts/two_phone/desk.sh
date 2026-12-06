#!/usr/bin/env bash
# 화면 보며 시험(데스크탑): 시험 서버 + 시험 APK + 창이 보이는 에뮬레이터 2대(왼쪽 하늘이 폰 · 오른쪽 엄마 폰).
# 클로이가 화면을 캡처해 보며 누른다. 끝낼 때: bash scripts/two_phone/desk.sh stop
# 윈도 에뮬레이터로 볼 때: bash scripts/two_phone/desk.sh win (서버·APK만, 에뮬레이터는 scripts/win-emulator.ps1)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
export DANA_TEST_PORT=8100  # 자동 시험(8000)과 겹치지 않게
# 사람이 보며 하는 시험 전용(자동 two-phone은 desk.sh를 쓰지 않음):
#  - 화면 시계(DEC-011, I-002): 화면 묶음을 VITE_TEST_CLOCK=1로 빌드 → WebView 개발 도구에서 window.__danaNow('2026-12-06T21:55'), 되돌리기 __danaNow(null)
#  - 오류 주입(DEC-012): 시험 서버를 DANA_TEST_FAULTS=1로 → POST http://127.0.0.1:8100/test/faults (SQLite 시험 서버일 때만 켜짐)
export VITE_TEST_CLOCK=1 DANA_TEST_FAULTS=1
# I-042: 폰과 앱에 화면 묶음 커밋7("화면 0 · APK 안 abc1234")
export VITE_COMMIT="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || true)"
OUT="$ROOT/build/two-phone"; mkdir -p "$OUT"
# 안드로이드 SDK: 러너 설치 스크립트가 쓴 /opt/android-sdk 를 먼저 찾는다
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
for c in /opt/android-sdk "$HOME/Android/Sdk"; do [ -n "$SDK" ] || { [ -x "$c/emulator/emulator" ] && SDK=$c; }; done
export ANDROID_HOME="${SDK:-/opt/android-sdk}" ANDROID_SDK_ROOT="${SDK:-/opt/android-sdk}"
SDK=$ANDROID_HOME
# Node·Java·Python: 이 PC의 다나 러너가 받아 둔 것(_work/_tool)을 빌려 쓴다(따로 설치할 필요 없음)
TOOL=$(ls -d "$HOME"/actions-runner*/_work/_tool 2>/dev/null | head -1 || true)
if [ -n "$TOOL" ]; then
  n=$(ls -d "$TOOL"/node/22*/x64 2>/dev/null | sort -V | tail -1); [ -n "$n" ] && export PATH="$n/bin:$PATH"
  j=$(ls -d "$TOOL"/Java_Temurin-Hotspot_jdk/21*/x64 2>/dev/null | sort -V | tail -1); [ -n "$j" ] && export JAVA_HOME="$j" PATH="$j/bin:$PATH"
  y=$(ls -d "$TOOL"/Python/3.12*/x64 2>/dev/null | sort -V | tail -1); [ -n "$y" ] && export PATH="$y/bin:$PATH" LD_LIBRARY_PATH="$y/lib:${LD_LIBRARY_PATH:-}"
fi
for t in node npm java python3; do command -v $t >/dev/null || { echo "$t 를 못 찾았어요. 다나 러너가 시험을 한 번 돌린 뒤 다시 실행해 주세요"; exit 1; }; done
export PATH="$SDK/cmdline-tools/latest/bin:$SDK/emulator:$SDK/platform-tools:$PATH"
PKG=com.yoonmaru.dana
if [ "${1:-}" = stop ]; then
  for d in emulator-5558 emulator-5560; do adb -s $d emu kill >/dev/null 2>&1 || true; done
  [ -f "$OUT/server.pid" ] && kill "$(cat "$OUT/server.pid")" 2>/dev/null || true
  echo "정리했어요"; exit 0
fi
command -v emulator >/dev/null || { echo "에뮬레이터를 못 찾았어요. ANDROID_HOME을 확인해 주세요(지금: $SDK)"; exit 1; }
IMG="system-images;android-34;google_apis;x86_64"
[ -d "$SDK/system-images/android-34/google_apis/x86_64" ] || (yes 2>/dev/null | sdkmanager --install "$IMG" >/dev/null) || true
echo "1/4 시험 서버"; bash "$ROOT/scripts/two_phone/server.sh" | sed 's/::notice:://'
echo "2/4 시험 APK 빌드(몇 분)"; bash "$ROOT/scripts/two_phone/build.sh" >/dev/null
if [ "${1:-}" = win ]; then
  # 윈도 에뮬레이터용: 서버·APK만. 윈도 에뮬레이터의 10.0.2.2 = 윈도 localhost → WSL 8100(localhost 전달)
  winpath() { printf '\\\\wsl.localhost\\%s%s\n' "${WSL_DISTRO_NAME:-Ubuntu-24.04}" "$(printf '%s' "$1" | tr '/' '\\')"; }
  echo "준비 끝(윈도용). 시험 서버 8100번을 켜 두었어요."
  echo "결함대장에 적을 판: 시험 APK 0.1.0(로컬) · $(git -C "$ROOT" log -1 --format='%h (%ad)' --date=format:'%Y-%m-%d %H:%M') · 화면 = APK 안 화면 같은 커밋"
  echo "윈도 PowerShell에서:"
  echo "  powershell -ExecutionPolicy Bypass -File \"$(winpath "$ROOT/scripts/win-emulator.ps1")\" -Run"
  echo "끝낼 때: bash scripts/two_phone/desk.sh stop"
  exit 0
fi
echo "3/4 에뮬레이터 2대(창이 떠요)"
for n in kid:5558 mom:5560; do
  name=${n%%:*}; port=${n##*:}
  echo no | avdmanager create avd -n "desk_$name" -k "$IMG" -d pixel >/dev/null 2>&1 || true
  nohup emulator -avd "desk_$name" -port "$port" -gpu swiftshader_indirect -noaudio -no-boot-anim -no-snapshot-save \
    -timezone Asia/Seoul -memory 2048 >"$OUT/desk-$name.log" 2>&1 &
done
for d in emulator-5558 emulator-5560; do
  adb -s $d wait-for-device
  until [ "$(adb -s $d shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do sleep 3; done
done
echo "4/4 앱 설치"
APK="$ROOT/apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk"
for d in emulator-5558 emulator-5560; do
  adb -s $d install -r -t "$APK" >/dev/null
  adb -s $d shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true
  adb -s $d shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null
done
echo "준비 끝. 5558 = 하늘이 폰, 5560 = 엄마 폰. 클로이에게 '준비됐어'라고 알려 주세요. 끝낼 때: bash scripts/two_phone/desk.sh stop"
