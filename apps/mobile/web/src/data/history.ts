import { addDays } from '../app/time'
import type { Row } from '../bridge/core'

/**
 * 지난 기록(R1w~R4q) · 진료 한 장(X9) 숫자 계산 — 화면명세 v4.35 '지난 기록 공통'.
 * 판단하지 않는다: 앞 기간 숫자와 이번 숫자를 나란히 둘 뿐, 좋아짐 · 나빠짐을 정하지 않는다.
 */
export interface Range {
  from: string
  to: string
}
export type Unit = 'day' | 'week' | 'month'
export interface Bucket extends Range {
  label: string
}

export const daysIn = (r: Range) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1

/** 흐름 단위: 7일 = 날마다, 8~60일 = 주마다, 그보다 길면 달마다 */
export const unitOf = (r: Range): Unit => (daysIn(r) <= 7 ? 'day' : daysIn(r) <= 60 ? 'week' : 'month')

/** 같은 길이의 바로 앞 기간 */
export const before = (r: Range): Range => ({ from: addDays(r.from, -daysIn(r)), to: addDays(r.from, -1) })

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`
const WEEK = '일월화수목금토'

/** 그 날이 든 주의 일요일(한 주 = 일~토) */
export const sunday = (d: string) => addDays(d, -new Date(`${d}T00:00`).getDay())

/** '오늘' 칩: 오늘이 아니면 그 날짜('12/24') */
export const dayChip = (d: string, today: string) => (d === today ? '오늘' : md(d))

/**
 * 주 막대 이름(v4.92): '12/13~19'(달이 바뀌면 '11/29~12/5'). today를 주면 가까운 두 주는 '지난주 20~26' · '이번 주 27~'.
 * 두 줄로 그린다(막대 아래 폭이 좁음).
 */
export function weekLabel(from: string, to: string, today?: string): string {
  const day = (d: string) => String(Number(d.slice(8)))
  if (today && sunday(from) === sunday(today)) return `이번 주\n${day(from)}~`
  const sameMonth = from.slice(0, 7) === to.slice(0, 7)
  if (today && sunday(from) === addDays(sunday(today), -7))
    return `지난주\n${day(from)}~${sameMonth ? day(to) : md(to)}`
  return `${md(from)}\n~${sameMonth ? day(to) : md(to)}`
}

export function buckets(r: Range, unit: Unit = unitOf(r), today?: string): Bucket[] {
  const out: Bucket[] = []
  if (unit === 'day') {
    for (let d = r.from; d <= r.to; d = addDays(d, 1))
      out.push({ from: d, to: d, label: `${WEEK[new Date(`${d}T00:00`).getDay()]} ${Number(d.slice(8))}` })
  } else if (unit === 'week') {
    // 달력의 주(일~토)로 나누고 기간 끝에서 자른다. '이번 주'는 이름에 끝 날이 없다
    for (let d = r.from; d <= r.to;) {
      const end = addDays(sunday(d), 6)
      const to = end > r.to ? r.to : end
      out.push({ from: d, to, label: weekLabel(d, to, today) })
      d = addDays(end, 1)
    }
  } else {
    for (let d = r.from; d <= r.to;) {
      const next = `${addDays(`${d.slice(0, 7)}-01`, 32).slice(0, 7)}-01`
      const end = addDays(next, -1)
      out.push({ from: d, to: end > r.to ? r.to : end, label: `${Number(d.slice(5, 7))}월` })
      d = next
    }
  }
  return out
}

const inR = (d: unknown, r: Range) => typeof d === 'string' && d >= r.from && d <= r.to
const sevOf = (r: Row) => (r.severity === null || r.severity === undefined ? null : Number(r.severity))

export const recsIn = (recs: Row[], r: Range, place?: string | null) =>
  recs.filter((x) => !x.deleted_at && inR(x.local_date, r) && (!place || String(x.place_name) === place))

export interface PainCell {
  /** 횟수 */
  n: number
  /** 세기: 날 = 그날 가장 센 세기, 주 · 달 = 세기 평균(세기를 적은 기록만). 없으면 0 */
  sev: number
}

/** 막대 세기는 날 · 주 · 달 모두 그 칸 기록의 평균(R-1227-03) */
export function painCells(recs: Row[], bks: Bucket[]): PainCell[] {
  return bks.map((b) => {
    const rs = recs.filter((x) => inR(x.local_date, b))
    const known = rs.map(sevOf).filter((x): x is number => x !== null)
    const sev = known.length ? known.reduce((a, c) => a + c, 0) / known.length : 0
    return { n: rs.length, sev }
  })
}

export interface Glance {
  count: number
  days: number
  /** 세기 평균(세기를 적은 기록만), 없으면 null */
  avg: number | null
  top: Row | null
}

export function glance(recs: Row[]): Glance {
  const known = recs.filter((x) => sevOf(x) !== null)
  return {
    count: recs.length,
    days: new Set(recs.map((x) => String(x.local_date))).size,
    avg: known.length ? known.reduce((a, c) => a + Number(c.severity), 0) / known.length : null,
    top: known.length ? known.reduce((a, c) => (Number(c.severity) > Number(a.severity) ? c : a), known[0]) : null,
  }
}

/** 날짜 나눔: 아픈 날 · 아픈 곳 없었어요 · 안 적은 날(합 = 기간 일수). D-084: 아픈 곳을 적은 날은 '없었어요'로 세지 않음 */
export function daySplit(recs: Row[], noSymptom: Row[], r: Range) {
  const pain = new Set(recs.map((x) => String(x.local_date)))
  const none = new Set(
    noSymptom
      .filter((x) => !x.deleted_at && inR(x.local_date, r) && !pain.has(String(x.local_date)))
      .map((x) => String(x.local_date)),
  )
  return { pain: pain.size, none: none.size, blank: Math.max(0, daysIn(r) - pain.size - none.size) }
}

/** 주로 언제 5칸. 아래 시간 글(명세 v4.123)은 whenOf의 나누는 기준과 같아야 한다 */
export const WHEN = ['아침', '점심', '오후', '저녁', '밤']
export const WHEN_HOURS = ['5~11시', '11~14시', '14~18시', '18~22시', '22~5시']
export function whenOf(recs: Row[]): number[] {
  const out = [0, 0, 0, 0, 0]
  for (const r of recs) {
    const h = new Date(String(r.started_at)).getHours()
    out[h >= 5 && h < 11 ? 0 : h >= 11 && h < 14 ? 1 : h >= 14 && h < 18 ? 2 : h >= 18 && h < 22 ? 3 : 4]++
  }
  return out
}

/** 전체 탭 '주로 언제' 한 줄(명세 v4.131): 많은 때 두 개, 같은 횟수면 하루 차례. 기록이 없으면 null */
export function topWhen(recs: Row[]): string | null {
  const top = whenOf(recs)
    .map((n, i) => ({ n, i }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, 2)
  return top.length ? top.map((x) => `${WHEN[x.i]} ${x.n}회`).join(' · ') : null
}

export interface PlaceRow {
  name: string
  cur: number
  prev: number
  avg: number | null
}

/** 아픈 곳마다 표: 이번 횟수 많은 순 */
export function placeTable(cur: Row[], prev: Row[]): PlaceRow[] {
  const names = [...new Set(cur.map((x) => String(x.place_name)))]
  return names
    .map((name) => {
      const mine = cur.filter((x) => String(x.place_name) === name)
      return {
        name,
        cur: mine.length,
        prev: prev.filter((x) => String(x.place_name) === name).length,
        avg: glance(mine).avg,
      }
    })
    .sort((a, b) => b.cur - a.cur || a.name.localeCompare(b.name))
}

/** 기록 목록 순서: 센 순(세기 큰 것 → 최근) · 일자 순(최근부터) */
export function sortRecs(recs: Row[], by: 'sev' | 'date'): Row[] {
  const date = (a: Row, b: Row) =>
    String(b.started_at ?? b.local_date).localeCompare(String(a.started_at ?? a.local_date))
  return [...recs].sort(by === 'date' ? date : (a, b) => (sevOf(b) ?? 0) - (sevOf(a) ?? 0) || date(a, b))
}

/** 그날 약: 시각이 지난 회차 수 · 먹은 수 · 기록 없는 회차 */
export interface DayDose {
  date: string
  total: number
  taken: number
  missing: { id: string; name: string; time: string }[]
  /** 약 묶음마다: 시각이 지난 회차 수 · 기록 없는 회차 수(진료 한 장의 묶음 줄) */
  bundles?: Record<string, { total: number; none: number }>
}

/** 기간 안 묶음마다 합(시각이 지난 회차 · 기록 없는 회차) */
export function bundleSum(days: DayDose[], r: Range): Record<string, { total: number; none: number }> {
  const out: Record<string, { total: number; none: number }> = {}
  for (const d of days.filter((x) => inR(x.date, r)))
    for (const [id, v] of Object.entries(d.bundles ?? {})) {
      const o = (out[id] ??= { total: 0, none: 0 })
      o.total += v.total
      o.none += v.none
    }
  return out
}

export function doseSum(days: DayDose[], r: Range) {
  const ds = days.filter((d) => inR(d.date, r))
  return {
    total: ds.reduce((a, d) => a + d.total, 0),
    taken: ds.reduce((a, d) => a + d.taken, 0),
    missing: ds.reduce((a, d) => a + d.missing.length, 0),
  }
}

/** '약 안 적음' 줄: 칸마다 기록 없는 회차 수 */
export const missCells = (days: DayDose[], bks: Bucket[]) => bks.map((b) => doseSum(days, b).missing)

/** 세기 숫자 표기: 소수 한 자리('/5' 없이) */
export const sevText = (n: number | null) => (n === null ? '모름' : Number.isInteger(n) ? String(n) : n.toFixed(1))

export const rangeText = (r: Range) => {
  const f = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`
  return r.from === r.to
    ? f(r.from)
    : `${f(r.from)} ~ ${r.from.slice(0, 7) === r.to.slice(0, 7) ? `${Number(r.to.slice(8))}일` : f(r.to)}`
}
