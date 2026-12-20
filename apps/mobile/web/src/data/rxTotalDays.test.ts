import { describe, expect, it } from 'vitest'
import { parseEnvelope, type OcrLine } from './envelope'
import { fromRead, pending } from './medDraft'

// 희성님 12/20: 며칠분 90일 초과 노랑은 총량(며칠분 × 하루 횟수 × 1회 양)과 맞으면 띄우지 않는다(명세 v4.34 MN32)
// 12/13 확정 값 206일·140일 처방(가상 약 이름)
const env = { meds: [], timesPerDay: 1, days: null, hospital: null, pharmacy: null, received: null } as never
const base = { startDate: '2026-12-20', firstSlot: 'morning' as const }
const med = (name: string, amount: number, times: number, days: number | null, total?: number) =>
  ({ name, amount, unit: '정', times, days, needsCheck: false, ...(total !== undefined ? { total } : {}) }) as never

describe('총량이 맞으면 90일 넘어도 노랑 없음', () => {
  const run = (...meds: unknown[]) =>
    fromRead(env, meds as never[], null, base).draft.meds.map((m) => Boolean(m.daysCheck))
  it('206일·140일: 총량 맞음 → 없음, 총량 없음·안 맞음 → 노랑', () => {
    expect(
      run(
        med('A약', 0.5, 1, 206, 103),
        med('B약', 1, 1, 140, 140),
        med('C약', 1, 2, 140, 280),
        med('D약', 1, 1, 206),
        med('E약', 1, 1, 206, 200),
        med('F약', 1, 1, 91, 91),
      ),
    ).toEqual([false, false, false, true, true, false])
  })
  it('90일 이하는 원래 노랑 없음, 안 맞아도 그대로', () => {
    expect(run(med('A약', 1, 3, 30, 10))).toEqual([false])
  })
  it('노랑이 없으면 확인할 것 목록에도 안 올라감', () => {
    const d = fromRead(env, [med('A약', 0.5, 1, 206, 103) as never], null, base).draft
    expect(pending(d).filter((x) => x.text.includes('며칠분'))).toEqual([])
  })
})

describe('처방전 줄에서 총량을 읽어 연결(sameDrugLines 줄 모양 그대로)', () => {
  const line = (text: string, y: number): OcrLine => ({ text, box: { x: 0, y, w: 600, h: 20 } }) as never
  const e = parseEnvelope(
    [
      line('664602220 (약) 약가 정 [75mcg] 1 TAB 1 206 206 TAB 1일 1회, 아침 식사 전 복용', 10),
      line('652500120 (약) 약다 정 [0.1mg] 0.5 TAB 1 103 TAB 1일 1회, 취침전 복용', 40),
      line('642105020 (약) 약마 정 [5mg] 0.5 TAB 2 206 206 TAB 1일 2회, 아침, 저녁 식사 후 복용', 70),
    ],
    '2026-12-20',
  )
  it('총량을 읽은 줄은 total이 붙고 며칠분 206', () => {
    expect(e.meds.map((m) => [m.amount, m.times, m.days, m.total])).toEqual([
      [1, 1, 206, 206],
      [0.5, 1, 206, 103],
      [0.5, 2, 206, 206],
    ])
  })
  it('세 약 모두 총량이 맞아 며칠분 노랑 없음', () => {
    const d = fromRead(e, e.meds.map((m) => ({ ...m, needsCheck: false })) as never[], null, base).draft
    expect(d.meds.map((m) => [m.days, Boolean(m.daysCheck)])).toEqual([
      [206, false],
      [206, false],
      [206, false],
    ])
  })
})
