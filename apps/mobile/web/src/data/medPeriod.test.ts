import { describe, expect, it } from 'vitest'
import type { Row } from '../bridge/core'
import { liveItems } from './medDraft'
import { itemPeriodFrom, medLastDay, stopMed, stoppedMedIds } from './medPeriod'
import { supply } from './supply'

const r = (o: Record<string, unknown>) => o as Row
const meds = [
  r({ id: 'A', bundle_id: 'b', name: 'A약', ends_date: '2026-12-31' }),
  r({ id: 'B', bundle_id: 'b', name: 'B약', ends_date: '2026-12-20' }),
]
const items = [
  r({ id: 'iA', schedule_id: 's', medication_id: 'A', starts_date: '2026-12-01', ends_date: null }),
  r({ id: 'iB', schedule_id: 's', medication_id: 'B', starts_date: '2026-12-01', ends_date: null }),
]
const schedules = [r({ id: 's', bundle_id: 'b', starts_date: '2026-12-01', ends_date: '2026-12-31' })]

function fake(rows: Row[]) {
  const out: { table: string; row: Record<string, unknown> }[] = []
  return {
    out,
    write: async (table: string, row: Record<string, unknown>) => {
      out.push({ table, row })
      const hit = rows.find((x) => x.id === row.id)
      if (hit) Object.assign(hit, row)
    },
  }
}

describe('A-2 약마다 기간(schedule_item)', () => {
  it('UT-HOLD-A2-01 B약만 그만: B약 일정 줄만 끝나고 A약 · 일정(알림 시각)은 그대로', async () => {
    const its = items.map((x) => r({ ...x }))
    const sc = schedules.map((x) => r({ ...x }))
    const st = fake([...its, ...sc])
    await stopMed(st, 'B', '2026-12-13', its, sc, meds)
    expect(st.out).toEqual([{ table: 'schedule_item', row: { id: 'iB', ends_date: '2026-12-13' } }])
    expect(liveItems(its, meds, '2026-12-13').map((i) => i.medication_id)).toEqual(['A', 'B'])
    expect(liveItems(its, meds, '2026-12-14').map((i) => i.medication_id)).toEqual(['A'])
    expect(stoppedMedIds(its, '2026-12-14')).toEqual(new Set(['B']))
    expect(medLastDay(meds[1], its)).toBe('2026-12-13')
    expect(medLastDay(meds[0], its)).toBe('2026-12-31')
  })
  it('그 때의 마지막 약을 그만 먹으면 일정도 같은 날 끝(빈 알림 없음)', async () => {
    const its = items.map((x) => r({ ...x }))
    const sc = schedules.map((x) => r({ ...x }))
    const st = fake([...its, ...sc])
    await stopMed(st, 'A', '2026-12-10', its, sc, meds)
    await stopMed(st, 'B', '2026-12-12', its, sc, meds)
    expect(sc[0].ends_date).toBe('2026-12-12')
  })
  it('약 떨어지는 날이 지나도 빠지고, 시작 전 약은 아직 안 듦', () => {
    const its = [...items, r({ id: 'iC', schedule_id: 's', medication_id: 'C', starts_date: '2026-12-21' })]
    const all = [...meds, r({ id: 'C', bundle_id: 'b', ends_date: null })]
    expect(liveItems(its, all, '2026-12-20').map((i) => i.medication_id)).toEqual(['A', 'B'])
    expect(liveItems(its, all, '2026-12-21').map((i) => i.medication_id)).toEqual(['A', 'C'])
  })
  it('남은 양 줄은 그만 먹은 약을 빼고 본다', () => {
    const its = items.map((x) => (x.medication_id === 'B' ? r({ ...x, ends_date: '2026-12-12' }) : x))
    const s = supply(meds, [], '2026-12-13', 0, [], its)
    expect(s.soon?.id).toBe('A')
  })
  it("'이후 모두' 나누기: 새 일정 줄은 그만 먹는 날 그대로, 시작은 나눈 다음 날 이후", () => {
    expect(itemPeriodFrom(r({ starts_date: '2026-12-01', ends_date: '2026-12-20' }), '2026-12-14')).toEqual({
      starts_date: '2026-12-14',
      ends_date: '2026-12-20',
    })
  })
})
