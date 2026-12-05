# 다나 화면 보며 시험용 윈도 안드로이드 에뮬레이터 (데스크탑 윈도 11)
#
#   설치(한 번):  powershell -ExecutionPolicy Bypass -File <이 파일> -Install
#   실행:         powershell -ExecutionPolicy Bypass -File <이 파일> -Run
#   끄기:         powershell -ExecutionPolicy Bypass -File <이 파일> -Stop
#
# - 에뮬레이터 2대: 하늘이 폰(dana_kid_w, 포트 5570) · 엄마 폰(dana_mom_w, 포트 5572).
#   WSL 쪽 자동 시험(5554·5556)·화면 시험(5558·5560)과 겹치지 않게 한다.
# - 앱(APK)과 시험 서버는 WSL에서 `bash scripts/two_phone/desk.sh win`이 만든다(서버 8100).
#   윈도 에뮬레이터 안의 10.0.2.2 = 윈도 localhost → WSL 8100(WSL localhost 전달).
# - 실제 가족 서버·데이터는 쓰지 않는다.
param([switch]$Install, [switch]$Run, [switch]$Stop, [switch]$Reset, [string]$Distro = 'Ubuntu-24.04')
$ErrorActionPreference = 'Stop'
$Sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$Img = 'system-images;android-34;google_apis;x86_64'
# .bat 도구(sdkmanager·avdmanager)에 넘길 때 cmd가 ';'로 끊지 않게 따옴표로 감싼다
$ImgArg = '"' + $Img + '"'
$Pkg = 'com.yoonmaru.dana'
$Phones = @(@{ Name = 'dana_kid_w'; Port = 5570; Who = '하늘이 폰' }, @{ Name = 'dana_mom_w'; Port = 5572; Who = '엄마 폰' })
$Adb = Join-Path $Sdk 'platform-tools\adb.exe'
$Emu = Join-Path $Sdk 'emulator\emulator.exe'
# 가상 폰 폴더를 한 곳으로 고정(HOME 환경 변수가 따로 잡힌 PC에서 avdmanager와 emulator가 서로 다른 곳을 보는 문제)
$env:ANDROID_AVD_HOME = Join-Path $env:USERPROFILE '.android\avd'
$env:ANDROID_SDK_ROOT = $Sdk
$env:ANDROID_HOME = $Sdk
New-Item -ItemType Directory -Force -Path $env:ANDROID_AVD_HOME | Out-Null
function Say($t) { Write-Host "`n== $t" -ForegroundColor Cyan }

function Find-Java {
  $j = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -Filter 'jdk-21*' -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
  if ($j) { $env:JAVA_HOME = $j.FullName; $env:Path = "$($j.FullName)\bin;$env:Path"; return $true }
  return [bool](Get-Command java -ErrorAction SilentlyContinue)
}

if ($Install) {
  Say '1/5 자바(JDK 21)'
  if (-not (Find-Java)) {
    winget install --id EclipseAdoptium.Temurin.21.JDK -e --silent --accept-source-agreements --accept-package-agreements
    if (-not (Find-Java)) { throw 'JDK 21 설치를 확인하지 못했어요. 창을 닫고 다시 열어 -Install을 한 번 더 실행해 주세요.' }
  }
  java -version

  Say '2/5 안드로이드 명령줄 도구'
  $Tools = Join-Path $Sdk 'cmdline-tools\latest\bin\sdkmanager.bat'
  if (-not (Test-Path $Tools)) {
    New-Item -ItemType Directory -Force -Path $Sdk | Out-Null
    $xml = (Invoke-WebRequest -UseBasicParsing 'https://dl.google.com/android/repository/repository2-3.xml').Content
    $zip = ([regex]::Matches($xml, 'commandlinetools-win-\d+_latest\.zip') | ForEach-Object Value | Sort-Object { [int]($_ -replace '\D', '') } | Select-Object -Last 1)
    if (-not $zip) { $zip = 'commandlinetools-win-16111833_latest.zip' }
    $tmp = Join-Path $env:TEMP $zip
    Invoke-WebRequest -UseBasicParsing "https://dl.google.com/android/repository/$zip" -OutFile $tmp
    $ex = Join-Path $env:TEMP 'dana-cmdline'
    Remove-Item $ex -Recurse -Force -ErrorAction SilentlyContinue
    Expand-Archive $tmp $ex
    New-Item -ItemType Directory -Force -Path (Join-Path $Sdk 'cmdline-tools') | Out-Null
    Move-Item (Join-Path $ex 'cmdline-tools') (Join-Path $Sdk 'cmdline-tools\latest')
    Remove-Item $tmp, $ex -Recurse -Force -ErrorAction SilentlyContinue
  }

  Say '3/5 에뮬레이터 · 시스템 이미지(몇 분)'
  $y = ("y`n" * 30)
  $y | & $Tools --sdk_root=$Sdk --licenses | Out-Null
  & $Tools --sdk_root=$Sdk 'platform-tools' 'emulator' $ImgArg | Select-Object -Last 3
  if (-not (Test-Path (Join-Path $Sdk 'system-images\android-34\google_apis\x86_64'))) { throw "시스템 이미지 설치를 확인하지 못했어요(위 글을 클로이에게 보내 주세요)" }

  Say '4/5 가상 폰 2대'
  $avd = Join-Path $Sdk 'cmdline-tools\latest\bin\avdmanager.bat'
  foreach ($p in $Phones) {
    'no' | & $avd create avd -f -n $p.Name -k $ImgArg -d pixel | Select-Object -Last 1
    Write-Host "  $($p.Name) ($($p.Who))"
  }
  Write-Host '만든 가상 폰:'; & $Emu -list-avds

  Say '5/5 가속(하이퍼바이저) 확인'
  & $Emu -accel-check
  Write-Host "`n'WHPX(...) is installed and usable'이 보이면 준비 끝이에요."
  Write-Host "안 보이면 관리자 PowerShell에서: Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform  (그 뒤 다시 시작)"
}

