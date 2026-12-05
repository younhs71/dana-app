#!/usr/bin/env bash
# 다나 OCR 시험(bash판, run.ps1과 같음): 사진 → 에뮬레이터(ocreval 빌드) → 줄 결과 → 앱 해석 결과
#   bash scripts/ocr_eval/run.sh <결과 폴더> <사진 폴더> [사진 폴더2 …]   (ANDROID_SERIAL로 기기 지정, TODAY로 오늘)
set -euo pipefail
out=${1:?결과 폴더}; shift
[ $# -gt 0 ] || { echo "사진 폴더를 주세요" >&2; exit 1; }
today=${TODAY:-$(date +%F)}
pkg=com.yoonmaru.dana
dir=/sdcard/Android/data/$pkg/files/dana-ocr
here=$(cd "$(dirname "$0")" && pwd)

mapfile -d '' files < <(find "$@" -type f -regextype posix-extended -iregex '.*\.(jpe?g|png|webp|heic)$' -print0)
[ ${#files[@]} -gt 0 ] || { echo "사진이 없습니다: $*" >&2; exit 1; }
dup=$(printf '%s\n' "${files[@]##*/}" | sort | uniq -d)
[ -z "$dup" ] || { echo "이름이 겹치는 사진: $dup" >&2; exit 1; }
adb shell pm path $pkg | grep -q package: || { echo "ocreval 빌드가 깔려 있지 않습니다" >&2; exit 1; }

adb shell rm -rf "$dir/in" "$dir/out"
adb shell mkdir -p "$dir/in"
for f in "${files[@]}"; do adb push "$f" "$dir/in/${f##*/}" >/dev/null; done
echo "사진 ${#files[@]}장 넣음. 읽기 시작"
adb shell am force-stop $pkg
adb shell am start -n "$pkg/.ocreval.OcrEvalActivity" >/dev/null
for _ in $(seq 1 1080); do
  sleep 5
  n=$(adb shell "ls $dir/out 2>/dev/null | grep -c lines.json" | tr -d '\r' || true)
  printf '\r읽는 중 %s/%s' "$n" "${#files[@]}"
  adb shell "test -f $dir/out/_done.json" && break
done
echo
mkdir -p "$out/lines"
tmp=$(mktemp -d)
adb pull "$dir/out" "$tmp" >/dev/null
find "$tmp" -type f -exec mv -f {} "$out/lines/" \;
rm -rf "$tmp"
adb shell rm -rf "$dir/in" "$dir/out"
echo "에뮬레이터의 사진·결과를 지웠습니다"
cat "$out/lines/_done.json"; echo
NODE_NO_WARNINGS=1 node --experimental-strip-types "$here/parse.mts" "$out/lines" "$out/app" "$today"
