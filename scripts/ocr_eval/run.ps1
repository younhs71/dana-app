# 다나 OCR 시험: 사진 폴더 → 에뮬레이터(ocreval 빌드) → 줄 결과 → 앱 해석 결과
#   pwsh scripts/ocr_eval/run.ps1 -Photos <사진 폴더>[,<폴더2>…] -Out <결과 폴더> [-Serial emulator-5554]
# 사진은 앱 내부 저장소(files/dana-ocr)에 run-as로 넣고 뺀다(ocreval은 디버그 빌드라 됨).
# 안드로이드 11+에서는 adb가 Android/data에 넣은 파일을 앱이 못 본다. WSL에서는 wsl.sh가 더 간단하다.
param(
  [Parameter(Mandatory = $true)][string[]]$Photos,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Serial = "",
  [string]$Today = (Get-Date -Format "yyyy-MM-dd"),
  [int]$TimeoutMin = 90
)
$ErrorActionPreference = "Stop"
$pkg = "com.yoonmaru.dana.ocreval"
$dir = "files/dana-ocr"
$s = ""; $adbArgs = @(); if ($Serial) { $adbArgs = @("-s", $Serial); $s = "-s $Serial " }
function As { & adb @adbArgs shell run-as $pkg @args }

$files = Get-ChildItem -Path $Photos -Recurse -File | Where-Object { $_.Extension -match '^\.(jpe?g|png|webp|heic)$' }
if ($files.Count -eq 0) { throw "사진이 없습니다: $Photos" }
$dup = $files | Group-Object Name | Where-Object Count -gt 1
if ($dup) { throw "이름이 겹치는 사진: $($dup.Name -join ', ')" }
$bad = $files | Where-Object { $_.Name -match "[' ]" }
if ($bad) { throw "이름에 따옴표·빈칸이 있는 사진: $($bad.Name -join ', ')" }
if (-not ((& adb @adbArgs shell pm path $pkg) -match "package:")) { throw "ocreval 빌드가 깔려 있지 않습니다(README 참고)" }

& adb @adbArgs shell am force-stop $pkg
As rm -rf $dir
As mkdir -p "$dir/in" "$dir/out"
function Push($f) {
  # cmd의 < 는 바이트 그대로 넘긴다(PowerShell 파이프는 바이너리를 망가뜨림)
  cmd /c "adb $s exec-in `"run-as $pkg sh -c 'cat > $dir/in/$($f.Name)'`" < `"$($f.FullName)`""
}
$i = 0
foreach ($f in $files) {
  $i++; Write-Progress -Activity "사진 넣기" -Status "$i/$($files.Count)" -PercentComplete (100 * $i / $files.Count)
  Push $f
}
# 이름·크기를 하나하나 대조해 빠지거나 덜 쓰인 사진만 다시 넣는다(adb가 가끔 한 장을 놓침)
foreach ($try in 1..4) {
  Start-Sleep -Seconds 2
  $have = @{}
  foreach ($l in (As ls -l "$dir/in")) {
    $p = ($l -replace "`r", "") -split '\s+'
    if ($p.Count -ge 8) { $have[$p[-1]] = [long]$p[4] }
  }
  $miss = @($files | Where-Object { $have[$_.Name] -ne $_.Length })
  if ($miss.Count -eq 0 -or $try -eq 4) { break }
  Write-Host "빠지거나 덜 들어간 사진 $($miss.Count)장 다시 넣기($try/3)"
  foreach ($f in $miss) { Push $f }
}
if ($miss.Count -gt 0) { throw "사진 $($miss.Count)장을 끝내 못 넣었습니다: $($miss.Name -join ', ')" }
Write-Host "사진 $($files.Count)장 넣음. 읽기 시작"
& adb @adbArgs shell am start -n "$pkg/com.yoonmaru.dana.ocreval.OcrEvalActivity" | Out-Null

$deadline = (Get-Date).AddMinutes($TimeoutMin)
while ($true) {
  Start-Sleep -Seconds 5
  $n = @(As ls "$dir/out" 2>$null | Where-Object { $_ -match 'lines\.json' }).Count
  Write-Progress -Activity "읽는 중" -Status "$n/$($files.Count)" -PercentComplete ([math]::Min(100, 100 * $n / $files.Count))
  As test -f "$dir/out/_done.json"; if ($LASTEXITCODE -eq 0) { break }
  if ((Get-Date) -gt $deadline) { throw "시간 초과($TimeoutMin분). 다시 돌리면 이어 읽습니다" }
}
$lines = Join-Path $Out "lines"
New-Item -ItemType Directory -Force -Path $lines | Out-Null
$tmp = Join-Path $Out "_pull"
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
cmd /c "adb $s exec-out run-as $pkg tar -cf - -C $dir out > `"$tmp\out.tar`""
tar -xf "$tmp\out.tar" -C $tmp
Get-ChildItem -Path (Join-Path $tmp "out") -File | Move-Item -Destination $lines -Force
Remove-Item -Recurse -Force $tmp
As rm -rf $dir
Write-Host "에뮬레이터의 사진·결과를 지웠습니다"
$done = Get-Content (Join-Path $lines "_done.json") -Raw
Write-Host $done
if ($done -notmatch "`"photos`":$($files.Count),") { throw "앱이 읽은 사진 수가 다릅니다" }

$root = Resolve-Path (Join-Path $PSScriptRoot "../..")
$env:NODE_NO_WARNINGS = "1"
& node --experimental-strip-types (Join-Path $root "scripts/ocr_eval/parse.mts") $lines (Join-Path $Out "app") $Today
