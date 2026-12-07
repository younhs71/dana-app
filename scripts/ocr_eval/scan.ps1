# 다나 OCR 시험: 문서 스캐너로 찍기 → 노트북으로 가져와 읽기(시험 앱 ocreval, 폰 안 처리)
#   scan-device-compare.cmd 를 두 번 누르면: 시험 앱 설치 → 폰에 스캐너가 열림 → 종이를 한 장씩 찍고 다 찍으면 뒤로 가기
#   → 이 창에서 Enter → 사진을 OCR\device_compare\SCAN 으로 가져와 run.ps1로 읽기(결과 run-v0.9-scan)
param([string]$Ver = "v0.9")
$ErrorActionPreference = "Stop"
$kit = $PSScriptRoot
$work = Resolve-Path (Join-Path $kit "..\..")
$pkg = "com.yoonmaru.dana.ocreval"
$apk = Join-Path $kit "app-ocreval.apk"
$dest = Join-Path $work "OCR\device_compare\SCAN"
$out = Join-Path $work "다나OCR검증\run-$Ver-scan"
$adb = (Get-Command adb -ErrorAction SilentlyContinue).Source
foreach ($c in @("$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe", "C:\platform-tools\adb.exe", (Join-Path $kit "platform-tools\adb.exe"))) {
  if (-not $adb -and (Test-Path $c)) { $adb = $c }
}
if (-not $adb) { throw "adb를 못 찾았습니다. Android SDK Platform-Tools(Windows)를 C:\platform-tools 에 풀어 주세요" }
$serial = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match "\tdevice$" } | ForEach-Object { ($_ -split "\t")[0] })[0]
if (-not $serial) { & $adb devices; throw "연결된 기기가 없습니다(폰: USB 디버깅 켜기·'허용' 누르기)" }
$a = @("-s", $serial)
Write-Host "기기: $(& $adb @a shell getprop ro.product.model) ($serial)"
Write-Host "시험 앱 설치"
$ErrorActionPreference = "Continue"
$r = (& $adb @a install -r -t $apk 2>&1) -join " "
if ($r -match "INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match") {
  Write-Host "서명이 다른 이전 시험 앱을 지우고 다시 설치합니다(다나 앱은 건드리지 않음)"
  & $adb @a uninstall $pkg | Out-Null
  $r = (& $adb @a install -t $apk 2>&1) -join " "
}
$ErrorActionPreference = "Stop"
if ($r -notmatch "Success") { throw "시험 앱을 설치하지 못했습니다: $r" }

& $adb @a shell am force-stop $pkg
& $adb @a shell am start -n "$pkg/com.yoonmaru.dana.ocreval.OcrEvalActivity" --ez scan true | Out-Null
Write-Host ""
Write-Host "폰에 문서 스캐너가 열렸습니다. 약봉투·처방전을 한 장씩 찍어 주세요(찍고 '완료' → 다음 장이 열림)."
Write-Host "다 찍었으면 스캐너에서 뒤로 가기(취소) → 폰에 '스캔 끝'이 보이면 이 창에서 Enter"
Read-Host "Enter" | Out-Null

$ErrorActionPreference = "Continue"
$done = (& $adb @a shell run-as $pkg cat files/dana-ocr/scan/_done.json 2>&1) -join ""
$ErrorActionPreference = "Stop"
if ($done -notmatch '"photos":(\d+)') { throw "폰에 스캔 결과가 없습니다: $done" }
Write-Host "스캔 $($Matches[1])장 가져오기"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$tmp = Join-Path $env:TEMP "dana-scan"
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
cmd /c "`"$adb`" -s $serial exec-out run-as $pkg tar -cf - -C files/dana-ocr scan > `"$tmp\scan.tar`""
tar -xf "$tmp\scan.tar" -C $tmp
Get-ChildItem -Path (Join-Path $tmp "scan") -Filter *.jpg | Move-Item -Destination $dest -Force
Remove-Item -Recurse -Force $tmp
& $adb @a shell run-as $pkg rm -rf files/dana-ocr/scan
Write-Host "가져옴: $dest"

& (Join-Path $kit "run.ps1") -Photos $dest -Out $out
Write-Host "끝. 클로이에게 알려 주세요"
