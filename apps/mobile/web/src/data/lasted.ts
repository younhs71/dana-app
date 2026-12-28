/**
 * 아픈 곳 기록의 '언제부터' · '얼마나 오래'(화면명세 v4.93 · 와이어프레임 B4 v4.98, D-1225-02).
 * 저장은 duration_min(끝 − 시작, 분) 하나 — DB · 서버 변경 없음.
 */
import { ampmLabel, fromMin } from '../app/timePick'

const MIN = 60_000
/** 칩 '잠깐' = 5분 */
export const SHORT_MIN = 5
/** 칩 '직접 ›' */
export const DIRECT = -2
/** 모름(옛 기록 · 시간을 안 잰 기록): 아무 칩도 안 고른 상태 */
export const UNKNOWN = -1

/** 언제부터: 몇 분 전 */
export const STARTED = [
  { value: 0, label: '지금' },
  { value: 60, label: '1시간 전' },
  { value: 180, label: '3시간 전' },
  { value: 360, label: '6시간 전' },
]

/** 얼마나 오래: 분 */
export const LASTED = [
  { value: SHORT_MIN, label: '잠깐' },
  { value: 60, label: '1시간' },
  { value: 180, label: '3시간' },
  { value: 360, label: '6시간' },
]

/** 시작부터 지금까지보다 긴 칸은 못 고름(끝이 아직 안 온 시각이 됨). '잠깐'과 '직접'은 늘 고름 */
export const tooLong = (start: Date, min: number, now: Date) =>
  min > SHORT_MIN && start.getTime() + min * MIN > now.getTime()

/**
 * 언제부터를 고르면 따라 옮겨지는 얼마나 오래(희성님 12/28): 1시간 전 → 1시간처럼 그때부터 지금까지.
 * 지금이면 '잠깐', 직접 고른 시각이면 지금(5분 칸)까지를 끝난 시각으로
 */
export function lastedFor(ago: number, start: Date, now: Date): { min: number; end: Date | null } {
  if (ago !== DIRECT) return { min: LASTED.find((x) => x.value === ago)?.value ?? SHORT_MIN, end: null }
  const end = new Date(Math.floor(now.getTime() / (5 * MIN)) * 5 * MIN)
  return minutesBetween(start, end) < 1 ? { min: SHORT_MIN, end: null } : { min: DIRECT, end }
}

/** 25 → '25분', 60 → '1시간', 130 → '2시간 10분' */
export function spanText(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return [h ? `${h}시간` : '', m || !h ? `${m}분` : ''].filter(Boolean).join(' ')
}

/** 기록에 보이는 길이: 잠깐 · N분간 · 1시간 · H시간 M분. 모르면 빈 글 */
export function lastedText(min: unknown): string {
  const n = Number(min ?? 0)
  if (!(n > 0)) return ''
  if (n === SHORT_MIN) return '잠깐'
  return n < 60 ? `${n}분간` : spanText(n)
}

/** 그 때의 'HH:MM'(폰 시간) */
export const clockOf = (d: Date) => fromMin(d.getHours() * 60 + d.getMinutes())

/** 직접 고른 끝: 칩 글 '끝 오전 10:35 ›' */
export const endChip = (end: Date) => `끝 ${ampmLabel(clockOf(end))} ›`

export const minutesBetween = (start: Date, end: Date) => Math.round((end.getTime() - start.getTime()) / MIN)

/** 시작한 날의 시각으로 읽고, 시작보다 앞이면 다음 날로 본다. 시작과 같은 분이거나 지금보다 뒤면 못 고름(null) */
export function endAt(start: Date, clock: string, now: Date): Date | null {
  const [h, m] = clock.split(':').map(Number)
  const from = new Date(start)
  from.setSeconds(0, 0)
  const end = new Date(from)
  end.setHours(h, m, 0, 0)
  if (end.getTime() === from.getTime()) return null
  if (end < from) end.setDate(end.getDate() + 1)
  return end > now ? null : end
}

/** 끝난 시각 시트를 열 때의 값: 시작 30분 뒤(5분 칸), 아직 안 온 시각이면 고를 수 있는 가장 늦은 칸. 고를 칸이 없으면 null */
export function firstEnd(start: Date, now: Date): string | null {
  const step = 5 * MIN
  const at = (t: number) => clockOf(new Date(t))
  const half = Math.floor((start.getTime() + 30 * MIN) / step) * step
  const last = Math.floor(now.getTime() / step) * step
  const t = Math.min(half, last)
  return t > start.getTime() && endAt(start, at(t), now) ? at(t) : null
}
