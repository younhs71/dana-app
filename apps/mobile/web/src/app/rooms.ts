import { useEffect, useState } from 'react'
import type { Row } from '../bridge/core'
import { nowDate } from './clock'
import { nameOf } from './context'

/**
 * 대화방 이름 규칙(희성님 1/2 '단이 방으로 통일'): 어느 폰 · 가족이 몇 명이든 '환자 이름 + 방'.
 * 이름이 비면 내 방은 '내 방'.
 */
export function roomName(o: { person: string | null; me: string | null; persons: Row[] }): string {
  if (!o.person) return ''
  const name = nameOf(o.persons, o.person).trim()
  if (name) return `${name} 방`
  return o.person === o.me ? '내 방' : '방'
}

/**
 * X16 대화 보관 기간(이 폰에만 · 서버로 보내지 않음, AQ-03). 하루 · 3일 · 일주일(기본) · 한 달 · 3개월.
 * 대화창에서만 정리하고 기록(약 · 아픈 곳 · 메모)은 지난 기록 · 진료 한 장에 그대로 남는다.
 * 기간을 줄이면 다음 날 새벽부터 정리(오늘은 지금까지 보이던 대화가 그대로).
 */
export const KEEP_CHOICES: { days: number; label: string; hint?: string }[] = [
  { days: 1, label: '하루', hint: '오늘 대화만 보여요' },
  { days: 3, label: '3일' },
  { days: 7, label: '일주일' },
  { days: 30, label: '한 달' },
  { days: 90, label: '3개월' },
]
export const KEEP_DEFAULT = 7
const KEY = 'dana.chatKeep'
type Kept = { days: number; prev?: number; from?: string }
const listeners = new Set<() => void>()

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function read(): Kept {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Kept
    return KEEP_CHOICES.some((c) => c.days === v.days) ? v : { days: KEEP_DEFAULT }
  } catch {
    return { days: KEEP_DEFAULT }
  }
}

/** 오늘 적용되는 기간(줄인 값은 다음 날부터) */
export function keepDaysNow(today = iso(nowDate())): number {
  const k = read()
  return k.from && k.prev && today < k.from ? k.prev : k.days
}

/** 고른 기간(X16 화면에 보이는 값) */
export function keepChoice(): number {
  return read().days
}

export function setKeepDays(days: number, today = iso(nowDate())) {
  const cur = keepDaysNow(today)
  const tomorrow = new Date(`${today}T00:00:00`)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const next: Kept = days < cur ? { days, prev: cur, from: iso(tomorrow) } : { days }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // 저장이 안 되면 지금 화면에만
  }
  listeners.forEach((f) => f())
}

/** 이 날짜(포함)부터 보이는 대화: 오늘이 1일째 */
export function keepSince(today: string, days: number): string {
  const d = new Date(`${today}T00:00:00`)
  d.setDate(d.getDate() - (days - 1))
  return iso(d)
}

export function useChatKeepDays(): number {
  const [days, setDays] = useState(keepDaysNow)
  useEffect(() => {
    const f = () => setDays(keepDaysNow())
    listeners.add(f)
    return () => void listeners.delete(f)
  }, [])
  return days
}
