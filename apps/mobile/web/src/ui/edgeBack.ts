import { runBack, useBack } from './back'
import { isIosShell } from './ios'

/**
 * 아이폰 왼쪽 끝 밀기 = 뒤로(APP-IOS-05, 명세 v4.126). 안드로이드 뒤로 버튼과 같은 처리(back.ts)를 쓴다:
 * 열린 창 → '‹' → 첫 탭. 더 돌아갈 곳이 없으면(홈) EDGE_EVENT를 보내 홈이 어제로 넘긴다(HomeDays).
 * 가운데에서 시작한 밀기는 그대로 날짜 · 달 넘기기.
 */
export const EDGE_EVENT = 'dana-edge'
/**
 * 머리 줄을 따로 그리는 화면(모임)과 방 안에 열린 판을 왼쪽 끝 밀기에 잇는다(APP-IOS-08, 명세 v4.132).
 * 없으면 한 번에 모임 밖까지 나간다. 안드로이드 뒤로 버튼은 희성님 확인 전이라 그대로 둔다
 */
export const useEdgeBack = (go: (() => void) | undefined, level = 1) =>
  useBack(
    go && isIosShell()
      ? () => {
          go()
          return true
        }
      : undefined,
    level,
  )
const EDGE = 24
const FAR = 70

export function installEdgeBack(win: Window = window): () => void {
  let from: { x: number; y: number } | null = null
  const start = (e: TouchEvent) => {
    const t = e.touches[0]
    from = e.touches.length === 1 && t.clientX <= EDGE ? { x: t.clientX, y: t.clientY } : null
  }
  const end = (e: TouchEvent) => {
    if (!from) return
    const dx = e.changedTouches[0].clientX - from.x
    const dy = Math.abs(e.changedTouches[0].clientY - from.y)
    from = null
    if (dx < FAR || dx < dy * 2) return
    // 같은 밀기를 화면의 날짜 밀기가 또 받지 않게
    e.stopPropagation()
    if (!runBack(performance.timeOrigin + e.timeStamp)) win.dispatchEvent(new Event(EDGE_EVENT))
  }
  const cancel = () => (from = null)
  win.addEventListener('touchstart', start, { capture: true, passive: true })
  win.addEventListener('touchend', end, true)
  win.addEventListener('touchcancel', cancel, true)
  return () => {
    win.removeEventListener('touchstart', start, true)
    win.removeEventListener('touchend', end, true)
    win.removeEventListener('touchcancel', cancel, true)
  }
}
