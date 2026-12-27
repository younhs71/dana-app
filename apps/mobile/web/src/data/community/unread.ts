import { useEffect, useSyncExternalStore } from 'react'
import { communityOn } from '../../app/switches'
import { now } from '../../app/clock'
import { loadGroups, type GroupList } from './groups'

/** 아래 '대화' 탭 숫자에 더할 모임의 안 읽은 말 수. 모임 목록을 받을 때마다 새로 적고, 다른 탭에서는 가끔만 묻는다 */
const EVERY_MS = 60_000
let count = 0
let asked = 0
const listeners = new Set<() => void>()

export function noteUnread(list: GroupList): void {
  asked = now()
  const next = list.groups.reduce((n, g) => n + (g.mine?.unread ?? 0), 0)
  if (next === count) return
  count = next
  listeners.forEach((f) => f())
}

export function useGroupUnread(tick: number): number {
  const on = communityOn()
  useEffect(() => {
    if (!on || now() - asked < EVERY_MS) return
    asked = now()
    loadGroups().then(noteUnread, () => undefined) // 못 받으면 지난 수 그대로
  }, [on, tick])
  const n = useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => count,
  )
  return on ? n : 0
}
/** 시험용 */
export const resetUnread = () => {
  count = asked = 0
}
