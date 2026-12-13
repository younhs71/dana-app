import { describe, expect, it } from 'vitest'
import { plan, runsOn, type ScheduleRow } from './planner'
import { dayOff } from './holidays'

const morning: ScheduleRow = {
  id: 's1',
  bundle_id: 'b1',
  slot: 'morning',
  fixed_time: null,
  alert_mode: 'sound',
  starts_date: '2026-12-01',
  ends_date: null,
}
const fixed: ScheduleRow = { ...morning, id: 's2', bundle_id: 'b2', slot: null, fixed_time: '14:00' }

describe('UT-COM-03 회차 계산(폰 DosePlanner와 같은 규칙)', () => {
  it('생활 시간을 따라가고 직접 시각은 그대로', () => {
    const p = plan('2026-12-04', [fixed, morning], { morning: '07:30' }, [])
    expect(p.map((d) => [d.scheduleId, d.time])).toEqual([
      ['s1', '07:30'],
      ['s2', '14:00'],
    ])
  })
  it('일·학교 시간은 평일만 조용히', () => {
    const school = { weekdays: 31, start_time: '09:00', end_time: '15:00' }
    expect(plan('2026-12-04', [fixed], {}, [school])[0].quiet).toBe(true) // 금
    expect(plan('2026-12-05', [fixed], {}, [school])[0].quiet).toBe(false) // 토
  })
  it('기간 밖은 없음', () => {
    expect(plan('2026-11-30', [morning], {}, [])).toEqual([])
    expect(plan('2026-12-04', [{ ...morning, ends_date: '2026-12-03' }], {}, [])).toEqual([])
  })
})

describe('알림 쉬기(M10)', () => {
  it('쉬는 묶음·기간에는 회차가 없다, 모든 약(null)도', () => {
    const one = [{ bundle_id: 'b1', starts_date: '2026-12-04', ends_date: '2026-12-05' }]
    expect(plan('2026-12-04', [fixed, morning], {}, [], one).map((d) => d.scheduleId)).toEqual(['s2'])
    expect(plan('2026-12-06', [fixed, morning], {}, [], one)).toHaveLength(2)
    const all = [{ bundle_id: null, starts_date: '2026-12-04', ends_date: '2026-12-04' }]
    expect(plan('2026-12-04', [fixed, morning], {}, [], all)).toHaveLength(0)
  })
})

describe('특수 주기(MN321a · 데이터 사전 v4.1)', () => {
  const base = { id: 'r', bundle_id: 'b', slot: 'morning' as const, fixed_time: null, alert_mode: 'sound' as const }
  const s = (k: ScheduleRow['repeat_kind'], x: Partial<ScheduleRow> = {}): ScheduleRow => ({
    ...base,
    starts_date: '2026-12-01',
    ends_date: null,
    repeat_kind: k,
    ...x,
  })
  it('UT-MN321a-01 이틀에 한 번 · 요일 · n주마다 · 기간 지정 · 매달', () => {
    expect(runsOn(s('every_n_days', { repeat_n: 2 }), '2026-12-03')).toBe(true)
    expect(runsOn(s('every_n_days', { repeat_n: 2 }), '2026-12-04')).toBe(false)
    expect(runsOn(s('weekdays', { repeat_weekdays: 1 | 4 }), '2026-12-07')).toBe(true)
    expect(runsOn(s('weekdays', { repeat_weekdays: 1 | 4 }), '2026-12-08')).toBe(false)
    expect(runsOn(s('every_n_weeks', { repeat_n: 2 }), '2026-12-15')).toBe(true)
    expect(runsOn(s('every_n_weeks', { repeat_n: 2 }), '2026-12-08')).toBe(false)
    expect(runsOn(s('cycle_days', { repeat_day_from: 10, repeat_day_to: 23 }), '2026-12-10')).toBe(true)
    expect(runsOn(s('cycle_days', { repeat_day_from: 10, repeat_day_to: 23 }), '2026-12-09')).toBe(false)
    expect(runsOn(s('month_days', { repeat_day_from: 10, repeat_day_to: 23 }), '2027-01-23')).toBe(true)
    expect(runsOn(s('month_days', { repeat_day_from: 10, repeat_day_to: 23 }), '2027-01-24')).toBe(false)
    expect(plan('2026-12-04', [s('every_n_days', { repeat_n: 2 })], {}, [])).toHaveLength(0)
  })
  it('UT-MN7-01 공휴일은 주말 시각(CR-13)', () => {
    expect(dayOff('2026-12-25')).toBe(true)
    expect(dayOff('2026-12-24')).toBe(false)
    expect(dayOff('2026-12-26')).toBe(true)
  })
})
