import { useEffect, useState } from 'react'
import type { Row } from '../bridge/core'
import { nowDate } from './clock'
import { nameOf } from './context'

/**
 * 대화방 이름 규칙(방 구조 · 보호자 역할 설계 v4.0 1.1 · v4.1 Q-1 · 와이어프레임 B4 v4.16 C7 · F3).
 * 방은 환자당 하나(+ 다나 소식). 내 방 = 혼자면 '하늘이 방'(내 이름), 보호자가 이어지면 '하늘이 · 엄마 방'.
 * 챙기는 사람 방: 보호자 2명 이상 '하늘이 · 가족 방' · 보호자만 가입한 가상 환자(폰 없음) '하늘이 방' ·
 * 그 밖에는 보호자 부르는 이름을 붙여 '하늘이 · 엄마 방'(보호자 폰은 이 폰 사람을 먼저 본다).
 * header: 방 머리(보호자 폰 안)는 내가 챙기는 방이면 '하늘이 · 나 방'.
 */
export function roomName(o: {
  person: string | null
  me: string | null
  persons: Row[]
  links: Row[]
  header?: boolean
}): string {
  if (!o.person) return ''
  if (o.person === o.me) {
    // 환자 폰 내 방도 환자 이름으로(희성님 12/27): 혼자 '하늘이 방' · 보호자 1명 '하늘이 · 엄마 방' · 2명 이상 '하늘이 · 가족 방'
    const own = String(o.persons.find((p) => p.id === o.me)?.display_name ?? '').trim()
    const mine = o.links.filter((l) => l.person_id === o.me && l.guardian_id !== o.me && !l.deleted_at)
    if (!mine.length) return own ? `${own} 방` : '내 방'
    const with_ = mine.length >= 2 ? '가족' : String(mine[0].guardian_name ?? '') || '가족'
    return `${own || '나'} · ${with_} 방`
  }
  const name = nameOf(o.persons, o.person)
  const live = o.links.filter((l) => l.person_id === o.person && l.guardian_id !== o.person && !l.deleted_at)
  if (live.length >= 2) return `${name} · 가족 방`
  if (o.persons.find((p) => p.id === o.person)?.phone_kind === 'none') return `${name} 방`
  const mine = live.find((l) => l.guardian_id === o.me)
  if (o.header && mine) return `${name} · 나 방`
  // 부르는 이름이 비면 내 이름(보호자 폰에서 내가 챙기는 방)
  const g =
    String((mine ?? live.find((l) => l.guardian_name))?.guardian_name ?? '') ||
    (mine && o.me ? nameOf(o.persons, o.me) : '')
  return g ? `${name} · ${g} 방` : `${name} 방`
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
