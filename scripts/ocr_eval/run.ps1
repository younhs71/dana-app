# 다나 OCR 시험: 사진 폴더 → 에뮬레이터·실제 폰(ocreval 빌드) → 줄 결과 → 앱 해석 결과
#   powershell -File run.ps1 -Photos <사진 폴더>[,<폴더2>…] -Out <결과 폴더> [-Serial 기기] [-Apk app-ocreval.apk]
# -Apk를 주면 먼저 설치한다. adb는 PATH·%LOCALAPPDATA%\Android\Sdk·C:\platform-tools·이 스크립트 옆에서 찾는다.
# node가 없으면 줄 결과(lines)까지만 만든다(해석·채점은 데스크탑에서). 노트북 꾸러미: 실행.cmd
# 사진은 앱 내부 저장소(files/dana-ocr)에 run-as로 넣고 뺀다(ocreval은 디버그 빌드라 됨).
# -Skip: 이 정규식에 맞는 이름의 사진은 넣지 않는다(예: 이미 잰 합성 사진 '^DANA_').
# -Resume: 폰 연결이 끊겨 멈췄을 때. 폰에 이미 넣은 사진과 읽은 결과를 지우지 않고 이어 읽는다(앱이 읽은 사진은 건너뜀).
# 읽는 중에 USB가 잠깐 끊기면 지우지 않고 다시 연결되기를 기다린다(최대 10분).
# 안드로이드 11+에서는 adb가 Android/data에 넣은 파일을 앱이 못 본다. WSL에서는 wsl.sh가 더 간단하다.
param(
  [Parameter(Mandatory = $true)][string[]]$Photos,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Serial = "",
  [string]$Today = (Get-Date -Format "yyyy-MM-dd"),
  [int]$TimeoutMin = 90,
  [string]$Apk = "",
  [switch]$Resume,
  [string]$Skip = ""
)
$ErrorActionPreference = "Stop"
$pkg = "com.yoonmaru.dana.ocreval"
$dir = "files/dana-ocr"
$adb = (Get-Command adb -ErrorAction SilentlyContinue).Source
foreach ($c in @("$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe", "C:\platform-tools\adb.exe", (Join-Path $PSScriptRoot "platform-tools\adb.exe"))) {
  if (-not $adb -and (Test-Path $c)) { $adb = $c }
}
if (-not $adb) { throw "adb를 못 찾았습니다. Android SDK Platform-Tools(Windows)를 C:\platform-tools 에 풀어 주세요" }
if (-not $Serial) {
  $Serial = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match "\tdevice$" } | ForEach-Object { ($_ -split "\t")[0] } | Select-Object -First 1)[0]
  if (-not $Serial) { & $adb devices; throw "연결된 기기가 없습니다(폰: USB 디버깅 켜기·'허용' 누르기)" }
}
$adbArgs = @("-s", $Serial); $s = "-s $Serial "
Write-Host "기기: $(& $adb @adbArgs shell getprop ro.product.model) ($Serial)"
function As { & $adb @adbArgs shell run-as $pkg @args }
function Online { @(& $adb devices 2>$null | Where-Object { $_ -match "^$([regex]::Escape($Serial))\tdevice$" }).Count -gt 0 }
function WaitOnline {
  if (Online) { return }
  Write-Host "폰 연결이 끊겼습니다. USB를 다시 꽂고(폰에서 '허용') 기다려 주세요. 폰의 읽기는 계속됩니다"
  $until = (Get-Date).AddMinutes(10)
  while (-not (Online)) {
    if ((Get-Date) -gt $until) { throw "10분 동안 폰이 다시 연결되지 않았습니다. 연결한 뒤 '이어읽기.cmd'를 누르세요" }
    Start-Sleep -Seconds 5
  }
  Write-Host "다시 연결됨"
}
function Running { [bool](& $adb @adbArgs shell pidof $pkg 2>$null) }
if ($Resume) { $Apk = "" }
if ($Apk) {
  Write-Host "시험 앱 설치"
  $ErrorActionPreference = "Continue"
  $r = (& $adb @adbArgs install -r -t $Apk 2>&1) -join " "
  # 다른 컴퓨터에서 만든 시험 앱(서명 다름)이 깔려 있으면 덮어쓰지 못한다 → 시험 앱만 지우고 다시(다나 앱은 그대로)
  if ($r -match "INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match") {
    Write-Host "서명이 다른 이전 시험 앱을 지우고 다시 설치합니다(다나 앱은 건드리지 않음)"
    & $adb @adbArgs uninstall $pkg | Out-Null
    $r = (& $adb @adbArgs install -t $Apk 2>&1) -join " "
  }
  $ErrorActionPreference = "Stop"
  if ($r -notmatch "Success") { throw "시험 앱을 설치하지 못했습니다: $r" }
}

