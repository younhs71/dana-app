import type { Row } from '../bridge/core'
import { nowDate } from './clock'
import { elderUiOn } from './switches'
import { setting } from '../data/settings'
import { isIosShell } from '../ui/ios'
import { setLook } from '../ui/look'
import { getTextSize, setTextSize, type TextSize } from '../ui/textSize'

/** E0 '화면 크기' 물음의 답(이 폰에만). 답하기 전에는 어르신 화면으로 바꾸지 않는다 — 전부터 크게 보기를 쓰던 폰도 */
const ASKED = 'dana.elderAsk'
export type ElderAnswer = 'large' | 'normal'
/** 물어야 하는데 아직 고르지 않음(고르지 않고 앱을 끄면 다음에 다시 묻는다) */
const PENDING = 'pending'
const listeners = new Set<() => void>()
export function onElderAnswer(f: () => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}

export function elderAnswer(): ElderAnswer | null {
  try {
    const v = localStorage.getItem(ASKED)
    return v === 'large' || v === 'normal' ? v : null
  } catch {
    return null
  }
}

function put(v: ElderAnswer | typeof PENDING): void {
  try {
    localStorage.setItem(ASKED, v)
  } catch {
    // 저장이 안 되면 다음에 다시 여쭤본다
  }
  listeners.forEach((f) => f())
}

export const saveElderAnswer = (v: ElderAnswer): void => put(v)

/** 처음 여는 어르신 폰(가족이 등록해 초대받은 폰)이면 고를 때까지 묻게 적어 둔다 */
export function markElderAsk(): void {
  if (elderAnswer() === null && !elderAskPending()) put(PENDING)
}

export function elderAskPending(): boolean {
  try {
    return localStorage.getItem(ASKED) === PENDING
  } catch {
    return false
  }
}

/** 크게 보기를 켜고 끌 때 사람 설정에도 같이 써 둘 값 */
export interface LargePatch {
  large: boolean
  size?: TextSize
  fullscreen?: true
}

/**
 * 어르신 화면을 쓰는 폰에서 크게 보기를 켜고 끈다(이 폰에 바로 적용, 사람 설정에 쓸 값을 돌려줌).
 * 켜면 글자 130%에서 시작하고 전체 화면 알람도 켠다. 끄면 보통 화면으로 — 어르신 화면이 키운 글자만 되돌리고 알람은 그대로
 */
export function applyLarge(on: boolean): LargePatch {
  const was = elderAnswer()
  const now = getTextSize()
  const size: TextSize = on ? (now === 'xxlarge' ? now : 'xlarge') : was === 'large' ? 'normal' : now
  setLook({ large: on })
  setTextSize(size)
  saveElderAnswer(on ? 'large' : 'normal')
  return { large: on, size, ...(on ? { fullscreen: true } : {}) }
}

/** 이 폰의 사람이 스스로 쓰는 환자인가. 가족만 챙기는 보호자 폰과 아이 폰은 크게 보기를 켜도 지금 화면 그대로 */
export function patientPhone(me: Row | undefined, takesCareOnly: boolean): boolean {
  return Boolean(me) && me?.phone_kind === 'own' && !takesCareOnly
}

/** 어르신 화면을 쓸지 한 곳에서 정한다: 스위치 · 크게 보기 · 환자 본인 폰 · 화면 크기 물음, 넷 다 맞을 때만. 아이폰은 나이와 상관없이 어른 화면 하나 — 크게 보기는 글자만 키운다(APP-IOS-09) */
export function elderScreen(p: { large: boolean; patient: boolean; answer: ElderAnswer | null }): boolean {
  return !isIosShell() && elderUiOn() && p.large && p.patient && p.answer === 'large'
}

/** 어르신 화면을 권하는 나이인가(설정 elder_from_age, 기본 75세). 태어난 해를 모르면 아님 */
export function elderAge(birthYear: number | null | undefined, year = nowDate().getFullYear()): boolean {
  return birthYear !== null && birthYear !== undefined && year - birthYear >= setting('elder_from_age')
}
