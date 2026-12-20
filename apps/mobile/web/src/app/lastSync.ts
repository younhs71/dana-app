/**
 * X7d 이 폰 '마지막 맞춘 시각'(명세 v4.24): 서버와 받기가 끝난 때를 이 폰에만 적어 둔다.
 * 데이터 줄이 아니라 화면 표시용(서버로 보내지 않음) — 다시 깔면 비워진다.
 */
const KEY = 'dana.lastSync'

export function markSynced(at: Date = new Date()): void {
  try {
    localStorage.setItem(KEY, at.toISOString())
  } catch {
    // 저장 못 하면 '아직 없어요'로 보일 뿐
  }
}

export function lastSynced(): string | null {
  try {
    return localStorage.getItem(KEY) || null
  } catch {
    return null
  }
}

/** '방금'(1분 안) · 'n분 전'(1시간 안) · 'n시간 전'(하루 안) · 그 밖은 null(부른 화면이 날짜로) */
export function agoLabel(iso: string | null, now: Date = new Date()): string | null {
  if (!iso) return null
  const min = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000)
  if (min < 1) return '방금'
  if (min < 60) return `${min}분 전`
  if (min < 24 * 60) return `${Math.floor(min / 60)}시간 전`
  return null
}
