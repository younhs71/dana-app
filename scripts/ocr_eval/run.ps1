# 다나 OCR 시험: 사진 폴더 → 에뮬레이터(ocreval 빌드) → 줄 결과 → 앱 해석 결과
#   pwsh scripts/ocr_eval/run.ps1 -Photos <사진 폴더>[,<폴더2>…] -Out <결과 폴더> [-Serial emulator-5554]
# 사진은 하위 폴더까지 찾아 이름만으로 넣는다(이름이 겹치면 멈춤). 끝나면 에뮬레이터의 사진·결과를 지운다.
param(
  [Parameter(Mandatory = $true)][string[]]$Photos,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Serial = "",
  [string]$Today = (Get-Date -Format "yyyy-MM-dd"),
  [int]$TimeoutMin = 90
)
$ErrorActionPreference = "Stop"
$pkg = "com.yoonmaru.dana"
$dir = "/sdcard/Android/data/$pkg/files/dana-ocr"
$adbArgs = @(); if ($Serial) { $adbArgs = @("-s", $Serial) }
function Adb { & adb @adbArgs @args; if ($LASTEXITCODE -ne 0) { throw "adb $args 실패" } }

$files = Get-ChildItem -Path $Photos -Recurse -File | Where-Object { $_.Extension -match '^\.(jpe?g|png|webp|heic)$' }
if ($files.Count -eq 0) { throw "사진이 없습니다: $Photos" }
$dup = $files | Group-Object Name | Where-Object Count -gt 1
if ($dup) { throw "이름이 겹치는 사진: $($dup.Name -join ', ')" }
if (-not ((& adb @adbArgs shell pm path $pkg) -match "package:")) { throw "ocreval 빌드가 깔려 있지 않습니다(README 참고)" }

Adb shell rm -rf "$dir/in" "$dir/out"
Adb shell mkdir -p "$dir/in"
$i = 0
foreach ($f in $files) { $i++; Write-Progress -Activity "사진 넣기" -Status "$i/$($files.Count)" -PercentComplete (100 * $i / $files.Count); Adb push $f.FullName "$dir/in/$($f.Name)" | Out-Null }
Write-Host "사진 $($files.Count)장 넣음. 읽기 시작"
Adb shell am force-stop $pkg
Adb shell am start -n "$pkg/.ocreval.OcrEvalActivity" | Out-Null

$deadline = (Get-Date).AddMinutes($TimeoutMin)
while ($true) {
  Start-Sleep -Seconds 5
  $done = & adb @adbArgs shell "test -f $dir/out/_done.json && echo y"
  $n = (& adb @adbArgs shell "ls $dir/out 2>/dev/null | grep -c lines.json").Trim()
  Write-Progress -Activity "읽는 중" -Status "$n/$($files.Count)" -PercentComplete ([math]::Min(100, 100 * [int]$n / $files.Count))
  if ($done -match "y") { break }
  if ((Get-Date) -gt $deadline) { throw "시간 초과($TimeoutMin분). 다시 돌리면 이어 읽습니다" }
}
$lines = Join-Path $Out "lines"
New-Item -ItemType Directory -Force -Path $lines | Out-Null
$tmp = Join-Path $Out "_pull"
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
Adb pull "$dir/out" $tmp | Out-Null
Get-ChildItem -Path $tmp -Recurse -File | Move-Item -Destination $lines -Force
Remove-Item -Recurse -Force $tmp
Adb shell rm -rf "$dir/in" "$dir/out"
Write-Host "에뮬레이터의 사진·결과를 지웠습니다"
Get-Content (Join-Path $lines "_done.json")

$root = Resolve-Path (Join-Path $PSScriptRoot "../..")
& node --experimental-strip-types (Join-Path $root "scripts/ocr_eval/parse.mts") $lines (Join-Path $Out "app") $Today
