import { describe, expect, it } from 'vitest'
import {
  DAILY,
  amountText,
  draftEnd,
  firstSlotAfter,
  linesFor,
  liveItems,
  overlaps,
  slotsForTimes,
  toRows,
  totalCount,
  totalTimes,
  type Draft,
  type DraftMed,
} from './medDraft'

const med = (id: string, name: string, days: number, slots = ['morning', 'dinner'] as const): DraftMed => ({
  id,
  name,
  unit: '정',
  days,
  repeat: DAILY,
  lines: linesFor([...slots], 1),
})
const draft = (meds: DraftMed[]): Draft => ({
  meds,
  startDate: '2026-12-07',
  firstSlot: 'morning',
  dept: '내과',
  hospital: null,
  received: '2026-12-07',
  fromPhoto: false,
})

describe('B3 새 약 등록 계산(medDraft)', () => {
  it('CR-08 첫 복용 칸: 오후 4시 등록이면 저녁', () => {
    expect(firstSlotAfter('2026-12-07T16:00')).toBe('dinner')
    expect(firstSlotAfter('2026-12-07T06:00')).toBe('morning')
    expect(firstSlotAfter('2026-12-07T23:30')).toBe('bedtime')
  })

  it('CR-03 하루 횟수 → 기본 칸', () => {
    expect(slotsForTimes(2)).toEqual(['morning', 'dinner'])
    expect(slotsForTimes(4)).toHaveLength(4)
    expect(slotsForTimes(null)).toEqual([])
  })

  it('CR-05 · CR-06 총 횟수 · 개수, ½ 단위 표시', () => {
    const m = med('a', 'A약', 7)
    m.lines[1].amount = 0.5
    expect(totalTimes(m)).toBe(14)
    expect(totalCount(m)).toBe(10.5)
    expect(amountText(0.5)).toBe('½정')
    expect(amountText(1.5)).toBe('1½정')
    expect(amountText(2)).toBe('2정')
  })

  it('CR-09 끝나는 날은 묶음에서 가장 늦은 약', () => {
    const d = draft([med('a', 'A약', 3), med('b', 'B약', 7)])
    expect(draftEnd(d)).toEqual({ date: '2026-12-13', by: 'B약' })
  })

  it('CR-11 같은 시간 칸은 일정 하나, 약은 item으로 · 같은 입력이면 같은 id', () => {
    const d = draft([med('a', 'A약', 3), med('b', 'B약', 7)])
    const r = toRows(d, 'p1')
    expect(r.schedules).toHaveLength(2)
    expect(r.items).toHaveLength(4)
    const morning = r.schedules.find((s) => s.slot === 'morning')!
    expect(morning.ends_date).toBe('2026-12-13')
    expect(r.meds.find((m) => m.id === 'a')!.ends_date).toBe('2026-12-09')
    expect(toRows(d, 'p1').bundle.id).toBe(r.bundle.id)
  })

  it('CR-10 필요할 때 약은 일정 없이 prn_rule', () => {
    const p = { ...med('c', 'C약', 5), prn: { maxPerDay: 3 } }
    const r = toRows(draft([p]), 'p1')
    expect(r.schedules).toHaveLength(0)
    expect(r.prn[0]).toMatchObject({ medication_id: 'c', max_per_day: 3 })
    expect(r.meds[0].ends_date).toBeNull()
  })

  it('BR-07 먹는 중인 같은 약만 겹침으로 본다', () => {
    const d = draft([med('a', 'A약', 3)])
    const cur = [
      { id: 'o1', name: 'A약', ends_date: '2026-12-10' },
      { id: 'o2', name: 'B약', ends_date: '2026-12-10' },
    ]
    const o = overlaps(d, cur, '2026-12-07')
    expect(o).toHaveLength(1)
    expect(o[0].leftTimes).toBe(4)
    expect(overlaps(d, [{ id: 'o3', name: 'A약', ends_date: '2026-12-01' }], '2026-12-07')).toHaveLength(0)
  })

  it('끝난 약은 그날 회차 약 목록에서 빠진다', () => {
    const items = [
      { id: 'i1', medication_id: 'a' },
      { id: 'i2', medication_id: 'b' },
    ]
    const meds = [
      { id: 'a', ends_date: '2026-12-09' },
      { id: 'b', ends_date: '2026-12-13' },
    ]
    expect(liveItems(items, meds, '2026-12-10').map((i) => i.id)).toEqual(['i2'])
  })
})
