/**
 * F-03 해제된 기기(B2): 서버가 DEV0003(운영자 해제 · 새 폰으로 옮김 · 모두 지우기)을 주면
 * 폰 사본을 지우고(네이티브 동기화가 비움) 첫 화면을 O00r(로그아웃 안내)로 연다.
 * 표시는 '시작하기'를 누를 때까지 남는다(앱을 다시 켜도 O00r).
 */
import { resetHolding } from './resetMark'

const KEY = 'dana.revoked'
const listeners = new Set<() => void>()

export function isRevoked(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function markRevoked(): void {
  if (resetHolding()) return // 스스로 초기화한 폰을 비우는 중(X7e2) — O00r가 아니라 O00e로 연다
  const was = isRevoked()
  try {
    localStorage.setItem(KEY, '1')
  } catch {
    // 저장 못 해도 이번 실행에서는 알린다
  }
  if (!was) listeners.forEach((f) => f())
}

export function clearRevoked(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* 없음 */
  }
}

export function onRevoked(f: () => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}
