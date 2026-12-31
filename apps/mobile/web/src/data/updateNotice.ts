import { useSyncExternalStore } from 'react'
import { now } from '../app/clock'
import { setting } from './settings'

/**
 * 막지 않는 새 앱 · 새 화면 안내(FR-PLT-005, 명세 v4.87 · B4 v4.92 H1u · H1w · C7u · K10u · X14u).
 * - 새 앱: 서버 판 정보의 new_native(이 폰보다 높은 공개 APK). ×로 닫으면 설정 app_notice_hide_days일 동안 숨김
 * - 새 화면: 폰이 받아 두고 아직 적용하지 않은 묶음이 있음(otaLive). 새 앱 안내가 보이면 그것만(새 앱에 새 화면이 들어 있음)
 * 앱 전체를 막는 X14a(update_native · 426)와는 따로다.
 */
export interface NewNative {
  version: number
  name: string
}
export type UpdateKind = 'app' | 'web' | null

const HIDE_KEY = 'dana.newapp.hidden'
let native: NewNative | null = null
let web = false
let hiddenUntil = readHidden()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())

function readHidden(): number {
  try {
    return Number(localStorage.getItem(HIDE_KEY)) || 0
  } catch {
    return 0
  }
}

/** 서버 판 정보의 new_native. 옛 서버(칸 없음) · 새 앱 없음은 안내 없음 */
export function noteNewNative(raw: unknown) {
  const v = raw as Partial<NewNative> | null | undefined
  const next = v && typeof v.version === 'number' && v.name ? { version: v.version, name: String(v.name) } : null
  if (next?.version === native?.version) return
  native = next
  tell()
}

/** 폰이 새 화면 묶음을 받아 두었는지 */
export function noteWebReady(on: boolean) {
  if (web === on) return
  web = on
  tell()
}

/** × — 더 새 앱이 나와도 정한 날 동안은 숨긴다 */
export function hideNewApp() {
  hiddenUntil = now() + setting('app_notice_hide_days') * 24 * 3600 * 1000
  try {
    localStorage.setItem(HIDE_KEY, String(hiddenUntil))
  } catch {
    // 저장이 안 되면 앱을 켜 둔 동안만
  }
  tell()
}

export const newNative = () => native
const kind = (): UpdateKind => (native && hiddenUntil <= now() ? 'app' : web ? 'web' : null)

function subscribe(f: () => void) {
  listeners.add(f)
  return () => listeners.delete(f)
}
export const useNewNative = () => useSyncExternalStore(subscribe, newNative)
/** 새 앱 안내를 ×로 닫았어도 오류 접수 방(C13u)에서는 보인다 */
export const useOldApp = (): UpdateKind => useSyncExternalStore(subscribe, () => (native ? 'app' : web ? 'web' : null))
export const useUpdateKind = () => useSyncExternalStore(subscribe, kind)

/** 화면 캡처(?demo의 __danaDemo.update): 안내를 켜고 끈다 */
export function demoUpdateNotice(which: UpdateKind) {
  noteNewNative(which === 'app' ? { version: 1072, name: '0.1.1072' } : null)
  noteWebReady(which === 'web')
}

/** 시험용 */
export function resetUpdateNotice() {
  native = null
  web = false
  hiddenUntil = readHidden()
  tell()
}
