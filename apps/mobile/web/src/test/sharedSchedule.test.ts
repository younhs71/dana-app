import { describe, expect, it } from 'vitest'
import { askedItems, bundleSchedules } from '../data/medPeriod'
import { ownersOn, plan, type ScheduleRow } from '../data/planner'
import { todayIso } from '../data/store'

/** D-1226-54: 같은 때에 따로 넣은 두 처방 — 일정 하나(나중 묶음 b), 약은 묶음 a · b */
const day = todayIso()
const schedule = {
  id: 's',
  bundle_id: 'b',
  slot: 'dinner',
  fixed_time: null,
  alert_mode: 'sound',
  starts_date: day,
  ends_date: null,
} as ScheduleRow
const meds = [
  { id: 'm1', bundle_id: 'a' },
  { id: 'm2', bundle_id: 'b' },
]
const items = [
  { id: 'i1', schedule_id: 's', medication_id: 'm1' },
  { id: 'i2', schedule_id: 's', medication_id: 'm2' },
]
const ring = (active: string[], paused: string[] = []) =>
  plan(
    day,
    ownersOn(day, [schedule], items, meds, new Set(active)),
    {},
    [],
    paused.map((bundle_id) => ({ bundle_id, starts_date: day, ends_date: day })),
  ).map((d) => d.bundleId)
const names = (rows: { medication_id: string }[]) => rows.map((i) => i.medication_id)

describe('함께 쓰는 일정', () => {
  it('어느 한 묶음을 그만두거나 쉬어도 남은 약이 있으면 울린다', () => {
    expect(ring(['a', 'b'])).toEqual(['b'])
    expect(ring(['a'])).toEqual(['a'])
    expect(ring(['b'])).toEqual(['b'])
    expect(ring(['a', 'b'], ['b'])).toEqual(['a'])
    expect(ring(['a', 'b'], ['a'])).toEqual(['b'])
  })
  it('둘 다 그만두거나 쉬면 울리지 않는다', () => {
    expect(ring([])).toEqual([])
    expect(ring(['a', 'b'], ['a', 'b'])).toEqual([])
    expect(ring(['a'], ['a'])).toEqual([])
  })
  it('목록에는 그만 먹는 · 쉬는 약이 없다', () => {
    const b = (id: string, status: string) => ({ id, status })
    expect(names(askedItems(items, meds, [b('a', 'active'), b('b', 'ended')], [], day))).toEqual(['m1'])
    const pause = { id: 'p', bundle_id: 'a', starts_date: day, ends_date: day }
    expect(names(askedItems(items, meds, [], [pause], day))).toEqual(['m2'])
  })
  it('앞 묶음도 그 일정을 보고, 끝날은 제 약 줄 기준', () => {
    const ended = items.map((i) => (i.id === 'i1' ? { ...i, ends_date: '2026-01-01' } : i))
    const [a] = bundleSchedules('a', [schedule as never], ended, meds)
    expect([a.shared, a.ends_date]).toEqual([true, '2026-01-01'])
    const [own] = bundleSchedules('b', [schedule as never], ended, meds)
    expect([own.shared, own.ends_date]).toEqual([true, null])
  })
})
