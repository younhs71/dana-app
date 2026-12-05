/**
 * 화면이 쓰는 '지금'을 한곳에서 준다(I-002 시계 통일).
 *
 * 운영 빌드: 그냥 기기 시계(Date.now)와 같다. 바꾸는 길은 빌드 때 빠진다.
 * 시험 빌드(VITE_TEST_CLOCK=1로 만든 화면 묶음): 화면 시계를 정한 시각으로 옮길 수 있다.
 *   - 주소 `?now=2026-12-06T21:55` (폰 시각대 기준) 또는
 *   - 개발 도구에서 `window.__danaNow('2026-12-06T21:55')`, 되돌리기 `window.__danaNow(null)`
 *   옮긴 뒤에도 시계는 흐른다(차이만 더함). 앱을 다시 켜도 유지되고, 되돌리면 지운다.
 * 실제 폰 알람(AlarmManager)은 기기 시계로 울리므로 여기 대상이 아니다.
 */
const KEY = 'dana.testClock.shift'
let shift = 0

/** 지금(밀리초) */
export function now(): number {
  return Date.now() + shift
}

/** 지금(Date) */
export function nowDate(): Date {
  return new Date(now())
}

/** 시험: 화면 시계를 at(로컬 시각 문자열)으로 옮긴다. null이면 기기 시계로 */
export function setTestNow(at: string | null): void {
  if (at === null) {
    shift = 0
    try {
      localStorage.removeItem(KEY)
    } catch {
      /* 저장소 없음 */
    }
    return
  }
  const t = new Date(at).getTime()
  if (Number.isNaN(t)) throw new Error(`시각을 읽을 수 없어요: ${at}`)
  shift = t - Date.now()
  try {
    localStorage.setItem(KEY, String(shift))
  } catch {
    /* 저장소 없음 */
  }
}

if (import.meta.env.VITE_TEST_CLOCK === '1' && typeof window !== 'undefined') {
  try {
    const saved = Number(localStorage.getItem(KEY) ?? 0)
    if (Number.isFinite(saved)) shift = saved
  } catch {
    /* 저장소 없음 */
  }
  const q = new URLSearchParams(window.location.search).get('now')
  if (q) setTestNow(q)
  ;(window as unknown as { __danaNow: typeof setTestNow }).__danaNow = setTestNow
}