$files = Get-ChildItem -Path $Photos -Recurse -File | Where-Object { $_.Extension -match '^\.(jpe?g|png|webp|heic)$' -and -not ($Skip -and $_.Name -match $Skip) } | Sort-Object FullName
if ($files.Count -eq 0) { throw "사진이 없습니다: $Photos" }
$dup = $files | Group-Object Name | Where-Object Count -gt 1
if ($dup) { throw "이름이 겹치는 사진: $($dup.Name -join ', ')" }
# 폰에는 영문 번호 이름(p0001.jpg …)으로 넣는다. 한글 이름은 cmd를 거치며 깨진다. 결과를 받을 때 원래 이름으로 되돌린다
$remote = @{}; $orig = @{}; $k = 0
foreach ($f in $files) { $k++; $r = "p{0:D4}{1}" -f $k, $f.Extension.ToLower(); $remote[$f.FullName] = $r; $orig[$r] = $f.Name }
if (-not ((& $adb @adbArgs shell pm path $pkg) -match "package:")) { throw "ocreval 빌드가 깔려 있지 않습니다(README 참고)" }

function InHave {
  $h = @{}
  $ErrorActionPreference = "Continue"
  foreach ($l in (As ls -l "$dir/in" 2>$null)) {
    $p = ($l -replace "`r", "") -split '\s+'
    if ($p.Count -ge 8) { $h[$p[-1]] = [long]$p[4] }
  }
  $ErrorActionPreference = "Stop"
  $h
}
$cont = $false
if ($Resume) {
  # 장수가 아니라 이름·크기를 하나하나 맞춰 본다(이름이 깨진 채 들어간 사진이 있으면 처음부터)
  $h = InHave
  $cont = ($h.Count -eq $files.Count) -and -not ($files | Where-Object { $h[$remote[$_.FullName]] -ne $_.Length })
}
if ($cont) {
  Write-Host "이어 읽기: 폰에 사진 $($files.Count)장이 그대로 있습니다"
} else {
if ($Resume) { Write-Host "이어 읽을 사진이 폰에 없거나 수가 달라 처음부터 넣습니다" }
& $adb @adbArgs shell am force-stop $pkg
As rm -rf $dir
As mkdir -p "$dir/in" "$dir/out"
function Push($f) {
  # cmd의 < 는 바이트 그대로 넘긴다(PowerShell 파이프는 바이너리를 망가뜨림)
  cmd /c "`"$adb`" $s exec-in `"run-as $pkg sh -c 'cat > $dir/in/$($remote[$f.FullName])'`" < `"$($f.FullName)`""
}
$i = 0
foreach ($f in $files) {
  $i++; Write-Progress -Activity "사진 넣기" -Status "$i/$($files.Count)" -PercentComplete (100 * $i / $files.Count)
  Push $f
}
# 이름·크기를 하나하나 대조해 빠지거나 덜 쓰인 사진만 다시 넣는다(adb가 가끔 한 장을 놓침)
foreach ($try in 1..4) {
  Start-Sleep -Seconds 2
  $have = InHave
  $miss = @($files | Where-Object { $have[$remote[$_.FullName]] -ne $_.Length })
  if ($miss.Count -eq 0 -or $try -eq 4) { break }
  Write-Host "빠지거나 덜 들어간 사진 $($miss.Count)장 다시 넣기($try/3)"
  foreach ($f in $miss) { Push $f }
}
if ($miss.Count -gt 0) { throw "사진 $($miss.Count)장을 끝내 못 넣었습니다: $($miss.Name -join ', ')" }
Write-Host "사진 $($files.Count)장 넣음. 읽기 시작"
}
if (-not $cont -or -not (Running)) {
  & $adb @adbArgs shell am start -n "$pkg/com.yoonmaru.dana.ocreval.OcrEvalActivity" | Out-Null
}

