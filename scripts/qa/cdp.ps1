# 시험 세션 전용: 윈도 쪽에서 앱 WebView 개발 도구(CDP)에 붙어 cdp.json의 JS를 돌린다(WSL에서는 윈도 localhost에 못 닿음).
param([string]$Map)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ports = @{}; foreach ($kv in ($Map -split ',' | Where-Object { $_ })) { $a = $kv -split '='; $ports[$a[0]] = $a[1] }
$steps = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'cdp.json') | ConvertFrom-Json
$helpers = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'helpers.js')
$conns = @{}; $script:id = 0; $vars = @{}
function Send-Cdp($ws, $method, $params) {
  $script:id++; $my = $script:id
  $msg = @{ id = $my; method = $method; params = $params } | ConvertTo-Json -Depth 6 -Compress
  $b = [Text.Encoding]::UTF8.GetBytes($msg)
  $ws.SendAsync([ArraySegment[byte]]$b, 'Text', $true, [Threading.CancellationToken]::None).Wait()
  while ($true) {
    $ms = New-Object IO.MemoryStream; $buf = New-Object byte[] 65536
    do { $r = $ws.ReceiveAsync([ArraySegment[byte]]$buf, [Threading.CancellationToken]::None); if (-not $r.Wait(170000)) { throw 'timeout' }; $ms.Write($buf, 0, $r.Result.Count) } until ($r.Result.EndOfMessage)
    $o = [Text.Encoding]::UTF8.GetString($ms.ToArray()) | ConvertFrom-Json
    if ($o.id -eq $my) { return $o }
  }
}
function Get-Conn($dev) {
  if ($conns.ContainsKey($dev)) { return $conns[$dev] }
  $p = $ports[$dev]; if (-not $p) { throw "$dev 개발 도구 포트 없음" }
  $list = Invoke-RestMethod "http://127.0.0.1:$p/json"
  $pg = @($list | Where-Object { $_.type -eq 'page' })[0]
  $ws = New-Object Net.WebSockets.ClientWebSocket
  $ws.ConnectAsync([Uri]$pg.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait()
  $conns[$dev] = $ws; return $ws
}
foreach ($st in $steps) {
  if ($st.wait) { Start-Sleep -Milliseconds $st.wait; continue }
  $note = if ($st.note) { $st.note } elseif ($st.js) { $st.js.Substring(0, [Math]::Min(80, $st.js.Length)) } else { '' }
  try {
    if ($st.dev -like 'adb*') {
      $adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
      $out = & $adb -s ('emulator-' + $st.dev.Substring(3)) shell $st.cmd 2>&1 | Out-String
      Write-Output "--- [$($st.dev)] $($st.cmd)`n$out"; if ($st.after) { Start-Sleep -Milliseconds $st.after }; continue
    }
    if ($st.dev -eq 'srv') {
      $body = $st.body | ConvertTo-Json -Depth 5 -Compress
      if ($st.method -eq 'DELETE') { $v = Invoke-RestMethod -Method Delete "http://localhost:8100$($st.path)" } elseif ($body) { $v = Invoke-RestMethod -Method Post -ContentType 'application/json' -Body $body "http://localhost:8100$($st.path)" } else { $v = Invoke-RestMethod "http://localhost:8100$($st.path)" }
      Write-Output "--- [srv] $note`n$($v | ConvertTo-Json -Depth 5 -Compress)"; if ($st.after) { Start-Sleep -Milliseconds $st.after }; continue
    }
    $ws = Get-Conn $st.dev
    $js = $st.js; foreach ($k in $vars.Keys) { $js = $js.Replace('{{' + $k + '}}', $vars[$k]) }
    $o = Send-Cdp $ws 'Runtime.evaluate' @{ expression = ($helpers + "`n" + $js); awaitPromise = $true; returnByValue = $true }
    $v = $o.result.result.value; if ($null -eq $v) { $v = $o.result.exceptionDetails.exception.description }
    if ($v -isnot [string]) { $v = $v | ConvertTo-Json -Depth 5 -Compress }
    foreach ($m in [regex]::Matches([string]$v, 'VAR:(\w+)=([^\s]+)')) { $vars[$m.Groups[1].Value] = $m.Groups[2].Value }
    Write-Output "--- [$($st.dev)] $note`n$v"
  } catch { Write-Output "--- [$($st.dev)] 실패: $_" }
  if ($st.after) { Start-Sleep -Milliseconds $st.after }
}
