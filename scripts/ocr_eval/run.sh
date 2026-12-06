#!/usr/bin/env bash
# 다나 OCR 시험(bash판, run.ps1과 같음): 사진 → 에뮬레이터(ocreval 빌드) → 줄 결과 → 앱 해석 결과
#   bash scripts/ocr_eval/run.sh <결과 폴더> <사진 폴더> [사진 폴더2 …]   (ANDROID_SERIAL로 기기 지정, TODAY로 오늘)
# 사진은 앱 내부 저장소(files/dana-ocr)에 run-as로 넣고 뺀다(ocreval은 디버그 빌드라 됨).
# 안드로이드 11+에서는 adb가 Android/data에 넣은 파일을 앱이 못 본다.
set -euo pipefail
out=${1:?결과 폴더}; shift
[ $# -gt 0 ] || { echo "사진 폴더를 주세요" >&2; exit 1; }
today=${TODAY:-$(date +%F)}
pkg=com.yoonmaru.dana.ocreval
# 실제 폰(USB)은 윈도우 adb.exe로: ADB=…/adb.exe (wsl.sh PHONE=1이 찾아 준다)
adb() { "${ADB:-$(command -v adb)}" ${ANDROID_SERIAL:+-s "$ANDROID_SERIAL"} "$@"; }
dir=files/dana-ocr
here=$(cd "$(dirname "$0")" && pwd)
as() { adb shell run-as $pkg "$@"; }

mapfile -d '' files < <(find "$@" -type f -regextype posix-extended -iregex '.*\.(jpe?g|png|webp|heic)$' -print0)
[ ${#files[@]} -gt 0 ] || { echo "사진이 없습니다: $*" >&2; exit 1; }
dup=$(printf '%s\n' "${files[@]##*/}" | sort | uniq -d)
[ -z "$dup" ] || { echo "이름이 겹치는 사진: $dup" >&2; exit 1; }
for f in "${files[@]}"; do case ${f##*/} in *"'"* | *" "*) echo "이름에 따옴표·빈칸이 있는 사진: $f" >&2; exit 1 ;; esac; done
adb shell pm path $pkg | grep -q package: || { echo "ocreval 빌드가 깔려 있지 않습니다" >&2; exit 1; }
as ls >/dev/null 2>&1 || { echo "run-as가 안 됩니다(ocreval 빌드인지 확인)" >&2; exit 1; }

adb shell am force-stop $pkg
as rm -rf $dir
as mkdir -p $dir/in $dir/out
push() { adb exec-in "run-as $pkg sh -c 'cat > $dir/in/${1##*/}'" <"$1"; }  # 기기 셸이 한 줄로 받으므로 따옴표째
i=0
for f in "${files[@]}"; do
  i=$((i + 1)); printf '\r사진 넣는 중 %s/%s' $i ${#files[@]}
  push "$f"
done
echo
# 이름·크기를 하나하나 대조해 빠지거나 덜 쓰인 사진만 다시 넣는다(adb가 가끔 한 장을 놓침)
for try in 1 2 3 4; do
  sleep ${OCR_VERIFY_SLEEP:-2}
  have=$(as ls -l $dir/in | tr -d '\r' | awk 'NF>=8 {print $NF" "$5}')
  miss=()
  for f in "${files[@]}"; do
    sz=$(stat -c %s "$f")
    grep -qxF "${f##*/} $sz" <<<"$have" || miss+=("$f")
  done
  [ ${#miss[@]} -eq 0 ] || [ $try = 4 ] && break
  echo "빠지거나 덜 들어간 사진 ${#miss[@]}장 다시 넣기($try/3)"
  for f in "${miss[@]}"; do push "$f"; done
done
[ ${#miss[@]} -eq 0 ] || { echo "사진 ${#miss[@]}장을 끝내 못 넣었습니다: ${miss[*]##*/}" >&2; exit 1; }
echo "사진 ${#files[@]}장 넣음. 읽기 시작"
adb shell am start -n "$pkg/com.yoonmaru.dana.ocreval.OcrEvalActivity" >/dev/null
for _ in $(seq 1 1080); do
  sleep ${OCR_POLL_SLEEP:-5}
  n=$(as ls $dir/out 2>/dev/null | tr -d '\r' | grep -c lines.json || true)
  printf '\r읽는 중 %s/%s' "$n" "${#files[@]}"
  as test -f $dir/out/_done.json && break
done
echo
mkdir -p "$out/lines"
tmp=$(mktemp -d)
adb exec-out run-as $pkg tar -cf - -C $dir out >"$tmp/out.tar"
tar -xf "$tmp/out.tar" -C "$tmp"
find "$tmp/out" -type f -exec mv -f {} "$out/lines/" \;
rm -rf "$tmp"
as rm -rf $dir
echo "기기의 사진·결과를 지웠습니다"
cat "$out/lines/_done.json"; echo
grep -q "\"photos\":${#files[@]}," "$out/lines/_done.json" || { echo "앱이 읽은 사진 수가 다릅니다" >&2; exit 1; }
NODE_NO_WARNINGS=1 node --experimental-strip-types "$here/parse.mts" "$out/lines" "$out/app" "$today"
