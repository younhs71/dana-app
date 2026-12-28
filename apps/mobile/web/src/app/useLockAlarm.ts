import { Capacitor } from '@capacitor/core'
import { useCallback, useEffect, useState } from 'react'
import { holdBehind } from './alarmGate'
import { now } from './clock'
import { takeLockAlarm } from './phoneOpen'

/** 잠금 화면 위로 온 알람(회차 id · 'recheck:{기록}:{차례}'). 맨 앞이 지금 화면, 뒤는 답하면 이어서 띄울 것 */
export interface LockAlarm {
  id: string
  at: number
}

/** 지금 띄울 알람과 닫기 */
export interface LockView {
  lockOcc: string | null
  addLock: (id: string) => void
  closeLock: () => void
}

export const NO_LOCK: LockView = { lockOcc: null, addLock: () => undefined, closeLock: () => undefined }

/** 약 알람이 막 뜬 동안은 화면을 바꾸지 않는다(누르려던 단추가 다른 알람의 단추가 되지 않게) */
export const HOLD_MS = 60_000

/** 잠금 화면 위로 온 다시 여쭤보기인지 */
export const isPainAlarm = (id: string) => id.startsWith('recheck:')

/** 새 알람을 받는다: 방금 뜬 약 알람이 있으면 그 뒤에 줄 서고, 아니면 새 알람으로 바꾼다 */
export function addAlarm(list: LockAlarm[], id: string, at: number): LockAlarm[] {
  const top = list[0]
  const wait = list.slice(1).filter((a) => a.id !== id)
  const fresh = { id, at }
  if (!top || top.id === id || isPainAlarm(top.id) || at - top.at >= HOLD_MS) return [fresh, ...wait]
  return [top, ...wait, fresh]
}

/**
 * 잠금 화면 위 알람으로 열린 회차(아이 폰 · 보통 화면 · 어르신 화면 함께).
 * D-1226-84: 앞 알람이 화면에 남은 채 다음 알람이 오면 visibilitychange가 없다 →
 * 폰이 새 인텐트 때마다 보내는 'danaLink'에서도 가져온다(옛 APK는 이 신호가 없어 전처럼)
 * 폰이 앱을 다시 띄우지 않고 위쪽 알림만 내는 때가 있어, 울릴 때마다 'danaRing'도 보낸다 →
 * 알람 화면이 떠 있을 때만 받는다(앱을 쓰는 중이면 위쪽 알림으로만)
 * 폰은 회차를 한 번만 건넨다 → 아이 화면 · 큰 화면이 바뀌어도 잃지 않게 그 바깥(Shell) 한 곳에서만 부른다
 * [alone] 알람 화면이 뜰 때까지 뒤 화면의 읽기를 세운다(알람 화면이 다른 줄로 읽는 큰 화면에서만)
 */
export function useLockAlarm(alone = false): LockView {
  const [list, setList] = useState<LockAlarm[]>([])
  const add = useCallback((id: string) => setList((l) => addAlarm(l, id, now())), [])
  const lockOcc = list[0]?.id ?? null
  // 닫기는 두 번 불릴 수 있다(누름 · 답함 확인) → 그 화면의 알람일 때만 넘긴다
  const closeLock = useCallback(() => setList((l) => (l[0]?.id === lockOcc ? l.slice(1) : l)), [lockOcc])
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    // 새 인텐트는 화면이 '보임'이 되기 전에 올 수 있다 → 이 신호에서는 보이는지 따지지 않는다
    const take = () => {
      const asked = takeLockAlarm()
      if (alone) holdBehind(asked)
      void asked.then((id) => id && add(id))
    }
    const back = () => {
      if (document.visibilityState !== 'hidden') take()
    }
    const ring = (e: Event) => {
      const id = (e as Event & { occurrenceId?: string }).occurrenceId
      if (id) setList((l) => (l.length ? addAlarm(l, id, now()) : l))
    }
    back()
    document.addEventListener('visibilitychange', back)
    window.addEventListener('danaLink', take)
    window.addEventListener('danaRing', ring)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('danaLink', take)
      window.removeEventListener('danaRing', ring)
    }
  }, [add, alone])
  return { lockOcc, addLock: add, closeLock }
}
