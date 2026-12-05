# 다온케어 자체 러너: 윈도 쪽 WSL2 설정 (Windows 11)
#
#   PowerShell에서 (예약 작업 등록이 "액세스 거부"되면 관리자 권한 PowerShell로 다시):
#   powershell -ExecutionPolicy Bypass -File .\wsl-keepalive.ps1 [-Distro Ubuntu-24.04] [-KeepAwake]
#
# 하는 일
#  1) %UserProfile%\.wslconfig 의 [wsl2]에 nestedVirtualization=true(에뮬레이터 KVM), vmIdleTimeout=-1 을 넣는다
#  2) 로그인할 때 WSL을 숨은 채 켜 두는 예약 작업 'DaonCare WSL keepalive'를 등록하고 바로 실행한다
#     (WSL은 창을 모두 닫으면 꺼지고, systemd 서비스만으로는 켜져 있지 않다)
#  3) -KeepAwake: 전원이 연결돼 있을 때 PC가 절전으로 들어가지 않게 한다(절전 중에는 러너도 멈춤)
# 지우기: Unregister-ScheduledTask -TaskName 'DaonCare WSL keepalive' -Confirm:$false
param(
  [string]$Distro = 'Ubuntu-24.04',
  [switch]$KeepAwake
)
$ErrorActionPreference = 'Stop'
$TaskName = 'DaonCare WSL keepalive'

# 설치된 배포판 확인 (wsl -l 출력은 UTF-16이라 NUL 문자를 지운다)
$installed = (wsl.exe -l -q) -replace "`0", '' | Where-Object { $_.Trim() -ne '' } | ForEach-Object { $_.Trim() }
if ($installed -notcontains $Distro) {
  Write-Host "WSL 배포판 '$Distro'이 없습니다. 설치된 것: $($installed -join ', ')"
  Write-Host "설치: wsl --install -d Ubuntu-24.04   또는  -Distro <이름> 으로 다시 실행"
  exit 1
}

# 1) .wslconfig
$cfg = Join-Path $env:USERPROFILE '.wslconfig'
$lines = @()
if (Test-Path $cfg) { $lines = @(Get-Content $cfg) }
$want = [ordered]@{ 'nestedVirtualization' = 'true'; 'vmIdleTimeout' = '-1' }
$idx = [Array]::FindIndex([string[]]$lines, [Predicate[string]]{ param($l) $l.Trim() -ieq '[wsl2]' })
if ($idx -lt 0) {
  $lines += ''
  $lines += '[wsl2]'
  $idx = $lines.Count - 1
}
$changed = $false
foreach ($k in $want.Keys) {
  $has = $lines | Where-Object { $_ -match "^\s*$k\s*=" }
  if (-not $has) {
    $before = $lines[0..$idx]
    $after = if ($idx + 1 -lt $lines.Count) { $lines[($idx + 1)..($lines.Count - 1)] } else { @() }
    $lines = @($before) + @("$k=$($want[$k])") + @($after)
    $changed = $true
  }
}
if ($changed) {
  Set-Content -Path $cfg -Value $lines -Encoding ASCII
  Write-Host ".wslconfig 갱신: $cfg"
} else {
  Write-Host ".wslconfig 이미 설정됨"
}
$lines | Where-Object { $_ -match '^\s*(nestedVirtualization|vmIdleTimeout)\s*=' } | ForEach-Object { Write-Host "  $_" }

# 2) 로그인 때 WSL을 숨은 채 켜 두기
$arg = "-NoProfile -WindowStyle Hidden -Command `"wsl.exe -d $Distro --exec sleep infinity`""
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -Hidden -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host "예약 작업 등록: $TaskName (로그인할 때 $Distro 를 켜 둠)"

# 3) 절전 끄기(전원 연결 시)
if ($KeepAwake) {
  powercfg /change standby-timeout-ac 0
  Write-Host '전원 연결 시 절전 안 함으로 바꿨습니다(배터리 설정은 그대로)'
}

if ($changed) {
  Write-Host ''
  Write-Host '.wslconfig가 바뀌었으니 WSL을 다시 켭니다(열린 WSL 창은 닫힘)'
  wsl.exe --shutdown
  Start-Sleep -Seconds 10
}
Start-ScheduledTask -TaskName $TaskName
Start-Sleep -Seconds 5
Write-Host ''
Write-Host '실행 중인 WSL:'
wsl.exe -l --running
Write-Host ''
Write-Host "확인: WSL 창에서  ls -l /dev/kvm  과  sudo systemctl status 'actions.runner.*'  가 정상이면 끝"
