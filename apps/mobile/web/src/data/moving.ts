import { useEffect, useSyncExternalStore } from 'react'

/**
 * 새 폰으로 옮기기 두 단계(WDR-2, 명세 v4.106 · v4.116)에서 이 폰이 기억할 것.
 * - moving: 받았지만 아직 [옮기기 마치기]를 안 누른 새 폰. 앱을 다시 켜도 O03v부터
 * - wait: 번호를 넣고 이전 폰의 허락을 기다리는 옮기기 id(O03w)
 * - help: 내가 번호를 만들어 준 옮기기(X3w로 돌아오게)
 * - ask: 이 이전 폰이 답할 물음 id(O00q). 저장하지 않고 받기 때마다 폰이 알려 준다
 */
const MOVING = 'dana.moving'
const WAIT = 'dana.moveWait'
const HELP = 'dana.moveHelp'
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())
const watch = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string | null) {
  if (read(key) === value) return
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // 저장 못 하면 다음 받기가 다시 알려 준다
  }
  changed()
}

export const isMoving = () => read(MOVING) === '1'
export const setMoving = (on: boolean) => write(MOVING, on ? '1' : null)
export const useMoving = () => useSyncExternalStore(watch, isMoving)

export const moveWait = () => read(WAIT)
export const setMoveWait = (id: string | null) => write(WAIT, id)

/** 그 가족에게 만들어 준 옮기기 id */
export function moveHelp(person: string): string | null {
  const [who, id] = (read(HELP) ?? '').split(' ')
  return who === person && id ? id : null
}
export const setMoveHelp = (person: string, id: string | null) => write(HELP, id && `${person} ${id}`)

/** undefined = 알려 주지 않는 옛 앱(화면이 서버에 직접 묻는다) */
let ask: string | null | undefined
let answered: string | null = null

/** 받기(syncNow)가 알려 준 것. 옛 앱은 두 칸이 없다 */
export function noteMoving(r: { ok: boolean; moving?: boolean; moveAsk?: string | null }): void {
  if (!r.ok) return
  if (r.moving !== undefined) setMoving(r.moving)
  noteAsk(r.moveAsk)
}
export function noteAsk(id: string | null | undefined): void {
  if (id === ask) return
  ask = id
  changed()
}
/** 답했거나 닫힌 물음은 다음 받기 전까지 다시 띄우지 않는다 */
export function askAnswered(id: string): void {
  answered = id
  changed()
}

/** 서버에 물어볼 물음이 있을 때 부른다: 폰이 알려 줬으면 그때만, 옛 앱이면 열 때 · 돌아올 때 · 1분마다 */
export function useAskSignal(look: () => void): void {
  const id = useSyncExternalStore(watch, () => (ask === answered ? null : ask))
  useEffect(() => {
    if (id === null) return
    look()
    if (id) return
    const visible = () => document.visibilityState === 'visible' && look()
    document.addEventListener('visibilitychange', visible)
    const t = setInterval(visible, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', visible)
      clearInterval(t)
    }
  }, [id, look])
}
export const isAnswered = (id: string) => id === answered
