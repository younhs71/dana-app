# 다나 OCR 시험 — 노트북 꾸러미(WSL·git·node 없이). 'OCR TEST' 폴더째 노트북에 복사한 뒤
# 다나OCR검증\노트북시험\run-laptop.cmd 를 두 번 누르면, USB로 연결한 폰에 시험 앱을 깔고
# 실물·실물추가 사진을 읽어 다나OCR검증\run-<판>-<묶음>\lines 에 줄 결과(+Gemini Nano 정리)를 남긴다.
# 해석·채점은 데스크탑에서(그 폴더를 데스크탑 'OCR TEST\다나OCR검증'에 다시 복사).
param([string]$Ver = "v0.7")
$ErrorActionPreference = "Stop"
$kit = $PSScriptRoot
$work = Resolve-Path (Join-Path $kit "..\..")
$ev = Join-Path $work "다나OCR검증"
$sets = [ordered]@{
  "실물"     = @((Join-Path $work "OCR\약봉투"), (Join-Path $work "OCR\처방전"))
  "실물추가" = @((Join-Path $work "OCR\약봉투 추가"))
}
$apk = Join-Path $kit "app-ocreval.apk"
$first = $true
foreach ($name in $sets.Keys) {
  Write-Host "== $name"
  $p = @{ Photos = $sets[$name]; Out = (Join-Path $ev "run-$Ver-$name") }
  if ($first) { $p.Apk = $apk; $first = $false }
  & (Join-Path $kit "run.ps1") @p
}
Write-Host "끝. 다나OCR검증\run-$Ver-* 폴더를 데스크탑에 복사하고 클로이에게 알려 주세요"
