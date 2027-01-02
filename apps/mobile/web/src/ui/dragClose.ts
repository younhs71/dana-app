import { useEffect, useRef, useState } from 'react'

/** 이만큼(px) 넘게 끌어 내리면 닫는다 */
const FAR = 90
/** 빠르게 튕기면(px/ms) 짧게 끌어도 닫는다. 그래도 최소 거리는 넘어야 한다 */
const FLICK = 0.5
const FLICK_MIN = 40
/** 이만큼 움직이기 전에는 누르기로 본다 */
const SLOP = 8

/** 손가락 아래가 스스로 굴리거나 끄는 칸이면 창은 가만히 둔다 */
function busy(target: Element, sheet: HTMLElement) {
  if (target.closest('input, textarea, select, .handle')) return true
  for (let el: Element | null = target; el && el !== sheet; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true
  }
  return false
}

/**
 * 아래에서 올라온 창(.sheet)을 끌어 내려 닫기(명세 v4.157). 창이 맨 위까지 올라가 있을 때만 시작해서
 * 안을 굴리다가 닫히지 않는다. 닫는 일은 바깥을 누른 것과 같은 onClose. 돌려주는 값은 창의 ref.
 */
export function useDragClose(onClose: () => void) {
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
  // 창이 다시 그려져도 끌던 손짓이 끊기지 않게, 듣개는 한 번만 달고 최신 onClose를 부른다
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (!sheet) return
    let from: { x: number; y: number; at: number } | null = null
    let pulled = 0
    const back = () => {
      from = null
      if (!pulled) return
      pulled = 0
      sheet.style.transition = 'transform 160ms ease-out'
      sheet.style.transform = ''
    }
    const start = (e: TouchEvent) => {
      const target = e.target as Element
      back()
      // 창 위에 겹쳐 뜬 창의 손짓은 그 창의 것
      if (target.closest('.sheet-bg, .dialog-bg') !== sheet.parentElement) return
      if (e.touches.length !== 1 || sheet.scrollTop > 0 || busy(target, sheet)) return
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp }
    }
    const move = (e: TouchEvent) => {
      if (!from) return
      const dx = e.touches[0].clientX - from.x
      const dy = e.touches[0].clientY - from.y
      if (!pulled) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return
        // 위로(굴리기)나 옆으로 시작한 손짓은 끝까지 끌기로 보지 않는다
        if (dy <= Math.abs(dx)) {
          from = null
          return
        }
      }
      e.preventDefault()
      pulled = Math.max(1, dy)
      sheet.style.transition = 'none'
      sheet.style.transform = `translateY(${pulled}px)`
    }
    const end = (e: TouchEvent) => {
      if (!from) return
      const far = pulled > FAR || (pulled > FLICK_MIN && pulled / Math.max(1, e.timeStamp - from.at) > FLICK)
      // 적던 것이 있으면 onClose가 '나가기 전에'를 띄우고 창은 남으므로 먼저 제자리로
      back()
      if (far) close.current()
    }
    sheet.addEventListener('touchstart', start, { passive: true })
    sheet.addEventListener('touchmove', move, { passive: false })
    sheet.addEventListener('touchend', end)
    sheet.addEventListener('touchcancel', back)
    return () => {
      sheet.removeEventListener('touchstart', start)
      sheet.removeEventListener('touchmove', move)
      sheet.removeEventListener('touchend', end)
      sheet.removeEventListener('touchcancel', back)
    }
  }, [sheet])
  return setSheet
}
