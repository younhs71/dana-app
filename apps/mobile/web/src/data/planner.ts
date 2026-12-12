import type { Row } from '../bridge/core'
import { occurrenceId } from './uuid5'

/**
 * 그날 회차 계산 — 폰(Kotlin DosePlanner)과 같은 규칙(데이터모델 D2·R6·R7).
 * 화면의 시험용 저장소와 보호자 웹이 쓴다. 앱 안에서는 네이티브 DanaCore.doses가 같은 값을 준다.
 */

export type Slot = 'morning' | 'lunch' | 'dinner' | 'bedtime'

export interface ScheduleRow {
  id: string
  bundle_id: string
  slot: Slot | null
  fixed_time: string | null
  alert_mode: 'sound' | 'quiet'
  starts_date: string
  ends_date: string | null
}

export interface BusyRow {
  weekdays: number
  start_time: string
  end_time: string
}

export const DEFAULT_LIFE_TIME: Record<Slot, string> = {
  morning: '08:00',
  lunch: '12:30',
  dinner: '19:00',
  bedtime: '22:00',
}

export interface PlannedDose {
  id: string
  scheduleId: string
  bundleId: string
  slot: Slot | null
  time: string // HH:MM (그 사람 시간)
  quiet: boolean
}

/** 알림 쉬기(M10): bundle_id가 null이면 모든 약. 그 기간(끝날 포함)에는 회차를 만들지 않는다 */
export interface PauseRow {
  bundle_id: string | null
  starts_date: string
  ends_date: string
}

export function paused(p: PauseRow, bundleId: string, date: string): boolean {
  return (p.bundle_id === null || p.bundle_id === bundleId) && date >= p.starts_date && date <= p.ends_date
}

/** 월=1 … 일=64 비트. date는 YYYY-MM-DD */
export function inBusy(b: BusyRow, date: string, time: string): boolean {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay() // 일=0
  const bit = 1 << (dow === 0 ? 6 : dow - 1)
  return (b.weekdays & bit) !== 0 && time >= b.start_time && time < b.end_time
}

export function plan(
  date: string,
  schedules: ScheduleRow[],
  lifeTime: Partial<Record<Slot, string>>,
  busy: BusyRow[],
  pauses: PauseRow[] = [],
): PlannedDose[] {
  return schedules
    .filter((s) => date >= s.starts_date && (s.ends_date === null || date <= s.ends_date))
    .filter((s) => !pauses.some((p) => paused(p, s.bundle_id, date)))
    .flatMap((s) => {
      const time = s.fixed_time ?? (s.slot ? (lifeTime[s.slot] ?? DEFAULT_LIFE_TIME[s.slot]) : null)
      if (!time) return []
      const forced = busy.some((b) => inBusy(b, date, time))
      return [
        {
          id: occurrenceId(s.id, date),
          scheduleId: s.id,
          bundleId: s.bundle_id,
          slot: s.slot,
          time,
          quiet: forced || s.alert_mode === 'quiet',
        },
      ]
    })
    .sort((a, b) => a.time.localeCompare(b.time))
}

export const SLOT_LABEL: Record<Slot, string> = {
  morning: '아침',
  lunch: '점심',
  dinner: '저녁',
  bedtime: '자기 전',
}

/**
 * D-058: 지금 보여 줄 일정(내 약 · 약 고치기). '이후 모두'로 나뉜 일정은 앞 일정(오늘까지)이 다음 날부터 이어지는
 * 새 일정으로 바뀌었으므로 앞 일정은 숨기고, 아직 시작 전인 새 일정에는 '내일부터'처럼 붙인다.
 * 이미 끝난 일정(끝날 < 오늘)도 숨긴다. 모두 끝난 묶음(끝난 약)은 그대로 다 보인다.
 */
export function currentSchedules(rows: Row[], today: string): (Row & { from: string | null })[] {
  const next = (d: string) => {
    const x = new Date(`${d}T12:00:00Z`)
    x.setUTCDate(x.getUTCDate() + 1)
    return x.toISOString().slice(0, 10)
  }
  const live = rows.filter((s) => !s.ends_date || String(s.ends_date) >= today)
  if (live.length === 0) return rows.map((s) => ({ ...s, from: null }))
  return live
    .filter(
      (s) =>
        !s.ends_date ||
        !rows.some(
          (o) => o.id !== s.id && o.bundle_id === s.bundle_id && String(o.starts_date) === next(String(s.ends_date)),
        ),
    )
    .map((s) => ({ ...s, from: String(s.starts_date ?? '') > today ? String(s.starts_date) : null }))
}
