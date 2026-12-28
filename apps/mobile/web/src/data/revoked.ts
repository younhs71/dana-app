/**
 * F-03 해제된 기기(B2): 서버가 DEV0003(운영자 해제 · 새 폰으로 옮김 · 모두 지우기)을 주면
 * 폰 사본을 지우고(네이티브 동기화가 비움) 첫 화면을 O00r(까닭 · 때 · 새 폰)로 연다.
 * 표시는 [확인]을 누를 때까지 남는다(앱을 다시 켜도 O00r). 까닭을 안 알려 준 답(옛 서버)이면 '1'만 적는다.
 */
import { rememberedMe } from '../app/myself'
import { knownAccount, type Provider } from './account'
import { clearPhoneKeys, resetHolding } from './resetMark'

export type Released = {
  /**
   * transfer 번호 · QR로 옮김 / account 계정으로 이어받음 / erase 탈퇴 / guardian · idle · admin / unknown /
   * 마치지 않은 새 폰(WDR-2): expired 기한이 지남 · refused 이전 폰에서 멈춤
   */
  reason?: string
  /** 옮기기 화면(X7t)을 켜 둔 채 끝났다 → O00t */
  watching?: boolean
  at?: string | null
  new_phone?: string | null
  /** 이 폰의 사람이 가입한 쪽(비밀번호 안내 줄) */
  provider?: Provider | null
}

const KEY = 'dana.revoked'
const listeners = new Set<() => void>()

function raw(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export const isRevoked = (): boolean => Boolean(raw())

export function releasedWhy(): Released {
  try {
    const v = JSON.parse(raw() ?? '{}') as unknown
    return v && typeof v === 'object' ? (v as Released) : {}
  } catch {
    return {}
  }
}

/** 같은 사람이 새 폰으로 옮긴 폰인가(번호 · QR로 / 계정으로) */
export const movedAway = (why?: { reason?: unknown } | null): boolean =>
  why?.reason === 'transfer' || why?.reason === 'account'

let watching = false
/** X7t를 보고 있는 동안 켠다 */
export function watchMove(on: boolean): void {
  watching = on
}

/** 서버 답(DEV0003)의 까닭을 함께 적는다. 이미 까닭을 적었으면 그대로 둔다 */
export function markRevoked(answer?: Record<string, unknown> | null): void {
  if (resetHolding()) return // 스스로 초기화한 폰을 비우는 중(X7e2) — O00r가 아니라 O00e로 연다
  const was = isRevoked()
  if (was && (releasedWhy().reason || !answer?.reason)) return
  const text = (k: string) => (typeof answer?.[k] === 'string' ? (answer[k] as string) : null)
  const why: Released = {
    reason: text('reason') ?? undefined,
    at: text('revoked_at'),
    new_phone: text('new_phone'),
    provider: knownAccount(rememberedMe())?.provider,
    ...(watching ? { watching } : {}),
  }
  try {
    localStorage.setItem(KEY, why.reason ? JSON.stringify(why) : '1')
  } catch {
    // 저장 못 해도 이번 실행에서는 알린다
  }
  if (!was) listeners.forEach((f) => f())
}

/**
 * 풀린 폰의 화면 저장소도 비운다(명세 '이전 폰에서 지우는 것'): 글자 크기 · 색, 프로필 사진, 못 보낸 문의, 이 폰의 나.
 * 까닭만 남긴다
 */
export function sweepReleased(): void {
  const why = raw()
  clearPhoneKeys()
  try {
    if (why) localStorage.setItem(KEY, why)
  } catch {
    /* 없음 */
  }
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
