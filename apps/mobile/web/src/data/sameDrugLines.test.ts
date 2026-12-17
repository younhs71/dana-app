import { describe, expect, it } from 'vitest'
import { parseEnvelope, readUsage } from './envelope'
import { checkNames } from './drugDict'
import { cells, fromRead, pending, toRows, totalCount, totalTimes } from './medDraft'

// D-B3-05 · 희성님 12/18 '약 하나로 합치기': 같은 약이 처방전에 여러 줄(가상 약 이름)
const L = (...t: string[]) => t.map((text, i) => ({ text, x: 0, y: i * 40, h: 20 }))
const TABLE = L(
  '처방 의약품의 명칭 1회투약량 1일투여횟수 총투약일수 용법',
  '664602220 (약) 약가 정 [75mcg] 1 TAB 1 206 206 TAB 1일 1회, 아침 식사 전 복용',
  '652500120 (약) 약다 정 [0.1mg] 0.5 TAB 1 103 103 TAB 1일 1회, 취침전 복용',
  '642105020 (약) 약마 정 [5mg] 0.5 TAB 2 206 206 TAB 1일 2회, 아침, 저녁 식사 후 복용',
  '652500120 (약) 약다 정 [0.1mg] 0.5 TAB 1 30 15 TAB 증상 발현시 복용',
  '652500120 (약) 약다 정 [0.1mg] 0.5 TAB 2 206 206 TAB 1일 2회, 점심, 저녁 식사 후 복용',
)
const base = { startDate: '2026-12-18', firstSlot: 'morning' as const }

describe('용법 글 → 칸(readUsage)', () => {
  it('칸 · 식전 · 필요할 때', () => {
    expect(readUsage('1일 1회, 취침전 복용', 1)).toMatchObject({ slots: ['bedtime'], prn: false })
    expect(readUsage('1일 1회, 아침 식사 전 복용', 1)?.slots).toEqual(['before_breakfast'])
    expect(readUsage('1일 1회 공복', 1)?.slots).toEqual(['before_breakfast'])
    expect(readUsage('1일 2회, 점심, 저녁 식사 후', 2)).toMatchObject({ slots: ['lunch', 'dinner'], before: [] })
    expect(readUsage('1일 3회 아침 점심 저녁', 3)?.slots).toEqual(['morning', 'lunch', 'dinner'])
    expect(readUsage('증상 발현시 복용', 1)).toMatchObject({ slots: [], prn: true })
  })
  it('점심 · 저녁 식전은 식전 칸으로 표시(ER-08)', () => {
    expect(readUsage('1일 2회 점심, 저녁 식사 30분 전', 2)?.before).toEqual(['lunch', 'dinner'])
    expect(readUsage('1일 1회 저녁 식전', 1)?.before).toEqual(['dinner'])
  })
  it('하루 횟수와 칸 수가 다르면 칸을 믿지 않음', () => {
    expect(readUsage('1일 3회 아침 식후', 3)?.slots).toEqual([])
    expect(readUsage('1일 3회 식후 30분', 3)).toBeUndefined()
  })
})

describe('같은 약 여러 줄 → 약 하나(D-B3-05)', () => {
  const env = parseEnvelope(TABLE, '2026-12-18')
  const { draft } = fromRead(env, checkNames(env, null), null, base)
  const da = draft.meds.filter((m) => m.name.startsWith('약다정'))

  it('읽기: 줄마다 1회 양 · 횟수 · 며칠분 · 칸이 그대로', () => {
    const rows = env.meds.filter((m) => m.name === '약다정 0.1mg')
    expect(rows.map((m) => [m.amount, m.times, m.days])).toEqual([
      [0.5, 1, 103],
      [0.5, 1, 30],
      [0.5, 2, 206],
    ])
    expect(rows.map((m) => m.when?.slots)).toEqual([['bedtime'], [], ['lunch', 'dinner']])
  })

  it('약 카드는 하나(정해진 시간) + 같은 이름 필요할 때 하나', () => {
    expect(da).toHaveLength(2)
    const [daily, prn] = da
    expect(daily.prn).toBeFalsy()
    expect(daily.days).toBe(206)
    expect(daily.lines.map((l) => [l.slot, l.amount, l.days ?? daily.days])).toEqual([
      ['lunch', 0.5, 206],
      ['dinner', 0.5, 206],
      ['bedtime', 0.5, 103],
    ])
    expect(prn.prn).toEqual({ maxPerDay: 1 })
    expect(prn.days).toBeNull()
  })

  it('총 횟수 · 총 개수는 줄마다 며칠분으로', () => {
    const daily = da[0]
    expect(totalTimes(daily)).toBe(206 + 206 + 103)
    expect(totalCount(daily)).toBe((206 + 206 + 103) * 0.5)
  })

  it('다른 약은 용법 글의 칸으로(아침 식전 · 아침 · 저녁)', () => {
    const slots = (n: string) => draft.meds.find((m) => m.name.startsWith(n))!.lines.map((l) => l.slot)
    expect(slots('약가정')).toEqual(['before_breakfast'])
    expect(slots('약마정')).toEqual(['morning', 'dinner'])
  })

  it('MN31 칸 카드: 자기 전 줄만 103일, 필요할 때 칸은 맨 아래', () => {
    const cs = cells(draft)
    const bed = cs.find((c) => c.slot === 'bedtime')!
    const it = bed.items.find((x) => x.med.name.startsWith('약다정'))!
    expect(it.line?.days).toBe(103)
    expect(cs[cs.length - 1].prn).toBe(true)
    expect(
      pending(draft)
        .map((p) => p.text)
        .sort(),
    ).toEqual(['약가정 75mcg 며칠분(206일)', '약다정 0.1mg 며칠분(206일)', '약마정 5mg 며칠분(206일)'].sort())
  })

  it('저장: 약 하나 · 짧은 줄만 그 줄 끝날(schedule_item.ends_date)', () => {
    const rows = toRows(draft, 'p1')
    const daily = da[0]
    const items = rows.items.filter((i) => i.medication_id === daily.id)
    expect(items).toHaveLength(3)
    const bedSched = rows.schedules.find((s) => s.slot === 'bedtime')!
    const bed = items.find((i) => i.schedule_id === bedSched.id)!
    expect(bed.ends_date).toBe('2027-03-30') // 12/18부터 103일째
    expect(items.filter((i) => i.ends_date === null)).toHaveLength(2)
    const med = rows.meds.find((m) => m.id === daily.id)!
    expect(med.days_supply).toBe(206)
    expect(med.remaining).toBe(257.5)
    expect(rows.prn).toHaveLength(1)
  })

  it('칸이 겹치면 합치지 않음(사람이 정함)', () => {
    const e = parseEnvelope(
      L(
        '처방 의약품의 명칭 1회투약량 1일투여횟수 총투약일수 용법',
        '(약) 약자 정 [5mg] 1 TAB 1 30 30 TAB 1일 1회 아침',
        '(약) 약자 정 [5mg] 0.5 TAB 1 10 10 TAB 1일 1회 아침',
      ),
      '2026-12-18',
    )
    const { draft: d } = fromRead(e, checkNames(e, null), null, base)
    expect(d.meds).toHaveLength(2)
  })
})
