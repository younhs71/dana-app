import { DanaCore } from '../bridge/core'
import { appFeatures } from '../data/localPrefs'
import { versionNeedsUpdate } from '../data/update'
import { noteWebReady } from '../data/updateNotice'
import { currentScreen } from '../data/changeLog'
import { phoneOpened } from './phoneOpen'

/**
 * 쓰는 중에도 새 화면 묶음(OTA) 확인 · 적용(희성님 12/20 09:56 승인).
 * - 확인: 앱을 나갈 때 · 돌아올 때 · 쓰는 중 1시간마다 checkUpdate(새 묶음이 있으면 폰이 받아 둠 · 서명 확인)
 * - 알람 · 알림이 앱을 띄웠거나 알람 화면이 떠 있으면 적용하지 않는다(D-1226-62)
 * - 적용: 앱을 30초 넘게 나갔다가 돌아오는 순간, 입력 중이 아닌 쉬는 화면(대화 목록 · 홈 · 내 약 · 더보기 등)이면
 *   restart(받아 둔 묶음으로 다시 열기). 입력 중 화면(약 등록 · 인트로 · 기록 · 시트)이면 다음 돌아올 때나 다음 실행 때
 * 이미 깔린 APK의 checkUpdate · restart(appInfo().update)만 쓴다 — 새 APK가 필요 없다.
 * 받아 둔 묶음이 있으면 홈 · 대화 목록에 '새 화면이 준비됐어요 · 다시 열기'(명세 v4.87, ui/UpdateLine)
 */
const HOUR = 60 * 60 * 1000
const AWAY = 30 * 1000
/** 켠 직후 폰이 뒤에서 새 화면을 받을 틈(이 뒤에 한 번 확인해 안내 줄을 띄운다) */
const FIRST = 15 * 1000
/** 돌아온 뒤 폰이 알람 · 알림 화면을 띄우는지 보는 틈 */
export const SETTLE = 1500
/** 바뀌어도 잃을 입력이 없는 화면 */
export const REST_SCREENS = new Set(['C7', 'E1', 'H1', 'M6', 'X1', 'G4', 'G5', 'K4', 'R1', 'R2', 'X5', 'X6'])

/**
 * 화면 안에서 다시 연 것인지(location.reload). 다시 열기는 지금 판 그대로라 '새 판이 떴다'(webReady)고 알리면 안 된다 —
 * 받아 둔 묶음이 확정되면서 지금 보이는 판의 파일(그림)이 지워진다(D-1226-59)
 */
export function isReload(): boolean {
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  return nav?.type === 'reload'
}

export function restScreen(id: string) {
  return REST_SCREENS.has(id)
}

let started = false

export async function startOtaLive(now: () => number = Date.now): Promise<void> {
  if (started) return
  const info = await appFeatures()
  if (!info?.update) return
  started = true
  let hiddenAt = 0
  let hiddenWall = 0
  /** 마지막 확인 결과: 받아 둔 묶음이 지금 화면보다 새것인지 */
  let ready = false
  const check = () =>
    DanaCore.checkUpdate()
      .then((r) => {
        ready = !r.updateNative && !r.updateRequired && r.pending > r.web
        noteWebReady(ready)
        return r
      })
      .catch(() => null)
  setTimeout(() => void check(), FIRST)
  setInterval(() => {
    void check()
    // 켜 둔 채로도 새 앱 안내(new_native)를 알게 화면 쪽 판 확인도 같이
    void versionNeedsUpdate()
  }, HOUR)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // 나가 있는 동안 받아 둔다(돌아오는 순간 바로 적용할 수 있게)
      hiddenAt = now()
      hiddenWall = Date.now()
      void check()
      return
    }
    const away = hiddenAt > 0 && now() - hiddenAt >= AWAY
    hiddenAt = 0
    // 돌아오는 순간에만 바꾼다(화면이 그려진 뒤 몇 초 지나 바뀌지 않게). 아니면 다음 확인을 해 둔다
    if (!(away && ready && restScreen(currentScreen()))) return void check()
    const since = hiddenWall
    setTimeout(() => {
      void phoneOpened(since).then((opened) => {
        if (!opened && document.visibilityState !== 'hidden' && restScreen(currentScreen())) void DanaCore.restart()
      })
    }, SETTLE)
  })
}

/** 시험용 */
export function resetOtaLive() {
  started = false
}