$deadline = (Get-Date).AddMinutes($TimeoutMin)
# 기다리는 동안에는 adb 오류(연결 끊김)로 멈추지 않는다
$ErrorActionPreference = "Continue"
while ($true) {
  Start-Sleep -Seconds 5
  WaitOnline
  $n = @(As ls "$dir/out" 2>$null | Where-Object { $_ -match 'lines\.json' }).Count
  Write-Progress -Activity "읽는 중" -Status "$n/$($files.Count)" -PercentComplete ([math]::Min(100, 100 * $n / $files.Count))
  As test -f "$dir/out/_done.json" 2>$null; if ($LASTEXITCODE -eq 0) { break }
  if (-not (Running)) {
    if (-not (Online)) { continue }
    Write-Host "시험 앱이 멈춰 있어 다시 띄웁니다(읽은 사진은 건너뜀)"
    & $adb @adbArgs shell am start -n "$pkg/com.yoonmaru.dana.ocreval.OcrEvalActivity" | Out-Null
  }
  if ((Get-Date) -gt $deadline) { throw "시간 초과($TimeoutMin분). '이어읽기.cmd'를 누르면 이어 읽습니다" }
}
$ErrorActionPreference = "Stop"
WaitOnline
$lines = Join-Path $Out "lines"
New-Item -ItemType Directory -Force -Path $lines | Out-Null
$tmp = Join-Path $Out "_pull"
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
cmd /c "`"$adb`" $s exec-out run-as $pkg tar -cf - -C $dir out > `"$tmp\out.tar`""
tar -xf "$tmp\out.tar" -C $tmp
$utf8 = New-Object System.Text.UTF8Encoding $false
foreach ($g in (Get-ChildItem -Path (Join-Path $tmp "out") -File)) {
  $name = $g.Name
  if ($name -match '^(p\d{4}\.[a-z]+)\.lines\.json$' -and $orig.ContainsKey($Matches[1])) {
    $r = $Matches[1]; $o = $orig[$r]
    $t = [IO.File]::ReadAllText($g.FullName, $utf8).Replace("`"file`":`"$r`"", "`"file`":`"$o`"")
    [IO.File]::WriteAllText((Join-Path $lines "$o.lines.json"), $t, $utf8)
    Remove-Item $g.FullName
  } else {
    Move-Item $g.FullName -Destination $lines -Force
  }
}
Remove-Item -Recurse -Force $tmp
As rm -rf $dir
Write-Host "기기의 사진·결과를 지웠습니다"
$done = Get-Content (Join-Path $lines "_done.json") -Raw
Write-Host $done
if ($done -notmatch "`"photos`":$($files.Count),") { throw "앱이 읽은 사진 수가 다릅니다" }

$parse = Join-Path $PSScriptRoot "parse.mts"
if ((Get-Command node -ErrorAction SilentlyContinue) -and (Test-Path $parse)) {
  $env:NODE_NO_WARNINGS = "1"
  & node --experimental-strip-types $parse $lines (Join-Path $Out "app") $Today
} else {
  Write-Host "줄 결과까지 만들었습니다: $lines (해석·채점은 데스크탑에서)"
}
