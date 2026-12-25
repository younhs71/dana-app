import type { Row } from '../bridge/core'

/**
 * 동의 거둠 상태(동의문구 v4.0 3장 · D-1220-OVW, 희성님 12/20 '명세 보강 후 안내만 고침').
 * 서버 sync.consent_ok와 같은 동의 줄을 보되, 화면 안내는 **누군가 직접 거둔(또는 '혼자만 볼게요'로 거절한) 줄이 있을 때만** 띄운다.
 * 동의 줄이 아직 폰에 안 내려온 경우(줄 없음)는 안내하지 않는다(보호자 폰 오탐 방지).
 */
export const SHARE_CONSENT_KINDS = ['share', 'sensitive', 'overseas'] as const

export type ConsentPause = {
  /** 거둔 줄이 하나라도 있으면 true → 새 건강 기록은 서버로 가지 않음 */
  stopped: boolean
  /** 동의했다가 거둔 것(true)인지, 가입 없이 혼자 써서 동의한 적이 없는 것(false)인지 — 안내 말이 다르다(D-1226-01) */
  withdrawn: boolean
  /** 거둔 동의 종류(share · sensitive · overseas) */
  kinds: string[]
  /** 가장 최근에 거둔 줄의 시각 · 거둔 사람 */
  at?: string
  by?: string
}

const yes = (v: unknown) => v === true || v === 1

/** 이 종류에 한 번이라도 동의한 적이 있나 */
export const everAgreed = (rows: Row[], kind: string) => rows.some((r) => r.kind === kind && yes(r.granted))

/** 동의 줄(시간순 아무거나) → 거둠 상태. 같은 종류는 마지막 줄만 본다 */
export function consentPause(rows: Row[]): ConsentPause {
  const sorted = [...rows].sort((a, b) => String(a.at ?? '').localeCompare(String(b.at ?? '')))
  const last = new Map<string, Row>()
  for (const r of sorted) last.set(String(r.kind), r)
  const off = SHARE_CONSENT_KINDS.map((k) => last.get(k)).filter((r): r is Row => !!r && !yes(r.granted))
  if (!off.length) return { stopped: false, withdrawn: false, kinds: [] }
  const latest = off.reduce((a, b) => (String(a.at ?? '') >= String(b.at ?? '') ? a : b))
  return {
    stopped: true,
    withdrawn: off.some((r) => everAgreed(rows, String(r.kind))),
    kinds: off.map((r) => String(r.kind)),
    at: latest.at ? String(latest.at) : undefined,
    by: latest.given_by ? String(latest.given_by) : undefined,
  }
}

/** 거둔 종류 → 사람이 읽는 이름('① 건강 정보 · ② 국외 이전') */
export function pausedNames(kinds: string[]): string {
  const n: Record<string, string> = { sensitive: '① 건강 정보', overseas: '② 국외 이전', share: '가족과 나누기' }
  return kinds
    .map((k) => n[k])
    .filter(Boolean)
    .join(' · ')
}
