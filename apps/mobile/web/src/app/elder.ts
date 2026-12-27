import type { Row } from '../bridge/core'
import { nowDate } from './clock'
import { elderUiOn } from './switches'
import { setting } from '../data/settings'

/** E0 '화면 크기' 물음의 답(이 폰에만). 답하기 전에는 어르신 화면으로 바꾸지 않는다 — 전부터 크게 보기를 쓰던 폰도 */
const ASKED = 'dana.elderAsk'
export type ElderAnswer = 'large' | 'normal'

export function elderAnswer(): ElderAnswer | null {
  try {
    const v = localStorage.getItem(ASKED)
    return v === 'large' || v === 'normal' ? v : null
  } catch {
    return null
  }
}

export function saveElderAnswer(v: ElderAnswer): void {
  try {
    localStorage.setItem(ASKED, v)
  } catch {
    // 저장이 안 되면 다음에 다시 여쭤본다
  }
}

/** 이 폰의 사람이 스스로 쓰는 환자인가. 가족만 챙기는 보호자 폰과 아이 폰은 크게 보기를 켜도 지금 화면 그대로 */
export function patientPhone(me: Row | undefined, takesCareOnly: boolean): boolean {
  return Boolean(me) && me?.phone_kind === 'own' && !takesCareOnly
}

/** 어르신 화면을 쓸지 한 곳에서 정한다: 스위치 · 크게 보기 · 환자 본인 폰 · 화면 크기 물음, 넷 다 맞을 때만 */
export function elderScreen(p: { large: boolean; patient: boolean; answer: ElderAnswer | null }): boolean {
  return elderUiOn() && p.large && p.patient && p.answer === 'large'
}

/** 어르신 화면을 권하는 나이인가(설정 elder_from_age, 기본 75세). 태어난 해를 모르면 아님 */
export function elderAge(birthYear: number | null | undefined, year = nowDate().getFullYear()): boolean {
  return birthYear !== null && birthYear !== undefined && year - birthYear >= setting('elder_from_age')
}
