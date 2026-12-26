import type { Row } from '../bridge/core'
import { occurrenceId } from './uuid5'

/**
 * 그날 회차 계산 — 폰(Kotlin DosePlanner)과 같은 규칙(데이터모델 D2·R6·R7).
 * 화면의 시험용 저장소와 보호자 웹이 쓴다. 앱 안에서는 네이티브 DanaCore.doses가 같은 값을 준다.
 */

export type Slot = 'before_breakfast' | 'morning' | 'lunch' | 'dinner' | 'bedtime'

/** 특수 주기(MN321a · 데이터 사전 v4.1) */
export type RepeatKind =
  'daily' | 'every_n_days' | 'weekdays' | 'every_n_hours' | 'every_n_weeks' | 'cycle_days' | 'month_days'

export interface ScheduleRow {
  id: string
  bundle_id: string
  slot: Slot | null
  fixed_time: string | null
  alert_mode: 'sound' | 'quiet'
  starts_date: string
  ends_date: string | null
  repeat_kind?: RepeatKind | null
  repeat_n?: number | null
  repeat_weekdays?: number | null
  repeat_day_from?: number | null
  repeat_day_to?: number | null
}

const DAY = 86_400_000
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY)

/** 그날 이 일정이 도는가(서버 plan.runs_on · 폰 DosePlanner.runsOn과 같은 규칙). n시간마다는 시각마다 한 줄로 펼쳐 저장 */
export function runsOn(s: ScheduleRow, date: string): boolean {
  const since = dayNo(date) - dayNo(s.starts_date)
  const n = Math.max(1, s.repeat_n ?? 1)
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
  const bit = 1 << (dow === 0 ? 6 : dow - 1)
  switch (s.repeat_kind ?? 'daily') {
    case 'every_n_days':
      return since % n === 0
    case 'weekdays':
      return ((s.repeat_weekdays ?? 127) & bit) !== 0
    case 'every_n_weeks': {
      const sd = new Date(`${s.starts_date}T00:00:00Z`).getUTCDay()
      const days = s.repeat_weekdays ?? 1 << (sd === 0 ? 6 : sd - 1)
      return Math.floor(since / 7) % n === 0 && (days & bit) !== 0
    }
    case 'cycle_days': {
      const idx = (s.repeat_n ? since % n : since) + 1
      return idx >= (s.repeat_day_from ?? 1) && idx <= (s.repeat_day_to ?? 366)
    }
    case 'month_days': {
      const dom = Number(date.slice(8, 10))
      return dom >= (s.repeat_day_from ?? 1) && dom <= (s.repeat_day_to ?? 31)
    }
    default:
      return true
  }
}

export interface BusyRow {
  weekdays: number
  start_time: string
  end_time: string
}

export const DEFAULT_LIFE_TIME: Record<Slot, string> = {
  before_breakfast: '07:30',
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

/** 알림 쉬기(M10 · med_pause): bundle_id가 null이면 모든 약. 그 기간(끝날 포함)에는 회차를 만들지 않는다 */
export interface PauseRow {
  bundle_id: string | null
  starts_date: string
  ends_date: string
}

/** 시간 묶음 쉬기(M10 · med_pause_time): 생활 시간 칸(slot)이나 직접 시각(fixed_time)이 같은 일정만. 둘 다 비면 아무것도 끄지 않는다 */
export interface TimePauseRow {
  slot: Slot | null
  fixed_time: string | null
  starts_date: string
  ends_date: string
}

export function paused(p: PauseRow, bundleId: string, date: string): boolean {
  return (p.bundle_id === null || p.bundle_id === bundleId) && date >= p.starts_date && date <= p.ends_date
}

export function timePaused(p: TimePauseRow, s: ScheduleRow, date: string): boolean {
  if (date < p.starts_date || date > p.ends_date) return false
  if (p.slot) return s.slot === p.slot
  return Boolean(p.fixed_time) && !s.slot && s.fixed_time?.slice(0, 5) === p.fixed_time?.slice(0, 5)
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
  timePauses: TimePauseRow[] = [],
): PlannedDose[] {
  return schedules
    .filter((s) => date >= s.starts_date && (s.ends_date === null || date <= s.ends_date))
    .filter((s) => !pauses.some((p) => paused(p, s.bundle_id, date)) && !timePauses.some((p) => timePaused(p, s, date)))
    .filter((s) => runsOn(s, date))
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
  before_breakfast: '아침 식전',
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
