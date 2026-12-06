#!/usr/bin/env bash
# 다나 OCR 기준선 한 번에(WSL, 다나 러너가 있는 PC): 빌드 → 에뮬레이터 1대 → 설치 → 읽기 → 해석 → 채점 → 정리
#   bash scripts/ocr_eval/wsl.sh <작업 폴더> <판 이름>
# 작업 폴더(예: /mnt/c/Users/<나>/Documents/OCR TEST)에 이런 것이 있어야 한다:
#   OCR/DANA_OCR_Test_Package_v1/images · OCR/약봉투 · OCR/처방전 (사진)
#   다나OCR검증/ref-합성 · 다나OCR검증/ref-실물 (참조 결과)
# 결과는 다나OCR검증/run-<판>-합성·실물/ 에 쓴다(lines·app·score). 사진과 결과는 작업 폴더 밖으로 나가지 않는다.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=${1:?작업 폴더}; VER=${2:?판 이름(예: v0.1)}
EV="$WORK/다나OCR검증"
PORT=5562; export ANDROID_SERIAL=emulator-$PORT
# 안드로이드 SDK·Node·Java: 두 폰 시험(desk.sh)과 같은 곳에서 빌려 쓴다
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
for c in /opt/android-sdk "$HOME/Android/Sdk"; do [ -n "$SDK" ] || { [ -x "$c/emulator/emulator" ] && SDK=$c; }; done
export ANDROID_HOME="${SDK:-/opt/android-sdk}" ANDROID_SDK_ROOT="${SDK:-/opt/android-sdk}"; SDK=$ANDROID_HOME
TOOL=$(ls -d "$HOME"/actions-runner*/_work/_tool 2>/dev/null | head -1 || true)
if [ -n "$TOOL" ]; then
  n=$(ls -d "$TOOL"/node/22*/x64 2>/dev/null | sort -V | tail -1); [ -n "$n" ] && export PATH="$n/bin:$PATH"
  j=$(ls -d "$TOOL"/Java_Temurin-Hotspot_jdk/21*/x64 2>/dev/null | sort -V | tail -1); [ -n "$j" ] && export JAVA_HOME="$j" PATH="$j/bin:$PATH"
fi
export PATH="$SDK/cmdline-tools/latest/bin:$SDK/emulator:$SDK/platform-tools:$PATH"
for t in node npm java adb emulator avdmanager; do command -v $t >/dev/null || { echo "$t 를 못 찾았어요"; exit 1; }; done
[ -d "$EV/ref-합성" ] && [ -d "$EV/ref-실물" ] || { echo "참조 결과 폴더가 없어요: $EV/ref-합성 · ref-실물"; exit 1; }
LOG="$ROOT/build/ocr-eval"; mkdir -p "$LOG"

stop_emu() { adb emu kill >/dev/null 2>&1 || true; [ -n "${EMU_PID:-}" ] && kill "$EMU_PID" 2>/dev/null || true; }
trap stop_emu EXIT

echo "1/5 앱 빌드(ocreval, 몇 분)"
(cd "$ROOT/apps/mobile/web" && npm ci --no-audit --no-fund >/dev/null && npx vite build >/dev/null && npx cap sync android >/dev/null)
(cd "$ROOT/apps/mobile/android" && ./gradlew --no-daemon -q assembleOcreval)
APK="$ROOT/apps/mobile/android/app/build/outputs/apk/ocreval/app-ocreval.apk"

echo "2/5 에뮬레이터 켜기($ANDROID_SERIAL, 창 없이)"
IMG="system-images;android-34;google_apis;x86_64"
[ -d "$SDK/system-images/android-34/google_apis/x86_64" ] || (yes 2>/dev/null | sdkmanager --install "$IMG" >/dev/null) || true
echo no | avdmanager create avd -n ocr_eval -k "$IMG" -d pixel >/dev/null 2>&1 || true
# 앞 실행(Ctrl+C 등)에서 남은 OCR 에뮬레이터·잠금을 치운다(두 폰 시험 에뮬레이터는 건드리지 않음)
adb emu kill >/dev/null 2>&1 || true
pkill -f "qemu.*-avd ocr_eval" 2>/dev/null || true
sleep 2
rm -f "$HOME/.android/avd/ocr_eval.avd/"*.lock 2>/dev/null || true
rm -rf "$HOME/.android/avd/ocr_eval.avd/"*.lock.d 2>/dev/null || true
nohup emulator -avd ocr_eval -port $PORT -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim -no-snapshot \
  -timezone Asia/Seoul -memory 3072 >"$LOG/emulator.log" 2>&1 &
EMU_PID=$!
# 켜질 때까지 최대 6분. 에뮬레이터가 먼저 죽거나 시간이 넘으면 기록 끝을 보여 주고 멈춘다
booted=
for i in $(seq 1 120); do
  kill -0 $EMU_PID 2>/dev/null || { echo "에뮬레이터가 켜지다 꺼졌어요. 기록:"; tail -15 "$LOG/emulator.log"; exit 1; }
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && { booted=1; break; }
  printf '\r켜지는 중 %s초' $((i * 3)); sleep 3
done
echo
[ -n "$booted" ] || { echo "6분 안에 안 켜졌어요. 기록:"; tail -15 "$LOG/emulator.log"; exit 1; }

echo "3/5 설치"
adb install -r -t "$APK" >/dev/null

TODAY=$(date +%F)
echo "4/5 읽기·해석 (합성 200장, 실물)"
bash "$ROOT/scripts/ocr_eval/run.sh" "$EV/run-$VER-합성" "$WORK/OCR/DANA_OCR_Test_Package_v1/images"
bash "$ROOT/scripts/ocr_eval/run.sh" "$EV/run-$VER-실물" "$WORK/OCR/약봉투" "$WORK/OCR/처방전"

echo "5/5 채점 (읽기 조합별: 1 원본 · 2 잘라 키우기 · 3 대비)"
for s in 합성 실물; do
  NODE_NO_WARNINGS=1 node --experimental-strip-types "$ROOT/scripts/ocr_eval/score.mts" "$EV/ref-$s" "$EV/run-$VER-$s/app" "$EV/run-$VER-$s/score"
  for ps in 1 1,2 1,3 1,2,3; do
    R="$EV/run-$VER-$s/p${ps//,/}"
    NODE_NO_WARNINGS=1 node --experimental-strip-types "$ROOT/scripts/ocr_eval/parse.mts" "$EV/run-$VER-$s/lines" "$R/app" "$TODAY" --passes $ps >/dev/null
    printf '%s 읽기 %-6s ' "$s" "$ps"
    NODE_NO_WARNINGS=1 node --experimental-strip-types "$ROOT/scripts/ocr_eval/score.mts" "$EV/ref-$s" "$R/app" "$R/score"
  done
done
echo "끝. 결과: $EV/run-$VER-*/score/report.md — 클로이에게 '끝났어'라고 알려 주세요"
