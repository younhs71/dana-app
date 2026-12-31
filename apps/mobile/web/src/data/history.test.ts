import { describe, expect, it } from 'vitest'
import type { Row } from '../bridge/core'
import {
  before,
  buckets,
  daySplit,
  daysIn,
  doseSum,
  glance,
  missCells,
  painCells,
  placeTable,
  rangeText,
  recsIn,
  sevText,
  sortRecs,
  unitOf,
  WHEN_HOURS,
  whenOf,
  type DayDose,
} from './history'

/** 지난 기록 숫자 계산(화면명세 v4.35 '지난 기록 공통') */
const rec = (date: string, sev: number | null, place = '머리', at = '09:00'): Row =>
  ({
    id: `${date}${at}${place}`,
    local_date: date,
    severity: sev,
    place_name: place,
    started_at: `${date}T${at}:00`,
  }) as Row
const week = { from: '2026-12-01', to: '2026-12-07' }
const month = { from: '2026-11-08', to: '2026-12-07' }

describe('지난 기록 계산 (UT-HX)', () => {
  it('UT-HX-01: 흐름 단위 — 7일 = 날, 8~60일 = 주, 그보다 길면 달', () => {
    expect(unitOf(week)).toBe('day')
    expect(unitOf(month)).toBe('week')
    expect(unitOf({ from: '2026-10-09', to: '2026-12-07' })).toBe('week')
    expect(unitOf({ from: '2026-09-09', to: '2026-12-07' })).toBe('month')
  })
  it('UT-HX-02: 앞 기간은 같은 길이의 바로 앞', () => {
    expect(daysIn(month)).toBe(30)
    expect(before(week)).toEqual({ from: '2026-11-24', to: '2026-11-30' })
    expect(before(month)).toEqual({ from: '2026-10-09', to: '2026-11-07' })
  })
  it('UT-HX-03: 칸 나누기 — 날 7칸 · 주 5칸(끝 주는 기간 끝에서 자름) · 달은 달 이름', () => {
    expect(buckets(week).map((b) => b.label)).toEqual(['화 1', '수 2', '목 3', '금 4', '토 5', '일 6', '월 7'])
    const w = buckets(month)
    expect(w.map((b) => b.label)).toEqual(['11/8\n~14', '11/15\n~21', '11/22\n~28', '11/29\n~12/5', '12/6\n~7'])
    // 오늘을 주면 가까운 두 주는 이름으로. 주는 달력의 일~토(기간 끝에서 자름)
    const near = buckets({ from: '2026-12-09', to: '2026-12-22' }, 'week', '2026-12-22')
    expect(near.map((b) => b.label)).toEqual(['12/9\n~12', '지난주\n13~19', '이번 주\n20~'])
    expect(w[4]).toMatchObject({ from: '2026-12-06', to: '2026-12-07' })
    expect(buckets({ from: '2026-09-09', to: '2026-12-07' }).map((b) => b.label)).toEqual([
      '9월',
      '10월',
      '11월',
      '12월',
    ])
  })
  it('UT-HX-04: 막대 값 — 횟수, 세기는 날 · 주 모두 평균(세기 모름 빼고, R-1227-03)', () => {
    const recs = [rec('2026-12-01', 2), rec('2026-12-01', 4, '머리', '20:00'), rec('2026-12-03', null)]
    const day = painCells(recs, buckets(week))
    expect(day[0]).toEqual({ n: 2, sev: 3 })
    expect(day[2]).toEqual({ n: 1, sev: 0 })
    expect(painCells(recs, [{ ...week, label: '' }])[0]).toEqual({ n: 3, sev: 3 })
  })
  it('UT-HX-05: 한눈에 — 아픈 횟수 · 아픈 날 · 세기 평균 · 가장 센 기록, 지운 기록과 다른 곳은 빠짐', () => {
    const all = [
      rec('2026-12-01', 2),
      rec('2026-12-01', 4, '배'),
      rec('2026-12-05', 3),
      { ...rec('2026-12-06', 5), deleted_at: 'x' } as Row,
      rec('2026-11-20', 5),
    ]
    const g = glance(recsIn(all, week))
    expect(g).toMatchObject({ count: 3, days: 2, avg: 3 })
    expect(g.top?.severity).toBe(4)
    expect(glance(recsIn(all, week, '머리')).count).toBe(2)
    expect(glance([]).avg).toBeNull()
  })
  it('UT-HX-06: 날짜 나눔 — 아픈 날 · 없었어요 · 안 적은 날의 합 = 기간 일수(D-084: 아픈 곳 적은 날은 없었어요로 안 셈)', () => {
    const none = [
      { local_date: '2026-12-01' },
      { local_date: '2026-12-02' },
      { local_date: '2026-11-01' },
    ] as unknown as Row[]
    expect(daySplit([rec('2026-12-01', 2)], none, week)).toEqual({ pain: 1, none: 1, blank: 5 })
  })
  it('UT-HX-07: 주로 언제 5칸 · 아픈 곳마다 표(이번 많은 순, 앞 기간 횟수 나란히)', () => {
    const cur = [
      rec('2026-12-01', 2, '머리', '07:00'),
      rec('2026-12-02', 4, '머리', '12:00'),
      rec('2026-12-02', 3, '배', '23:00'),
    ]
    expect(whenOf(cur)).toEqual([1, 1, 0, 0, 1])
    expect(placeTable(cur, [rec('2026-11-25', 1, '배')])).toEqual([
      { name: '머리', cur: 2, prev: 0, avg: 3 },
      { name: '배', cur: 1, prev: 1, avg: 3 },
    ])
  })
  it('UT-HX-20: 주로 언제 칸의 시간 글이 나누는 기준과 같다(R-1228-02)', () => {
    for (let h = 0; h < 24; h++) {
      const at = whenOf([rec('2026-12-01', 2, '머리', `${String(h).padStart(2, '0')}:00`)]).indexOf(1)
      const [from, to] = WHEN_HOURS[at].match(/\d+/g)!.map(Number)
      expect(from < to ? h >= from && h < to : h >= from || h < to).toBe(true)
    }
  })
  it('UT-HX-08: 기록 목록 — 센 순(같으면 최근부터) · 일자 순', () => {
    const recs = [rec('2026-12-01', 4), rec('2026-12-05', 2), rec('2026-12-03', 4)]
    expect(sortRecs(recs, 'sev').map((r) => r.local_date)).toEqual(['2026-12-03', '2026-12-01', '2026-12-05'])
    expect(sortRecs(recs, 'date').map((r) => r.local_date)).toEqual(['2026-12-05', '2026-12-03', '2026-12-01'])
  })
  it('UT-HX-09: 약 — 먹었어요 n/m · 안 적음, 칸마다 안 적은 횟수', () => {
    const days: DayDose[] = [
      { date: '2026-12-01', total: 3, taken: 3, missing: [] },
      {
        date: '2026-12-02',
        total: 3,
        taken: 1,
        missing: [
          { id: 'a', name: '낮 약', time: '12:30' },
          { id: 'b', name: '저녁 약', time: '19:00' },
        ],
      },
      { date: '2026-11-30', total: 3, taken: 0, missing: [] },
    ]
    expect(doseSum(days, week)).toEqual({ total: 6, taken: 4, missing: 2 })
    expect(missCells(days, buckets(week)).slice(0, 3)).toEqual([0, 2, 0])
  })
  it('UT-HX-10: 표기 — 세기는 "/5" 없이, 기간 글', () => {
    expect([sevText(3), sevText(3.25), sevText(null)]).toEqual(['3', '3.3', '모름'])
    expect(rangeText(week)).toBe('12월 1일 ~ 7일')
    expect(rangeText(month)).toBe('11월 8일 ~ 12월 7일')
  })
})
