import { notePhoneOpen } from './phoneOpen'
import { useEffect } from 'react'
import { localSet } from '../data/localPrefs'
import { nowDate } from './clock'

/**
 * D-1225-03 폰 알림을 눌러 열었을 때 갈 곳(명세: 그 대화방). 네이티브 MainActivity가 window.__danaOpen으로 건넨다.
 * move(새 폰으로 옮길까요 O00q, WDR-2) · room:{사람 id} · room:me · club:{알림 번호}(모임 알림 COM-6) · night(밤 정리 S8, D-1226-23) · news(공지 X17 — 옛 이름 '다나 소식') · help(도움·문의 X10). 모르는 글이면 null
 */
export type OpenTo = { room: string } | { club: string } | 'night' | 'news' | 'help' | 'move'

export function parseOpen(target: string, me: string | null): OpenTo | null {
  if (target === 'night' || target === 'news' || target === 'help' || target === 'move') return target
  if (target.startsWith('club:')) return { club: target.slice(5) }
  if (!target.startsWith('room:')) return null
  const id = target.slice(5)
  const room = id === 'me' ? me : id
  return room ? { room } : null
}

declare global {
  interface Window {
    __danaOpen?: (target: string) => boolean
  }
}

/** 화면이 떠 있는 동안만 받는다. true = 받았음(폰은 받을 때까지 다시 건넨다) */
export function useOpenTarget(go: (target: string) => void) {
  useEffect(() => {
    window.__danaOpen = (target) => {
      notePhoneOpen()
      go(target)
      return true
    }
    return () => {
      delete window.__danaOpen
    }
  })
}

/** 공지 · 도움·문의를 본 때를 폰에 적는다 → 앱을 나갈 때 읽은 알림을 거둔다(옛 APK는 모르는 열쇠라 지나감) */
export function useSeen(key: 'seen_news' | 'seen_help' | 'seen_club') {
  useEffect(() => {
    localSet(key, String(nowDate().getTime())).catch(() => undefined)
  }, [key])
}