if ($Run) {
  Say '시험 서버 확인(127.0.0.1:8100)'
  try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8100/healthz -TimeoutSec 5 | Out-Null; Write-Host '  시험 서버 OK' }
  catch {
    Write-Host '  에뮬레이터가 시험 서버에 닿지 못해요. 순서대로 해 주세요:' -ForegroundColor Yellow
    Write-Host '  1) WSL에서: cd ~/dana-app && bash scripts/two_phone/desk.sh win'
    Write-Host '  2) 그래도 안 되면 관리자 PowerShell에서(WSL 주소는 다시 켤 때마다 바뀜):'
    Write-Host '     netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=8100'
    Write-Host "     `$ip = (wsl -d $Distro -- hostname -I).Trim().Split(' ')[0]; netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=8100 connectaddress=`$ip connectport=8100"
    throw '시험 서버에 닿지 못함'
  }
  Say '에뮬레이터 2대 켜기(창이 떠요)'
  $have = & $Emu -list-avds
  foreach ($p in $Phones) { if ($have -notcontains $p.Name) { throw "가상 폰 $($p.Name)이 없어요. 먼저 -Install 을 실행해 주세요." } }
  $ErrorActionPreference = 'Continue'   # 켜지는 동안 adb가 잠깐 오류를 내도 기다린다
  $running = (& $Adb devices 2>&1) -join "`n"
  foreach ($p in $Phones) {
    if ($running -match "emulator-$($p.Port)") { Write-Host "  $($p.Who): 이미 켜져 있음"; continue }
    $log = Join-Path $env:TEMP "dana-emu-$($p.Name).log"
    $proc = Start-Process -FilePath $Emu -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err" `
      -ArgumentList @('-avd', $p.Name, '-port', $p.Port, '-gpu', 'host', '-no-snapshot-save', '-no-boot-anim', '-no-metrics', '-timezone', 'Asia/Seoul', '-memory', '2048')
    Start-Sleep 8
    if ($proc.HasExited) { Get-Content $log, "$log.err" -ErrorAction SilentlyContinue | Select-Object -Last 15; throw "$($p.Who) 에뮬레이터가 바로 꺼졌어요(위 글을 클로이에게 보내 주세요)" }
  }
  foreach ($p in $Phones) {
    $s = "emulator-$($p.Port)"
    $ok = $false
    for ($i = 0; $i -lt 120; $i++) {
      try { if ((& $Adb -s $s shell getprop sys.boot_completed 2>&1) -match '^1') { $ok = $true; break } } catch { }
      Start-Sleep 3
    }
    if (-not $ok) { throw "$($p.Who)가 6분 안에 다 켜지지 않았어요" }
    Write-Host "  $($p.Who): 켜짐"
  }
  $ErrorActionPreference = 'Stop'
  Say '시험 앱 설치'
  $wslRoot = "\\wsl.localhost\$Distro"
  $wslHome = (wsl -d $Distro -- bash -lc 'echo $HOME').Trim()
  $apk = $wslRoot + ($wslHome + '/dana-app/apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk').Replace('/', '\')
  if (-not (Test-Path $apk)) { throw "APK가 없어요: $apk  WSL에서 먼저 bash scripts/two_phone/desk.sh win 을 실행해 주세요." }
  $local = Join-Path $env:TEMP 'dana-test.apk'
  Copy-Item $apk $local -Force
  foreach ($p in $Phones) {
    $s = "emulator-$($p.Port)"
    & $Adb -s $s install -r -t $local | Select-Object -Last 1
    & $Adb -s $s shell pm grant $Pkg android.permission.POST_NOTIFICATIONS 2>$null
    & $Adb -s $s shell monkey -p $Pkg -c android.intent.category.LAUNCHER 1 | Out-Null
  }
  Write-Host "`n준비 끝. 5570 = 하늘이 폰, 5572 = 엄마 폰. 두 창을 겹치지 않게 놓고 클로이에게 '준비됐어'라고 알려 주세요."
}

if ($Reset) {
  # 페르소나를 바꿀 때: 두 폰의 다나 앱 데이터를 지우고 새로 켠다(시험 서버 DB는 desk.sh win 을 다시 실행해 비움)
  foreach ($p in $Phones) {
    $s = "emulator-$($p.Port)"
    & $Adb -s $s shell pm clear $Pkg | Out-Null
    & $Adb -s $s shell pm grant $Pkg android.permission.POST_NOTIFICATIONS 2>$null
    & $Adb -s $s shell monkey -p $Pkg -c android.intent.category.LAUNCHER 1 | Out-Null
    Write-Host "  $($p.Who): 앱 데이터 지우고 새로 켬"
  }
}

if ($Stop) {
  $ErrorActionPreference = 'Continue'   # 이미 꺼진 폰이 있어도 나머지를 끈다
  foreach ($p in $Phones) { try { & $Adb -s "emulator-$($p.Port)" emu kill 2>&1 | Out-Null } catch { } }
  Write-Host '에뮬레이터를 껐어요. WSL 시험 서버는: bash scripts/two_phone/desk.sh stop'
}

if (-not ($Install -or $Run -or $Stop)) { Write-Host '사용법: -Install (한 번) → -Run → (페르소나 바꿀 때 -Reset) → -Stop' }
