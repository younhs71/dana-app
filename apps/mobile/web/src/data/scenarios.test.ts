import { describe, expect, it } from 'vitest'
import { candidates, pick, quietNow, type Facts, type ScenarioDef } from './scenarios'

const defs: ScenarioDef[] = [
  ['SC01', 3],
  ['SC02', 3],
  ['SC04', 4],
  ['SC05', 5],
  ['SC07', 3],
  ['SC09', 5],
  ['SC12', 4],
  ['SC08', 4],
  ['SC14', 4],
  ['SC15', 4],
].map(([code, priority]) => ({
  code: String(code),
  priority: Number(priority),
  enabled: true,
  bypass_quiet: false,
  text: '',
  buttons: [],
}))

const base = (over: Partial<Facts> = {}): Facts => ({
  now: new Date('2026-12-05T14:00:00'),
  newMedStarts: [],
  takenToday: [],
  prnDoses: [],
  placeDays: {},
  lastRecordDate: '2026-12-05',
  firstRecordDate: '2026-12-01',
  justAddedBundle: null,
  alarmOk: true,
  sentToday: 0,
  lastKey: {},
  ...over,
})

describe('UT-COM-05 시나리오 엔진', () => {
  it('새 약 시작 1~3일 · 먹고 1시간 뒤(SC01)', () => {
    const f = base({ newMedStarts: ['2026-12-04'], takenToday: [new Date('2026-12-05T12:30:00').toISOString()] })
    expect(candidates(f).map((c) => c.code)).toContain('SC01')
    const tooSoon = base({ newMedStarts: ['2026-12-04'], takenToday: [new Date('2026-12-05T13:30:00').toISOString()] })
    expect(candidates(tooSoon).map((c) => c.code)).not.toContain('SC01')
    const old = base({ newMedStarts: ['2026-11-30'], takenToday: [new Date('2026-12-05T12:00:00').toISOString()] })
    expect(candidates(old).map((c) => c.code)).not.toContain('SC01')
  })

  it('같은 곳 사흘 중 이틀(SC05), 이틀 기록 없음(SC07)', () => {
    const f = base({ placeDays: { 머리: ['2026-12-03', '2026-12-05'] }, lastRecordDate: '2026-12-03' })
    const codes = candidates(f).map((c) => c.code)
    expect(codes).toEqual(expect.arrayContaining(['SC05', 'SC07']))
  })

  it('하루 3개까지, 순위대로, 넘치면 다음으로', () => {
    const f = base({
      sentToday: 1,
      alarmOk: false,
      justAddedBundle: 'b1',
      placeDays: { 배: ['2026-12-04', '2026-12-05'] },
      lastRecordDate: '2026-12-02',
    })
    const { send, held } = pick(defs, f)
    expect(send.map((c) => c.code)).toEqual(['SC07', 'SC04'])
    expect(held.length).toBeGreaterThan(0)
  })

  it('IT-R-038E: 같은 일은 한 번만', () => {
    const f = base({ alarmOk: false, lastKey: { SC12: 'SC12:2026-12' } })
    expect(pick(defs, f).send).toEqual([])
  })

  it('IT-R-038E: 조용한 시간 22~07시는 쌓기만', () => {
    expect(quietNow(new Date('2026-12-05T23:00:00'))).toBe(true)
    expect(quietNow(new Date('2026-12-05T07:00:00'))).toBe(false)
    const f = base({ now: new Date('2026-12-05T23:30:00'), alarmOk: false })
    const r = pick(defs, f)
    expect(r.send).toEqual([])
    expect(r.held.map((c) => c.code)).toEqual(['SC12'])
  })

  it('IT-R-116E: 몸 상태 묻기를 끄면 SC01·SC02를 묻지 않는다(X5)', () => {
    const all = candidates(base({ bodyAsk: false })).map((x) => x.code)
    expect(all).not.toContain('SC01')
    expect(all).not.toContain('SC02')
  })

  it('IT-R-127E: 일주일 전 알림이 잡힌 진료를 지우면 SC14가 오지 않는다', () => {
    const has = (visits: { id: string; at: string }[]) => candidates(base({ visits })).some((x) => x.code === 'SC14')
    expect(has([{ id: 'v1', at: '2026-12-12T10:00' }])).toBe(true)
    expect(has([])).toBe(false)
  })
  it('IT-R-071N: 진료 일주일 전(SC14)·다음 날(SC08), 진료마다 한 번', () => {
    const soon = base({ visits: [{ id: 'v1', at: '2026-12-12T10:00' }] })
    const c = candidates(soon).find((x) => x.code === 'SC14')
    expect(c?.vars?.when).toBe('12월 12일')
    expect(
      candidates(base({ visits: [{ id: 'v1', at: '2026-12-06T10:00' }] })).find((x) => x.code === 'SC14')?.vars?.when,
    ).toBe('내일')
    expect(candidates(base({ visits: [{ id: 'v1', at: '2026-12-13T10:00' }] })).map((x) => x.code)).not.toContain(
      'SC14',
    )
    expect(candidates(base({ visits: [{ id: 'v1', at: '2026-12-05T10:00' }] })).map((x) => x.code)).not.toContain(
      'SC14',
    )
    expect(candidates(base({ visits: [{ id: 'v1', at: '2026-12-04T10:00' }] })).map((x) => x.code)).toContain('SC08')
    const am = base({ visits: [{ id: 'v1', at: '2026-12-05T10:00', remind: ['morning'] }] })
    expect(candidates(am).find((x) => x.code === 'SC14')?.vars?.when).toBe('오늘')
    const dayOnly = base({ visits: [{ id: 'v1', at: '2026-12-09T10:00', remind: ['day'] }] })
    expect(candidates(dayOnly).map((x) => x.code)).not.toContain('SC14')
    const sent = base({ visits: [{ id: 'v1', at: '2026-12-12T10:00' }], lastKey: { SC14: 'SC14:v1' } })
    expect(pick(defs, sent).send.map((x) => x.code)).not.toContain('SC14')
  })

  it('IT-R-015N: 약 끝나는 날 3일 전·하루 전·당일(SC15), 묶음·날마다 한 번', () => {
    const at = (endsOn: string) => candidates(base({ endings: [{ bundleId: 'b1', name: '아침 약', endsOn }] }))
    expect(at('2026-12-08').find((c) => c.code === 'SC15')?.vars?.when).toBe('3일 뒤')
    expect(at('2026-12-06').find((c) => c.code === 'SC15')?.vars?.when).toBe('내일')
    expect(at('2026-12-05').find((c) => c.code === 'SC15')?.vars?.when).toBe('오늘')
    expect(at('2026-12-07').map((c) => c.code)).not.toContain('SC15')
    const f = base({
      endings: [{ bundleId: 'b1', name: '아침 약', endsOn: '2026-12-06' }],
      lastKey: { SC15: 'SC15:b1:2026-12-06:1' },
    })
    expect(pick(defs, f).send.map((c) => c.code)).not.toContain('SC15')
  })

  it('D-1226-19: 묶음 이름이 약으로 끝나면 문장에서 약이 겹치지 않는다', () => {
    const name = (n: string) =>
      candidates(base({ endings: [{ bundleId: 'b1', name: n, endsOn: '2026-12-08' }] })).find((c) => c.code === 'SC15')
        ?.vars?.name
    expect([name('12/05 받은 약'), name('감기약'), name('A 처방'), name('약')]).toEqual([
      '12/05 받은',
      '감기',
      'A 처방',
      '약',
    ])
  })

  it('필요할 때 약 돌아보기(SC16): 먹은 날 3일+ · 같은 날 아픈 곳 2일+, 2주에 한 번', () => {
    const c = (days: number, withSymptom: number) =>
      candidates(base({ prnOverlap: { days, withSymptom } })).find((x) => x.code === 'SC16')
    expect(c(4, 3)?.vars).toEqual({ days: '4', hit: '3' })
    expect(c(2, 2)).toBeUndefined()
    expect(c(5, 1)).toBeUndefined()
    const later = candidates(base({ now: new Date('2026-12-25T14:00:00'), prnOverlap: { days: 4, withSymptom: 3 } }))
    expect(later.find((x) => x.code === 'SC16')?.key).not.toBe(c(4, 3)?.key)
  })
})
