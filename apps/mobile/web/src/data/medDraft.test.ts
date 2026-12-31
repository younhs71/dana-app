import { describe, expect, it } from 'vitest'
import type { Slot } from './planner'
import {
  DAILY,
  amountText,
  cellName,
  draftEnd,
  firstSlotAfter,
  firstStart,
  firstText,
  retimeStart,
  fromRead,
  linesFor,
  liveItems,
  overlaps,
  pending,
  shortName,
  shownFirstSlot,
  slotsForTimes,
  timeInName,
  tonightStart,
  toRows,
  totalCount,
  totalTimes,
  type Cell,
  type Draft,
  type DraftMed,
} from './medDraft'

const med = (id: string, name: string, days: number, slots: readonly Slot[] = ['morning', 'dinner']): DraftMed => ({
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
    expect(firstSlotAfter('2026-12-07T23:30')).toBeNull()
  })

  it('UT-MN31-CR08 D-1226-21 자기 전까지 지난 뒤 등록하면 다음 날부터 총 횟수 모두', () => {
    const m = med('a', 'A약', 3, ['bedtime'])
    const at = (now: string) => ({ ...draft([m]), ...firstStart(now) })
    const late = at('2026-12-26T22:05')
    expect(late).toMatchObject({ startDate: '2026-12-27', firstSlot: 'morning' })
    expect(shownFirstSlot(late, '2026-12-26')).toBe('bedtime')
    expect(draftEnd(late).date).toBe('2026-12-29')
    expect(toRows(late, 'p1').schedules[0]).toMatchObject({ starts_date: '2026-12-27', ends_date: '2026-12-29' })
    // 자기 전이 아직이면 오늘부터 그대로
    expect(at('2026-12-26T19:30')).toMatchObject({ startDate: '2026-12-26', firstSlot: 'bedtime' })
    // 네 번 먹는 약도 다음 날 아침부터(하루 더 밀리지 않음)
    const all = {
      ...draft([med('b', 'B약', 2, ['morning', 'lunch', 'dinner', 'bedtime'])]),
      ...firstStart('2026-12-26T23:50'),
    }
    expect(toRows(all, 'p1').schedules.every((x) => x.starts_date === '2026-12-27')).toBe(true)
    expect(shownFirstSlot(all, '2026-12-26')).toBe('morning')
  })

  it('D-1226-94 자기 전이 지났어도 직접 시각이 오늘 남아 있으면 오늘부터', () => {
    const now = '2026-12-26T23:00'
    const line = (time: string) => ({ id: time, slot: null, time, meal: 'any' as const, amount: 1 })
    const m = { ...med('a', 'A약', 3, ['bedtime']), lines: [...linesFor(['bedtime'], 1), line('08:30'), line('23:30')] }
    const raw = { ...draft([m]), ...firstStart(now) }
    const d = tonightStart(raw, now)
    expect(d).toMatchObject({ startDate: '2026-12-26', passed: '23:00' })
    expect(firstText(d, '2026-12-26')).toBe('오후 11:30')
    // 남은 시각만 오늘부터, 지난 줄은 내일부터 — 줄마다 3번씩 모두
    const by = Object.fromEntries(
      toRows(d, 'p1').schedules.map((x) => [x.fixed_time ?? x.slot, [x.starts_date, x.ends_date]]),
    )
    expect(by).toEqual({
      bedtime: ['2026-12-27', '2026-12-29'],
      '08:30': ['2026-12-27', '2026-12-29'],
      '23:30': ['2026-12-26', '2026-12-28'],
    })
    // 그새 시각이 지났거나, 그 약을 뺐거나, 사람이 내일로 골랐으면 내일부터
    expect(tonightStart(d, '2026-12-26T23:31').startDate).toBe('2026-12-27')
    expect(tonightStart({ ...d, meds: [med('b', 'B약', 3)] }, now)).toMatchObject({
      startDate: '2026-12-27',
      firstSlot: 'morning',
    })
    expect(tonightStart({ ...raw, startPicked: true }, now).startDate).toBe('2026-12-27')
    // 낮에는 바뀌지 않고, 오늘 먹는 날이 아닌 약(12/26은 토요일, 월요일만)은 세지 않는다
    const noon = { ...draft([m]), ...firstStart('2026-12-26T12:00') }
    expect(tonightStart(noon, '2026-12-26T12:00')).toBe(noon)
    const monday = { ...m, repeat: { kind: 'weekdays' as const, weekdays: 1 } }
    expect(tonightStart({ ...raw, meds: [monday] }, now).startDate).toBe('2026-12-27')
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

  it('UT-MN31-CR09 D-B4-07 아침 지난 뒤 등록한 아침 약 3일분은 다음 날부터 3번(끝나는 날 +1)', () => {
    const m = med('a', 'A약', 3, ['morning'])
    const d = { ...draft([m]), startDate: '2026-12-18', firstSlot: firstSlotAfter('2026-12-18T10:00')! }
    expect(d.firstSlot).toBe('lunch')
    expect(draftEnd(d)).toEqual({ date: '2026-12-21', by: 'A약' })
    const r = toRows(d, 'p1')
    expect(r.meds[0].ends_date).toBe('2026-12-21')
    expect(r.schedules[0]).toMatchObject({ starts_date: '2026-12-19', ends_date: '2026-12-21' })
    expect(r.items[0]).toMatchObject({ starts_date: '2026-12-19', ends_date: null })
  })

  it('UT-MN31-CR09 아침·저녁 약은 저녁 줄이 하루 먼저 끝남(총 횟수 그대로)', () => {
    const m = med('a', 'A약', 3, ['morning', 'dinner'])
    const d = { ...draft([m]), startDate: '2026-12-18', firstSlot: 'lunch' as const }
    const r = toRows(d, 'p1')
    expect(r.meds[0].ends_date).toBe('2026-12-21')
    const by = Object.fromEntries(r.schedules.map((x) => [String(x.slot), x]))
    expect(by.morning).toMatchObject({ starts_date: '2026-12-19', ends_date: '2026-12-21' })
    expect(by.dinner).toMatchObject({ starts_date: '2026-12-18', ends_date: '2026-12-20' })
    const dinnerItem = r.items.find((i) => i.schedule_id === by.dinner.id)
    expect(dinnerItem?.ends_date).toBe('2026-12-20')
  })

  it('UT-MN31-CR09 첫 칸이 아침이면(아직 안 지남) 아침 식전도 그날부터', () => {
    const m = med('a', 'A약', 3, ['before_breakfast', 'morning'])
    const d = { ...draft([m]), startDate: '2026-12-18', firstSlot: 'morning' as const }
    expect(draftEnd(d).date).toBe('2026-12-20')
    expect(toRows(d, 'p1').schedules.every((x) => x.starts_date === '2026-12-18')).toBe(true)
  })

  it('UT-MN31-CR09 아침 = 점심 10:10이면 점심부터 먹는 약은 오늘부터, 이미 지난 아침 약만 내일부터', () => {
    const life = { morning: '10:10', lunch: '10:10' }
    const start = (slot: 'morning' | 'lunch' | 'bedtime', l: Record<string, string> = life) => {
      const d = { ...draft([med('a', 'A약', 3, [slot])]), startDate: '2026-12-28', firstSlot: 'lunch' as const }
      return toRows(d, 'p1', {}, l).schedules[0].starts_date
    }
    expect(start('lunch')).toBe('2026-12-28')
    expect(start('morning')).toBe('2026-12-29')
    // 자기 전을 새벽 1시로 둔 사람: 오늘 새벽은 이미 지났다
    expect(start('bedtime', { ...life, bedtime: '01:00' })).toBe('2026-12-29')
  })

  it('UT-MN31-CR08 생활 시간을 읽은 뒤 첫 복용 칸을 다시 정하고, 고른 값은 그대로 둠', () => {
    const now = '2026-12-28T10:05'
    const life = { morning: '10:10', lunch: '10:20' }
    const auto = { ...draft([med('a', 'A약', 3, ['morning'])]), ...firstStart(now) }
    expect(auto.firstSlot).toBe('lunch')
    const d = retimeStart(auto, now, {}, life)
    expect(d.firstSlot).toBe('morning')
    expect(toRows(d, 'p1', {}, life).schedules[0].starts_date).toBe('2026-12-28')
    expect(retimeStart({ ...auto, firstSlot: 'dinner' }, now, {}, life).firstSlot).toBe('dinner')
    expect(retimeStart({ ...auto, startDate: '2026-12-26' }, now, {}, life).startDate).toBe('2026-12-26')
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

describe('OCR 표시 이름·투약일수 확인', () => {
  it('shortName: 뒤 괄호(성분명)만 빼고 함량은 남김', () => {
    expect(shortName('A약75mg(가나다성분)')).toBe('A약75mg')
    expect(shortName('B약정 (성분 1/2)')).toBe('B약정')
    expect(shortName('C약')).toBe('C약')
    expect(shortName('(괄호뿐)')).toBe('(괄호뿐)')
  })
  const env = { meds: [], timesPerDay: 3, days: null, hospital: null, pharmacy: null, received: null } as never
  const checked = (name: string, days: number | null) =>
    ({ name, amount: 1, unit: '정', times: 3, days, needsCheck: false }) as never
  const base = { startDate: '2026-12-07', firstSlot: 'morning' as const }
  it('읽은 일수 90일 이하는 그대로, 90일 초과는 노랑 확인', () => {
    const { draft: d } = fromRead(
      env,
      [checked('A약', 90), checked('B약', 91), checked('C약', 206), checked('D약', null)],
      null,
      base,
    )
    expect(d.meds.map((m) => Boolean(m.daysCheck))).toEqual([false, true, true, false])
    expect(d.meds.map((m) => m.days)).toEqual([90, 91, 206, null])
  })
  it('노랑 일수는 막지 않고 확인 목록에 짧은 이름으로만 올라감(VR-01)', () => {
    const { draft: d } = fromRead(env, [checked('A약(성분)', 206)], null, base)
    expect(pending(d)).toEqual([{ text: 'A약 며칠분(206일)', medId: d.meds[0].id }])
    expect(d.meds[0].name).toBe('A약(성분)') // 저장 이름은 그대로
  })
  it('용법 글 없이 하루 1 · 2 · 4회로만 정한 칸은 노랑 확인(D-1220-OCR1 · 12/25 4회), 3회 · 용법 글 있는 약은 그대로', () => {
    const med = (name: string, times: number, when?: object) =>
      ({ name, amount: 1, unit: '정', times, days: 3, needsCheck: false, ...(when ? { when } : {}) }) as never
    const { draft: d } = fromRead(
      env,
      [
        med('A약', 1),
        med('B약', 2),
        med('C약', 3),
        med('D약', 1, { slots: ['bedtime'], before: [], prn: false }),
        med('E약', 4),
      ],
      null,
      base,
    )
    expect(d.meds.map((m) => Boolean(m.slotCheck))).toEqual([true, true, false, false, true])
    expect(d.meds[1].lines.map((l) => l.slot)).toEqual(['morning', 'dinner'])
    expect(d.meds[4].lines.map((l) => l.slot)).toEqual(['morning', 'lunch', 'dinner', 'bedtime'])
    expect(pending(d).map((x) => x.text)).toEqual(['A약 먹는 때(추정)', 'B약 먹는 때(추정)', 'E약 먹는 때(추정)'])
  })
})

describe('칸 이름의 시각 표기(D-1226-75)', () => {
  const cell = (c: Partial<Cell>): Cell =>
    ({ key: 'k', slot: null, time: null, meal: 'any', repeat: DAILY, prn: false, items: [], ...c }) as Cell
  it('직접 정한 시각 · 식간은 오전 · 오후로, 칸 이름은 그대로', () => {
    expect(cellName(cell({ time: '01:50' }))).toBe('오전 1:50')
    expect(cellName(cell({ time: '14:30', meal: 'between' }))).toBe('식간 오후 2:30')
    expect(cellName(cell({ time: '12:00', meal: 'before' }))).toBe('점심 식전')
    expect(cellName(cell({ slot: 'morning' }))).toBe('아침')
  })
  it('이름에 시각이 든 칸만 가려낸다(시각을 두 번 적지 않게)', () => {
    expect(timeInName(cell({ time: '01:50' }))).toBe(true)
    expect(timeInName(cell({ time: '12:00', meal: 'before' }))).toBe(false)
    expect(timeInName(cell({ slot: 'morning' }))).toBe(false)
  })
})
